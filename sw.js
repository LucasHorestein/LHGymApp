// Subir CACHE en cada publicación para forzar la actualización de los assets.
const CACHE = 'gym-v52';
// Rutas relativas al scope del SW (en GitHub Pages: /LHGymApp/)
const ASSETS = ['./', 'index.html', 'sync.js', 'manifest.json', 'icon.png', 'pelota.png'];
const INDEX_URL = new URL('index.html', self.registration.scope).href;

self.addEventListener('install', e => {
    e.waitUntil(
        // cache: 'reload' = no usar la caché HTTP del navegador (GitHub Pages la guarda 10 min)
        caches.open(CACHE).then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', e => {
    e.waitUntil(
        caches.keys().then(keys =>
            Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))
        ).then(() => self.clients.claim())
    );
});

// Página (navegación): primero la red (con 3 s de límite) para que los cambios
// publicados lleguen sin depender del número de versión; sin señal, la del caché.
function networkFirst(request) {
    return new Promise(resolve => {
        let done = false;
        const fromCache = () => caches.match(request).then(r => r || caches.match(INDEX_URL));
        const timer = setTimeout(() => {
            fromCache().then(r => { if (!done && r) { done = true; resolve(r); } });
        }, 3000);
        // no-cache: siempre se consulta al servidor (si no cambió, responde 304 y es rápido)
        fetch(request.url, { cache: 'no-cache', credentials: 'same-origin' }).then(res => {
            if (res && res.ok) {
                const copy = res.clone();
                caches.open(CACHE).then(c => c.put(INDEX_URL, copy));
            }
            if (!done) { done = true; clearTimeout(timer); resolve(res); }
        }).catch(() => {
            clearTimeout(timer);
            fromCache().then(r => { if (!done) { done = true; resolve(r || Response.error()); } });
        });
    });
}

self.addEventListener('fetch', e => {
    const req = e.request;
    // Lo que va a otra dirección (la compu) no pasa por acá
    if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
    if (req.mode === 'navigate') {
        e.respondWith(networkFirst(req));
        return;
    }
    // Resto (imágenes, manifest): caché primero
    e.respondWith(
        caches.match(req).then(cached => cached || fetch(req))
    );
});
