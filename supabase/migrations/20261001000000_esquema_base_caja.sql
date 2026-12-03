-- =============================================================================
-- Esquema base de la caja (migración inicial)
--
-- Las migraciones 20261120* de este repo solo traen cambios: suponen que ya
-- existen las tablas, los roles y las funciones de permisos. Este archivo crea
-- ese punto de partida, tal como estaba en el proyecto de Supabase justo antes
-- de 20261120150000_caja_cierre_atomico_y_rls.sql. Con él, las cinco
-- migraciones en orden reconstruyen la base de la caja en un proyecto vacío.
--
-- Fuente: el proyecto de Supabase en producción, leído el 2026-12-03 (catálogo
-- de Postgres e historial supabase_migrations). Reúne lo que se hizo desde el
-- panel de Supabase y en las migraciones caja_auth_rls, caja_funciones_search_path,
-- caja_ajustar_corrige_borrado, handle_new_user_fixed_role, rol_trabajador,
-- seguridad_roles_rls, capa3_panel_admin y productos_insert_rondow.
--
-- Fuera de alcance: el proyecto de Supabase es compartido. Las tablas del
-- kárdex (movimientos_inventario, correcciones_kardex, vista stock_actual,
-- reporte_mas_vendidos) y las de otras apps (slideshow_*, nnta2_*,
-- expo_presentations) no las usa esta app y no están aquí.
--
-- Uso: solo en un proyecto NUEVO. En el proyecto actual estos objetos ya
-- existen; para que la CLI no intente aplicarlo allí, márcalo como aplicado:
--   supabase migration repair --status applied 20261001000000
-- =============================================================================


-- 1. Roles y perfiles ----------------------------------------------------------

do $$
begin
  if not exists (select 1 from pg_type where typname = 'user_role'
                  and typnamespace = 'public'::regnamespace) then
    create type public.user_role as enum ('admin', 'host', 'usuario', 'trabajador');
  end if;
end
$$;

-- profiles.role + profiles.activo son la única fuente de permisos:
--   admin        acceso total (catálogo, precios, panel, anulaciones).
--   trabajador   opera la caja; no asigna ni cambia precios.
--   host/usuario sin acceso a la caja. «usuario» es el rol de toda cuenta nueva.
create table public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  email      text not null unique,
  full_name  text,
  role       public.user_role not null default 'usuario',
  updated_at timestamptz default now(),
  activo     boolean not null default true
);

comment on column public.profiles.activo is
  'false = cuenta desactivada por un administrador: pierde todo acceso por RLS.';

-- Cada cuenta nueva de Auth recibe su perfil con el rol por defecto.
-- El rol nunca lo decide el cliente.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, role)
  values (new.id, new.email, 'usuario'::public.user_role);
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();


-- 2. Funciones de autorización ---------------------------------------------------

-- Única lectura privilegiada de profiles; null si no hay perfil o está inactivo.
create or replace function public.rol_actual()
returns public.user_role
language sql
stable
security definer
set search_path = ''
as $$
  select p.role
    from public.profiles p
   where p.id = (select auth.uid())
     and p.activo
$$;

comment on function public.rol_actual() is
  'Rol del usuario autenticado; null si no tiene perfil o está desactivado.';

create or replace function public.es_admin()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(public.rol_actual() = 'admin', false)
$$;

create or replace function public.es_operador()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(public.rol_actual() in ('admin', 'trabajador'), false)
$$;


-- 3. Siempre debe quedar un administrador activo -------------------------------

create or replace function public.proteger_ultimo_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.role = 'admin'
     and old.activo
     and (tg_op = 'DELETE' or new.role <> 'admin' or not new.activo)
     and not exists (
       select 1
         from public.profiles p
        where p.id <> old.id
          and p.role = 'admin'
          and p.activo
     )
  then
    raise exception 'Debe quedar al menos un administrador activo';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end
$$;

create trigger tr_profiles_proteger_ultimo_admin
  before update of role, activo or delete on public.profiles
  for each row execute function public.proteger_ultimo_admin();


-- 4. caja_operadores (derivada de profiles) ------------------------------------

create table public.caja_operadores (
  user_id uuid primary key references auth.users (id) on delete cascade
);

comment on table public.caja_operadores is
  'Derivada de profiles (rol admin/trabajador y activo) por el trigger '
  'tr_profiles_sincronizar_caja. No editar a mano: cambiar el rol en profiles.';

create or replace function public.sincronizar_caja_operadores()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.activo and new.role in ('admin', 'trabajador') then
    insert into public.caja_operadores (user_id)
    values (new.id)
    on conflict (user_id) do nothing;
  else
    delete from public.caja_operadores where user_id = new.id;
  end if;
  return null;
end
$$;

create trigger tr_profiles_sincronizar_caja
  after insert or update of role, activo on public.profiles
  for each row execute function public.sincronizar_caja_operadores();


-- 5. Auditoría -------------------------------------------------------------------

create table public.auditoria (
  id          bigint generated always as identity primary key,
  fecha       timestamptz not null default now(),
  actor_id    uuid references auth.users (id) on delete set null,
  actor_email text,
  accion      text not null,
  entidad     text not null,
  entidad_id  text,
  detalle     jsonb not null default '{}'::jsonb
);

comment on table public.auditoria is
  'Bitácora inmutable. Solo escriben la Edge Function admin-usuarios '
  '(service_role) y funciones SECURITY DEFINER; solo los administradores leen.';

create index auditoria_fecha_idx on public.auditoria (fecha desc);
create index auditoria_actor_idx on public.auditoria (actor_id);


-- 6. Catálogo de productos -------------------------------------------------------

create table public.productos (
  id       serial primary key,
  pg       integer,                    -- página del Kardex físico
  producto varchar(100) not null,
  precio   numeric(5, 2),              -- máximo S/ 999.99
  constraint productos_nombre_requerido   check (btrim(producto) <> ''),
  constraint productos_precio_no_negativo check (precio >= 0)
);

-- RLS filtra filas, no columnas: la regla «solo un admin pone precios» va en un trigger.
create or replace function public.proteger_precio_producto()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Sin usuario de Auth (SQL editor, service_role) no se restringe; los
  -- clientes anónimos ya están bloqueados por RLS.
  if (select auth.uid()) is null or public.es_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' and new.precio is not null then
    raise exception 'Solo un administrador puede asignar precios'
      using errcode = '42501';
  end if;

  if tg_op = 'UPDATE' and new.precio is distinct from old.precio then
    raise exception 'Solo un administrador puede modificar precios'
      using errcode = '42501';
  end if;

  return new;
end
$$;

create trigger tr_productos_proteger_precio
  before insert or update on public.productos
  for each row execute function public.proteger_precio_producto();

-- Cada alta, edición, cambio de precio y baja queda en auditoria.
-- detalle: {producto, valores: {pg, producto, precio}} en altas y bajas;
--          {producto, cambios: {campo: {antes, despues}}} en ediciones.
create or replace function public.auditar_producto()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_fila    public.productos;
  v_accion  text;
  v_detalle jsonb;
  v_cambios jsonb := '{}'::jsonb;
begin
  if tg_op = 'INSERT' then
    v_fila := new;
    v_accion := 'producto.crear';
    v_detalle := jsonb_build_object('valores',
      jsonb_build_object('pg', new.pg, 'producto', new.producto, 'precio', new.precio));
  elsif tg_op = 'DELETE' then
    v_fila := old;
    v_accion := 'producto.eliminar';
    v_detalle := jsonb_build_object('valores',
      jsonb_build_object('pg', old.pg, 'producto', old.producto, 'precio', old.precio));
  else
    v_fila := new;
    if new.pg is distinct from old.pg then
      v_cambios := v_cambios || jsonb_build_object('pg',
        jsonb_build_object('antes', old.pg, 'despues', new.pg));
    end if;
    if new.producto is distinct from old.producto then
      v_cambios := v_cambios || jsonb_build_object('producto',
        jsonb_build_object('antes', old.producto, 'despues', new.producto));
    end if;
    if new.precio is distinct from old.precio then
      v_cambios := v_cambios || jsonb_build_object('precio',
        jsonb_build_object('antes', old.precio, 'despues', new.precio));
    end if;
    -- Un UPDATE que no cambia nada no deja rastro.
    if v_cambios = '{}'::jsonb then
      return null;
    end if;
    v_accion := case when v_cambios ? 'precio' then 'producto.cambiar_precio' else 'producto.editar' end;
    v_detalle := jsonb_build_object('cambios', v_cambios);
  end if;

  -- Sin usuario de Auth (SQL editor) el actor queda vacío.
  insert into public.auditoria (actor_id, actor_email, accion, entidad, entidad_id, detalle)
  values ((select auth.uid()),
          (select auth.jwt() ->> 'email'),
          v_accion,
          'producto',
          v_fila.id::text,
          jsonb_build_object('producto', v_fila.producto) || v_detalle);
  return null;
end
$$;

create trigger tr_productos_auditar
  after insert or update or delete on public.productos
  for each row execute function public.auditar_producto();


-- 7. Caja: ventas abiertas y cierres ---------------------------------------------

-- Una línea por producto mientras la caja está abierta (cierre_id null).
create table public.caja_items (
  id              bigint generated always as identity primary key,
  producto_id     integer not null references public.productos (id),
  nombre          text not null,
  cantidad        integer not null check (cantidad > 0),
  precio_unitario numeric not null,
  cierre_id       bigint,
  created_by      uuid default auth.uid(),
  created_at      timestamptz default now()
);

create unique index caja_items_abierto_uq on public.caja_items (producto_id) where cierre_id is null;
create index caja_items_cierre_idx on public.caja_items (cierre_id);

-- Las columnas anulado* se agregan en 20261120180000_panel_admin.sql.
create table public.caja_cierres (
  id             bigint generated always as identity primary key,
  fecha          date not null default (now() at time zone 'America/Lima')::date,
  turno          text not null check (turno in ('Mañana', 'Tarde')),
  operador       text,
  color          numeric,
  a3             numeric,
  scan           numeric,
  espiral        numeric,
  impresion      numeric,
  yape_plin      numeric,
  n_op           text,
  total_manual   numeric,
  libreria_total numeric not null,
  items          jsonb not null,
  created_by     uuid default auth.uid(),
  created_at     timestamptz default now()
);

-- Suma o resta unidades a la línea abierta de un producto; la crea o la quita
-- según haga falta. SECURITY INVOKER: respeta el RLS de caja_items.
create or replace function public.caja_ajustar(p_producto int, p_delta int)
returns void
language plpgsql
set search_path = public
as $$
declare p public.productos;
begin
  -- Suma o resta mientras la cantidad resultante siga siendo mayor que 0
  update public.caja_items set cantidad = cantidad + p_delta
   where producto_id = p_producto and cierre_id is null and cantidad + p_delta > 0;
  if found then return; end if;
  -- Si la cantidad resultante llega a 0 o menos, se quita la línea
  delete from public.caja_items
   where producto_id = p_producto and cierre_id is null and cantidad + p_delta <= 0;
  if found then return; end if;
  -- Si no existía la línea y se está sumando, se crea
  if p_delta > 0 then
    select * into p from public.productos where id = p_producto;
    if not found then raise exception 'Producto no existe'; end if;
    insert into public.caja_items(producto_id, nombre, cantidad, precio_unitario)
    values (p.id, p.producto, p_delta, coalesce(p.precio, 0));
  end if;
end
$$;

-- caja_cerrar() se define en 20261120150000_caja_cierre_atomico_y_rls.sql.


-- 8. RLS y políticas ---------------------------------------------------------------

alter table public.profiles        enable row level security;
alter table public.caja_operadores enable row level security;
alter table public.auditoria       enable row level security;
alter table public.productos       enable row level security;
alter table public.caja_items      enable row level security;
alter table public.caja_cierres    enable row level security;

-- Sin políticas de escritura en profiles: los roles se cambian con la Edge
-- Function admin-usuarios (service_role) o desde el SQL editor.
create policy profiles_sel on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.es_admin()));

create policy operadores_own on public.caja_operadores for select to authenticated
  using (user_id = auth.uid());

create policy auditoria_sel on public.auditoria for select to authenticated
  using ((select public.es_admin()));

create policy productos_sel on public.productos for select to authenticated
  using (public.es_operador());
-- OJO: excepción por correo fijo agregada el 2026-11-17 (productos_insert_rondow).
-- Esa cuenta puede crear productos sin ser admin, aunque el trigger de precios
-- le impide asignarles precio. Se reproduce tal cual está en producción.
create policy productos_ins on public.productos for insert to authenticated
  with check (
    (select public.es_admin())
    or exists (select 1 from public.profiles p
                where p.id = (select auth.uid()) and p.email = 'rondow@inv.local' and p.activo)
  );
create policy productos_upd on public.productos for update to authenticated
  using ((select public.es_admin())) with check ((select public.es_admin()));
create policy productos_del on public.productos for delete to authenticated
  using ((select public.es_admin()));

-- items_all, cierres_sel y cierres_ins se reemplazan en las migraciones 20261120*.
create policy items_all on public.caja_items for all to authenticated
  using (public.es_operador()) with check (public.es_operador());

create policy cierres_sel on public.caja_cierres for select to authenticated
  using (public.es_operador());
create policy cierres_ins on public.caja_cierres for insert to authenticated
  with check (public.es_operador());
create policy cierres_upd on public.caja_cierres for update to authenticated
  using (public.es_admin()) with check (public.es_admin());
create policy cierres_del on public.caja_cierres for delete to authenticated
  using (public.es_admin());


-- 9. Permisos ----------------------------------------------------------------------

-- El rol anónimo no toca nada de la caja ni del catálogo.
revoke all on public.productos, public.caja_items, public.caja_cierres, public.caja_operadores from anon;
-- La bitácora solo se escribe desde funciones SECURITY DEFINER o service_role.
revoke insert, update, delete, truncate on public.auditoria from anon, authenticated;

revoke execute on function public.rol_actual(), public.es_admin(), public.es_operador() from public, anon;
grant  execute on function public.rol_actual(), public.es_admin(), public.es_operador() to authenticated, service_role;

revoke execute on function public.caja_ajustar(int, int) from public, anon;
grant  execute on function public.caja_ajustar(int, int) to authenticated;

-- Funciones de trigger: no deben poder llamarse desde la API.
revoke execute on function public.handle_new_user()             from public, anon, authenticated;
revoke execute on function public.proteger_ultimo_admin()       from public, anon, authenticated;
revoke execute on function public.sincronizar_caja_operadores() from public, anon, authenticated;
revoke execute on function public.proteger_precio_producto()    from public, anon, authenticated;
revoke execute on function public.auditar_producto()            from public, anon, authenticated;


-- 10. Tiempo real: la orden abierta se sincroniza entre dispositivos ---------------

do $$
begin
  if not exists (select 1 from pg_publication_tables
                  where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'caja_items') then
    alter publication supabase_realtime add table public.caja_items;
  end if;
end
$$;
