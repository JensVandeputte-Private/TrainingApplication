// sw.js — de "service worker". Dit is een scriptje dat los van de pagina draait.
// Het bewaart alle bestanden van de app in een cache, zodat de app ook zonder internet opent
// (handig in de gym met slecht bereik).
//
// Pas je een bestand aan en zet je het online? Verhoog dan VERSIE hieronder,
// anders blijven gsm's de oude versie uit de cache tonen.
const VERSIE = 'trainingsapp-v14';
// De cache krijgt de map van de app in zijn naam (bv. ".../staging/"),
// zodat de echte app en de testversie elkaars cache niet opruimen.
const CACHE = VERSIE + '@' + self.registration.scope;
const BESTANDEN = [
  './', './index.html', './styles.css', './manifest.webmanifest',
  './js/app.js', './js/db.js', './js/plan.js', './js/charts.js', './js/sync.js', './js/library.js', './js/logic.js', './js/vendor/supabase.js',
  './icons/icon-192.png', './fonts/inter-latin-opsz-normal.woff2', './icons/icon-512.png', './icons/maskable-512.png',
];

// Bij installatie: alle bestanden in de cache zetten.
// cache: 'reload' = altijd vers van de server halen, niet uit de gewone browsercache
// (GitHub Pages laat browsers bestanden 10 minuten bewaren, en dan zouden we een oude kopie opslaan).
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(BESTANDEN.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

// Bij activatie: oude caches opruimen.
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.endsWith('@' + self.registration.scope) && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

// Bij elke aanvraag:
//  - de pagina zelf (index.html): eerst van het netwerk, zodat een nieuwe versie meteen zichtbaar is; offline uit de cache.
//  - al de rest: eerst uit de cache (snel, werkt offline), en ondertussen een nieuwere versie ophalen.
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // De echte app laat de testversie (/staging/) met rust: die heeft zijn eigen service worker.
  if (!self.registration.scope.endsWith('/staging/') && url.href.startsWith(self.registration.scope + 'staging/')) return;
  if (e.request.mode === 'navigate') {
    e.respondWith(caches.open(CACHE).then(cache => fetch(e.request, { cache: 'no-cache' })
      .then(res => { if (res.ok) cache.put('./', res.clone()); return res; })
      .catch(() => cache.match('./'))));
    return;
  }
  e.respondWith(caches.open(CACHE).then(async cache => {
    const cached = await cache.match(e.request, { ignoreSearch: true });
    const network = fetch(e.request, { cache: 'no-cache' }).then(res => { if (res.ok) cache.put(e.request, res.clone()); return res; }).catch(() => cached);
    return cached || network;
  }));
});
