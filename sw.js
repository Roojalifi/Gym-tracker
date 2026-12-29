/* Permite abrir Gym Tracker sin internet.
   Con conexión siempre busca primero la versión nueva; si no hay, usa la guardada.
   No toca los entrenamientos: esos viven en el almacenamiento del navegador. */
const PREFIX = "gym-tracker-";
const CACHE = PREFIX + "2";
const VIDEOS = PREFIX + "videos-1"; // cada video se guarda la primera vez que lo ves
const FILES = ["./", "manifest.webmanifest", "icon-180.png", "icon-192.png", "icon-512.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(FILES.map(f => new Request(f, { cache: "reload" }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k.startsWith(PREFIX) && k !== CACHE && k !== VIDEOS).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", e => {
  const r = e.request, url = new URL(r.url);
  if (r.method !== "GET" || !url.href.startsWith(self.registration.scope)) return;
  if (url.pathname.endsWith(".mp4")) { e.respondWith(video(r)); return; }
  const page = url.href.split(/[?#]/)[0];
  const isApp = page === self.registration.scope || page === self.registration.scope + "index.html";
  if (r.mode === "navigate" && !isApp) return;
  const key = isApp ? "./" : r;
  const net = fetch(r, { cache: "no-cache" }).then(res => {
    if (res.ok) {
      const copy = res.clone();
      e.waitUntil(caches.open(CACHE).then(c => c.put(key, copy)));
    }
    return res;
  });
  const saved = () => caches.open(CACHE).then(c => c.match(key));
  // Con señal muy lenta, a los 3 segundos abre la versión guardada.
  const slow = new Promise(ok => setTimeout(ok, 3000)).then(saved).then(m => m || net);
  e.respondWith(Promise.race([net, slow]).catch(() => saved().then(m => m || Response.error())));
});

// Safari pide los videos por partes (Range): se guarda el archivo entero y se le entrega el tramo que pide.
async function video(r) {
  const c = await caches.open(VIDEOS);
  let res = await c.match(r.url);
  if (!res) {
    res = await fetch(r.url);
    if (res.status !== 200) return res;
    await c.put(r.url, res.clone()).catch(() => {});
  }
  const m = /^bytes=(\d*)-(\d*)$/.exec(r.headers.get("range") || "");
  if (!m || (!m[1] && !m[2])) return res;
  const b = await res.arrayBuffer(), n = b.byteLength;
  const from = m[1] ? +m[1] : Math.max(0, n - +m[2]);
  const to = m[1] && m[2] ? Math.min(+m[2], n - 1) : n - 1;
  if (from > to) return new Response(null, { status: 416, headers: { "Content-Range": "bytes */" + n } });
  return new Response(b.slice(from, to + 1), { status: 206, headers: {
    "Content-Type": "video/mp4", "Accept-Ranges": "bytes",
    "Content-Range": "bytes " + from + "-" + to + "/" + n, "Content-Length": String(to - from + 1) } });
}
