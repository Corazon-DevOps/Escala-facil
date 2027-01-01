/* Escala Fácil — service worker mínimo e seguro.
   Rede primeiro: o usuário sempre recebe a versão nova quando há conexão.
   O cache só entra como reserva offline, e apenas para arquivos leves
   do próprio site (página, JS/CSS, ícones). Vídeo e imagens grandes
   (media/, og.png) nunca entram no cache (v46: antes cacheava tudo,
   sem limite). Chamadas ao Supabase (outra origem) nunca são cacheadas. */
const CACHE = 'escala-facil-v53';
const LIMITE_BYTES = 1_500_000;

function podeCachear(url, response) {
  if (!response.ok || response.type !== 'basic') return false;
  if (url.pathname.startsWith('/media/')) return false;
  if (/\.(mp4|webm|mov|mp3|wav)$/i.test(url.pathname)) return false;
  if (url.pathname === '/og.png') return false;
  const tamanho = Number(response.headers.get('content-length') || 0);
  if (tamanho > LIMITE_BYTES) return false;
  return true;
}

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  // Vídeo usa Range: deixa o navegador cuidar, sem cache.
  if (request.headers.has('range')) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (podeCachear(url, response)) {
          const copia = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copia));
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        // Offline sem cache: só navegação recebe a página guardada.
        // Asset (JS/CSS/imagem) nunca recebe HTML no lugar.
        if (request.mode === 'navigate') {
          const pagina = await caches.match('/');
          if (pagina) return pagina;
        }
        return new Response('', { status: 504, statusText: 'Offline' });
      }),
  );
});
