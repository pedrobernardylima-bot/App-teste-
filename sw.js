// Service worker: o app abre sem internet. Arquivos do app vêm da rede quando possível (pega atualizações)
// e do cache quando offline. Chamadas ao Supabase nunca passam pelo cache.
const CACHE = 'financas-v2.0.0';
const ARQUIVOS = [
  './', './index.html', './app.css', './manifest.webmanifest',
  './app.js', './format.js', './parser.js', './categorias.js', './store.js',
  './processamento.js', './grafico.js', './recorrencia.js', './patrimonio.js', './painel.js', './grafpainel.js', './icon.svg', './apple-touch-icon.png',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then(r => {
        if (r.ok) { const copia = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copia)); }
        return r;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('./index.html'))),
  );
});
