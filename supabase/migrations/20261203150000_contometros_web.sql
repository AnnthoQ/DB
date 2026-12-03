-- Contómetros desde la web
--
-- Las impresoras están en la red de la oficina: la web (GitHub Pages) no puede
-- leerlas. El flujo pasa por esta base:
--
--   1. Un administrador pide una lectura en contometros.html
--      → contometro_solicitar() crea una fila «pendiente».
--   2. El agente de la PC de la oficina (contometros/agente-web.ps1) consulta
--      cada pocos segundos con contometro_agente_tomar(token), lee las
--      impresoras por SNMP y responde con contometro_agente_responder(...).
--   3. La web muestra el resultado; si el administrador lo guarda,
--      contometro_guardar() lo copia a contometro_lecturas. Los valores se
--      copian en el servidor, así que el navegador no puede alterarlos.
--
-- El agente no tiene cuenta de Supabase: usa la clave anon y un token propio.
-- En la base solo se guarda el SHA-256 del token (tabla contometro_agente,
-- sin políticas: nadie la lee por la API). Para crearlo o cambiarlo:
--   insert into public.contometro_agente (id, token_hash)
--   values (1, encode(sha256(convert_to('<token>', 'UTF8')), 'hex'))
--   on conflict (id) do update set token_hash = excluded.token_hash;

-- 1) Tablas --------------------------------------------------------------------

create table if not exists public.contometro_solicitudes (
  id          bigint generated always as identity primary key,
  pedido_por  uuid default auth.uid() references auth.users (id) on delete set null,
  pedido_en   timestamptz not null default now(),
  estado      text not null default 'pendiente'
              check (estado in ('pendiente', 'leyendo', 'listo', 'error')),
  tomado_en   timestamptz,
  resuelto_en timestamptz,
  resultado   jsonb,
  error       text
);

comment on table public.contometro_solicitudes is
  'Pedidos de lectura de contómetros hechos desde la web y atendidos por el agente de la oficina.';
comment on column public.contometro_solicitudes.resultado is
  '{fecha, impresoras: [{id, nombre, modelo, ok, contadores: [{clave, nombre, valor}], error}]}';

create index if not exists contometro_solicitudes_pend_idx
  on public.contometro_solicitudes (pedido_en) where estado in ('pendiente', 'leyendo');

create table if not exists public.contometro_lecturas (
  id           bigint generated always as identity primary key,
  fecha        timestamptz not null,                 -- cuándo se leyeron las impresoras
  nota         text check (length(nota) <= 200),
  impresoras   jsonb not null,                       -- mismo formato que resultado->'impresoras'
  solicitud_id bigint unique references public.contometro_solicitudes (id) on delete set null,
  guardado_por uuid default auth.uid() references auth.users (id) on delete set null,
  guardado_en  timestamptz not null default now()
);

comment on table public.contometro_lecturas is
  'Lecturas de contómetros guardadas por un administrador. Se crean solo con contometro_guardar().';

create index if not exists contometro_lecturas_fecha_idx on public.contometro_lecturas (fecha desc);

create table if not exists public.contometro_agente (
  id         smallint primary key default 1 check (id = 1),
  token_hash text not null,
  visto_en   timestamptz                              -- última consulta del agente
);

comment on table public.contometro_agente is
  'Token del agente de la oficina (solo su SHA-256) y su última conexión. Sin políticas: no se lee por la API.';

alter table public.contometro_solicitudes enable row level security;
alter table public.contometro_lecturas    enable row level security;
alter table public.contometro_agente      enable row level security;

drop policy if exists contometro_sol_sel on public.contometro_solicitudes;
create policy contometro_sol_sel on public.contometro_solicitudes for select to authenticated
  using ((select public.es_admin()));

drop policy if exists contometro_lec_sel on public.contometro_lecturas;
create policy contometro_lec_sel on public.contometro_lecturas for select to authenticated
  using ((select public.es_admin()));
-- Sin políticas de escritura: todo pasa por las funciones de abajo.

revoke all on public.contometro_solicitudes, public.contometro_lecturas, public.contometro_agente from anon;
revoke insert, update, delete, truncate on public.contometro_solicitudes, public.contometro_lecturas from authenticated;
revoke all on public.contometro_agente from authenticated;

-- 2) Pedidos vencidos --------------------------------------------------------------
-- Si el agente está apagado, el pedido no queda «pendiente» para siempre.

create or replace function public.contometro_vencer()
returns void
language sql
security definer
set search_path to ''
as $$
  update public.contometro_solicitudes
     set estado = 'error', resuelto_en = now(),
         error = case estado when 'pendiente'
                   then 'El equipo de la oficina no respondió. Revisa que esté encendido y con el agente activo.'
                   else 'La lectura tardó demasiado. Intenta de nuevo.' end
   where (estado = 'pendiente' and pedido_en < now() - interval '90 seconds')
      or (estado = 'leyendo'   and tomado_en < now() - interval '2 minutes');
$$;

revoke execute on function public.contometro_vencer() from public, anon, authenticated;

-- 3) Funciones de la web (solo administradores) -------------------------------------

create or replace function public.contometro_solicitar()
returns bigint
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_id bigint;
begin
  if not public.es_admin() then
    raise exception 'Solo un administrador puede pedir lecturas' using errcode = '42501';
  end if;

  perform public.contometro_vencer();

  -- Si ya hay un pedido en curso, se reutiliza: varios clics no generan varias lecturas.
  select id into v_id
    from public.contometro_solicitudes
   where estado in ('pendiente', 'leyendo')
   order by id desc
   limit 1;
  if found then
    return v_id;
  end if;

  insert into public.contometro_solicitudes default values returning id into v_id;
  return v_id;
end
$$;

create or replace function public.contometro_guardar(p_solicitud bigint, p_nota text default null)
returns bigint
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_sol public.contometro_solicitudes;
  v_id  bigint;
begin
  if not public.es_admin() then
    raise exception 'Solo un administrador puede guardar lecturas' using errcode = '42501';
  end if;

  select * into v_sol from public.contometro_solicitudes where id = p_solicitud for update;
  if not found or v_sol.estado <> 'listo' then
    raise exception 'Esa lectura no está lista para guardarse' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.contometro_lecturas where solicitud_id = p_solicitud) then
    raise exception 'Esta lectura ya fue guardada' using errcode = '23505';
  end if;

  insert into public.contometro_lecturas (fecha, nota, impresoras, solicitud_id)
  values (v_sol.resuelto_en,
          nullif(left(btrim(coalesce(p_nota, '')), 200), ''),
          v_sol.resultado -> 'impresoras',
          p_solicitud)
  returning id into v_id;
  return v_id;
end
$$;

create or replace function public.contometro_borrar(p_id bigint)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_lec public.contometro_lecturas;
begin
  if not public.es_admin() then
    raise exception 'Solo un administrador puede borrar lecturas' using errcode = '42501';
  end if;

  delete from public.contometro_lecturas where id = p_id returning * into v_lec;
  if not found then
    raise exception 'La lectura no existe' using errcode = 'P0002';
  end if;

  insert into public.auditoria (actor_id, actor_email, accion, entidad, entidad_id, detalle)
  values ((select auth.uid()), (select auth.jwt() ->> 'email'), 'contometro.borrar', 'contometro_lectura',
          p_id::text, jsonb_build_object('fecha', v_lec.fecha, 'nota', v_lec.nota, 'impresoras', v_lec.impresoras));
end
$$;

-- Última conexión del agente, para avisar en la web si la PC de la oficina está apagada.
create or replace function public.contometro_estado_agente()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
begin
  if not public.es_admin() then
    raise exception 'Solo un administrador puede ver el agente' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'configurado', exists (select 1 from public.contometro_agente),
    'visto_en',    (select visto_en from public.contometro_agente where id = 1),
    'ahora',       now());
end
$$;

revoke execute on function public.contometro_solicitar()                from public, anon;
revoke execute on function public.contometro_guardar(bigint, text)       from public, anon;
revoke execute on function public.contometro_borrar(bigint)              from public, anon;
revoke execute on function public.contometro_estado_agente()            from public, anon;
grant  execute on function public.contometro_solicitar()                to authenticated;
grant  execute on function public.contometro_guardar(bigint, text)       to authenticated;
grant  execute on function public.contometro_borrar(bigint)              to authenticated;
grant  execute on function public.contometro_estado_agente()            to authenticated;

-- 4) Funciones del agente (clave anon + token) -----------------------------------

create or replace function public.contometro_agente_ok(p_token text)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select exists (select 1 from public.contometro_agente
                  where id = 1
                    and token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex'));
$$;

revoke execute on function public.contometro_agente_ok(text) from public, anon, authenticated;

-- Marca al agente como conectado y le entrega el pedido pendiente más antiguo (o null).
create or replace function public.contometro_agente_tomar(p_token text)
returns bigint
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_id bigint;
begin
  if not public.contometro_agente_ok(p_token) then
    raise exception 'Token del agente no válido' using errcode = '42501';
  end if;

  update public.contometro_agente set visto_en = now() where id = 1;
  perform public.contometro_vencer();

  update public.contometro_solicitudes
     set estado = 'leyendo', tomado_en = now()
   where id = (select id from public.contometro_solicitudes
                where estado = 'pendiente'
                order by id
                limit 1
                for update skip locked)
  returning id into v_id;
  return v_id;
end
$$;

create or replace function public.contometro_agente_responder(
  p_token text, p_id bigint, p_resultado jsonb default null, p_error text default null)
returns void
language plpgsql
security definer
set search_path to ''
as $$
begin
  if not public.contometro_agente_ok(p_token) then
    raise exception 'Token del agente no válido' using errcode = '42501';
  end if;
  if p_error is null and (jsonb_typeof(p_resultado -> 'impresoras') is distinct from 'array'
                          or length(p_resultado::text) > 20000) then
    raise exception 'Resultado no válido' using errcode = '22023';
  end if;

  update public.contometro_solicitudes
     set estado      = case when p_error is null then 'listo' else 'error' end,
         resultado   = case when p_error is null then p_resultado end,
         error       = left(p_error, 300),
         resuelto_en = now()
   where id = p_id and estado = 'leyendo';
  if not found then
    raise exception 'El pedido % no está en lectura', p_id using errcode = 'P0002';
  end if;
end
$$;

revoke execute on function public.contometro_agente_tomar(text)                       from public;
revoke execute on function public.contometro_agente_responder(text, bigint, jsonb, text) from public;
grant  execute on function public.contometro_agente_tomar(text)                       to anon, authenticated;
grant  execute on function public.contometro_agente_responder(text, bigint, jsonb, text) to anon, authenticated;
