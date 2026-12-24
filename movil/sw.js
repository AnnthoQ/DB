// Service worker: permite instalar la caja y abrirla aunque falle la red. Lo escribe tools/armar-caja-web.py.
const CACHE = 'ath-caja-2.3.0-81043a74';
const SHELL = [
  "./",
  "./index.html",
  "./estilo.css?v=81043a74",
  "./js/base.js?v=81043a74",
  "./js/datos.js?v=81043a74",
  "./js/demo.js?v=81043a74",
  "./js/reporte.js?v=81043a74",
  "./js/imprimir.js?v=81043a74",
  "./js/graficas.js?v=81043a74",
  "./js/vender.js?v=81043a74",
  "./js/cierre.js?v=81043a74",
  "./js/productos.js?v=81043a74",
  "./js/estadisticas.js?v=81043a74",
  "./js/contometros.js?v=81043a74",
  "./js/ajustes.js?v=81043a74",
  "./js/app.js?v=81043a74",
  "./manifest.webmanifest",
  "./icon-192.png",
  "./icon-512.png"
];

self.addEventListener('install', (e) => {
  // Sin pasar por el caché del navegador: todo de la misma versión.
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

// El caché es de todo annthoq.github.io: en /DB/movil/ sólo se borra lo propio, para no dejar sin copia a la caja
// que sigue en /DB/. Puesta en su lugar, también lo de aquélla.
const JUNTO = new URL(self.registration.scope).pathname.endsWith('/movil/');
const vieja = (k) => k !== CACHE && (k.startsWith('ath-caja-') || (!JUNTO && k.startsWith('caja-senati-')));

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter(vieja).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  // La base de datos (y todo lo que no es de esta página) va directo a la red, sin guardarse.
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;

  // La página: primero la red, y la copia guardada si no hay conexión.
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).catch(() => caches.match(url.origin + url.pathname).then((r) => r || caches.match('./index.html'))));
    return;
  }
  // Los archivos llevan la huella de su versión en la dirección: los guardados siempre sirven.
  e.respondWith(caches.match(req).then((r) => r || fetch(req)));
});
