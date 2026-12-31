// Service worker: o app abre sem internet. Arquivos do app vêm da rede quando possível (pega atualizações)
// e do cache quando offline. Chamadas ao Supabase nunca passam pelo cache.
const CACHE = 'financas-v2.62.0';
// muda só quando os arquivos de vendor/tesseract mudarem
const CACHE_OCR = 'financas-ocr-tesseract-7.0.0';
// muda só quando os arquivos de vendor/pdfjs mudarem
const CACHE_PDF = 'financas-pdfjs-4.10.38';
const ARQUIVOS = [
  './', './index.html', './app.css', './manifest.webmanifest',
  './app.js', './format.js', './parser.js', './categorias.js', './store.js',
  './processamento.js', './grafico.js', './recorrencia.js', './patrimonio.js', './agenda.js', './historico.js', './investidor.js', './taxas.json', './painel.js', './grafpainel.js', './consultor.js', './orcador.js', './estornos.js', './dashboard.js', './ocr.js', './importar.js', './pdffatura.js', './pdfextrato.js', './saldoextrato.js', './titular.js', './bancos.js', './leitorpdf.js', './duplicados.js', './logo.png', './apple-touch-icon.png',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARQUIVOS.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k !== CACHE && k !== CACHE_OCR && k !== CACHE_PDF).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // leitor de texto (OCR): arquivos grandes e fixos, guardados à parte para não baixar de novo a cada versão
  const fixo = url.pathname.includes('/vendor/tesseract/') ? CACHE_OCR : url.pathname.includes('/vendor/pdfjs/') ? CACHE_PDF : null;
  if (fixo) {
    e.respondWith(caches.open(fixo).then(c => c.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request).then(res => {
      if (res.ok) c.put(e.request, res.clone());
      return res;
    }))));
    return;
  }
  // 'no-cache': sempre confere com o servidor (o GitHub Pages pede ao navegador guardar por 10 min)
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' })
      .then(r => {
        if (r.ok) { const copia = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copia)); }
        return r;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('./index.html'))),
  );
});
