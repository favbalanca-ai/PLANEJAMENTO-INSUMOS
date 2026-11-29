/* Service worker do Planejamento de Safra — v430: COM cache, sempre atualizado.
   · index.html, version.json, data.json, limites.json: rede primeiro (cache:'no-store' fura o cache do GitHub Pages);
     se a rede falhar, serve a última cópia guardada → o app abre SEM internet.
   · app.js?v=… e styles.css?v=… levam a versão no endereço: cópia do aparelho primeiro (abre em <1 s); uma versão
     nova muda o endereço (index.html novo) e é baixada uma vez só.
   · Catálogos grandes (agrofit/*.json) e imagens: cópia do aparelho primeiro e atualização por trás.
   Ao ativar, apaga caches de versões antigas do worker. */
const VERSAO = 'cache-v71';   // mudar este texto força os aparelhos a trocarem o worker
const CACHE = 'planejamento-' + VERSAO;

self.addEventListener('install', () => { self.skipWaiting(); });   // assume na hora, sem esperar fechar as abas

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    try { const keys = await caches.keys(); await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))); } catch (err) {}
    await self.clients.claim();
  })());
});

const OFFLINE_HTML = '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
  '<title>Sem internet</title><body style="font-family:system-ui,sans-serif;padding:32px;text-align:center;color:#16404d">' +
  '<h2>📴 Sem internet</h2><p>Ainda não há uma cópia do app neste aparelho.<br>Conecte-se uma vez e toque em recarregar; depois disso o app abre sem internet.</p>' +
  '<p><button onclick="location.reload()" style="font-size:16px;padding:10px 18px;border-radius:10px;border:0;background:#16404d;color:#fff">↻ Recarregar</button></p></body>';

const ehVersionado = (url) => /\.(js|css)$/.test(url.pathname) && /[?&]v=/.test(url.search);
const ehDado = (req, url) => req.mode === 'navigate' || /\/(index\.html|version\.json|data\.json|limites\.json)?$/.test(url.pathname) && !/agrofit\//.test(url.pathname) && /(\/|\.html|\.json)$/.test(url.pathname);

async function guardar(req, resp) {
  try { if (resp && resp.ok && resp.type === 'basic') { const c = await caches.open(CACHE); const u = new URL(req.url); const chave = u.search ? new Request(u.origin + u.pathname) : req;   // version.json?t=… guarda uma cópia só
    await c.put(chave, resp.clone()); } } catch (err) {}
  return resp;
}
// versionado: ao guardar o app.js/styles.css novo, tira as versões antigas do mesmo arquivo
async function guardarVersionado(req, resp, url) {
  try { if (resp && resp.ok) { const c = await caches.open(CACHE); await c.put(req, resp.clone());
    const ks = await c.keys(); await Promise.all(ks.filter((k) => { const u = new URL(k.url); return u.pathname === url.pathname && k.url !== req.url; }).map((k) => c.delete(k))); } } catch (err) {}
  return resp;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;   // só os arquivos do próprio app

  if (ehVersionado(url)) {   // app.js?v= / styles.css?v= : cópia primeiro
    e.respondWith((async () => {
      const hit = await caches.match(req); if (hit) return hit;
      try { return await guardarVersionado(req, await fetch(req, { cache: 'no-store' }), url); }
      catch (err) { const velho = await caches.match(new Request(url.pathname), { ignoreSearch: true }); return velho || new Response('', { status: 503 }); }
    })());
    return;
  }
  if (ehDado(req, url)) {   // página, dados e versão: rede primeiro, cópia se a rede falhar
    e.respondWith((async () => {
      try { return await guardar(req, await fetch(req, { cache: 'no-store' })); }
      catch (err) {
        const hit = await caches.match(req, { ignoreSearch: true }); if (hit) return hit;
        if (req.mode === 'navigate') { const idx = await caches.match(new Request(self.registration.scope), { ignoreSearch: true }) || await caches.match(new Request(self.registration.scope + 'index.html'), { ignoreSearch: true }); if (idx) return idx;
          return new Response(OFFLINE_HTML, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }); }
        return new Response('', { status: 503, headers: { 'Cache-Control': 'no-store' } });
      }
    })());
    return;
  }
  // o resto (catálogos agrofit, ícones, fontes, sw.js não passa por aqui): cópia primeiro e atualiza por trás
  e.respondWith((async () => {
    const hit = await caches.match(req);
    const rede = fetch(req, { cache: 'no-store' }).then((r) => guardar(req, r)).catch(() => null);
    if (hit) { e.waitUntil(rede); return hit; }
    const r = await rede; return r || new Response('', { status: 503, headers: { 'Cache-Control': 'no-store' } });
  })());
});
