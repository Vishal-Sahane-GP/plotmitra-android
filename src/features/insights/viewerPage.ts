// The plan viewer's WebView page (PlanPdfViewer): runs the bundled pdf.js (./pdfjs, no CDN) on a document the app
// downloaded itself — the login never reaches the page. As the web app's viewer (plotmitrafront PlanPdfViewer):
// pages one under the other on grey, each drawn when near the visible part (and freed when far), drawn again
// sharper when pinch-zoomed; one finger sideways (not zoomed) asks for the next / previous document.
//
// App → page (postMessage, JSON): { t: 'open', id } then { t: 'part', id, d: base64 }… then { t: 'end', id }
// Page → app: { t: 'ready' } (pdf.js loaded), { t: 'shown', id, pages }, { t: 'error', id?, code: DRAW | VIEWER },
//             { t: 'swipe', dir: 1 | -1 }

/** The page's address (no request is made to it: it gives the page an origin, so blob: modules and workers work) */
export const VIEWER_BASE_URL = 'https://plotmitra.geopulsea.com/';

const STYLE = `
html,body{margin:0;background:#dfe3e9;-webkit-touch-callout:none;-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent}
#pages{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:12px;box-sizing:border-box;min-height:100vh}
.pg{position:relative;flex-shrink:0;background:#fff;box-shadow:0 1px 6px rgba(20,24,40,.25)}
.pg canvas{position:absolute;inset:0;display:block;width:100%;height:100%}
`;

// Plain ES2017 in a string (no template literals inside): Hermes can't give a function's source back
const SCRIPT = `
(function () {
  var B = window.__PDFJS;
  var post = function (m) { window.ReactNativeWebView.postMessage(JSON.stringify(m)); };
  var pagesEl = document.getElementById('pages');
  var PAD = 12, MAX_ZOOM = 6, MAX_PIXELS = 8e6;
  var dpr = Math.min(window.devicePixelRatio || 1, 3);
  var lib = null, worker = null, task = null, pdf = null, shownId = null, parts = null, partsId = null;
  var ratios = {}, io = null;

  var blobUrl = function (code) { return URL.createObjectURL(new Blob([code], { type: 'text/javascript' })); };
  var bytesOf = function (b64) {
    var bin = atob(b64), n = bin.length, out = new Uint8Array(n);
    for (var i = 0; i < n; i++) out[i] = bin.charCodeAt(i);
    return out;
  };
  // pdf.js asks for its image decoders (JBIG2, JPEG 2000) through this: they come from the bundle
  function BundleData() {}
  BundleData.prototype.fetch = function (o) {
    var s = o && o.kind === 'wasmUrl' && B.wasm[o.filename];
    return s ? Promise.resolve(bytesOf(s)) : Promise.reject(new Error('Not in the bundle: ' + (o && o.filename)));
  };

  var zoom = function () { var v = window.visualViewport; return Math.min(MAX_ZOOM, Math.max(1, v ? v.scale : 1)); };
  // How sharp pages are drawn: steps of 0.5 of the zoom
  var sharp = function () { return Math.ceil(zoom() * 2) / 2; };
  var fit = function () { return Math.max(1, document.documentElement.clientWidth - PAD * 2); };

  function clearPage(el) {
    if (el._task) { el._task.cancel(); el._task = null; }
    var c = el.querySelector('canvas');
    if (c) { c.width = 0; c.remove(); }
    el._drawn = 0;
  }
  function sizePage(el) {
    var w = fit(), r = ratios[el._n] || ratios[1] || 1.414;
    el.style.width = w + 'px';
    el.style.height = (w * r) + 'px';
  }
  function draw(el) {
    var want = sharp();
    if (!pdf || !el._near || el._busy || el._drawn >= want) return;
    el._busy = true;
    var mine = pdf;
    pdf.getPage(el._n).then(function (page) {
      if (mine !== pdf) return;
      var size = page.getViewport({ scale: 1 });
      if (ratios[el._n] !== size.height / size.width) { ratios[el._n] = size.height / size.width; sizePage(el); }
      var scale = Math.min(
        fit() * want * dpr / size.width,
        Math.sqrt(MAX_PIXELS / (size.width * size.height)),
        8000 / Math.max(size.width, size.height)
      );
      var viewport = page.getViewport({ scale: scale });
      var canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      el._task = page.render({ canvas: canvas, viewport: viewport });
      return el._task.promise.then(function () {
        el._task = null;
        if (mine !== pdf || !el._near) { canvas.width = 0; return; }
        var old = el.querySelector('canvas');
        if (old) { old.width = 0; old.remove(); }
        el.appendChild(canvas);
        el._drawn = want;
      });
    }).catch(function (e) {
      el._task = null;
      if (mine === pdf && !(e && e.name === 'RenderingCancelledException')) post({ t: 'error', id: shownId, code: 'DRAW' });
    }).then(function () {
      el._busy = false;
      if (mine === pdf && el._near && el._drawn < sharp()) draw(el);
    });
  }

  function showPages(n) {
    if (io) io.disconnect();
    pagesEl.textContent = '';
    io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        var el = e.target;
        el._near = e.isIntersecting;
        if (el._near) draw(el); else clearPage(el);
      });
    }, { rootMargin: '60% 0px' });
    for (var i = 1; i <= n; i++) {
      var el = document.createElement('div');
      el.className = 'pg';
      el._n = i; el._drawn = 0;
      sizePage(el);
      pagesEl.appendChild(el);
      io.observe(el);
    }
  }

  function open(id, data) {
    if (task) { task.destroy(); task = null; }
    pdf = null; ratios = {};
    if (io) io.disconnect();
    pagesEl.textContent = '';
    window.scrollTo(0, 0);
    var mine = task = lib.getDocument({
      data: data, worker: worker, useWasm: true, useWorkerFetch: false, BinaryDataFactory: BundleData,
    });
    mine.promise.then(function (doc) {
      if (mine !== task) return;
      return doc.getPage(1).then(function (p1) {
        if (mine !== task) return;
        var s = p1.getViewport({ scale: 1 });
        ratios[1] = s.height / s.width;
        pdf = doc; shownId = id;
        showPages(doc.numPages);
        post({ t: 'shown', id: id, pages: doc.numPages });
      });
    }).catch(function () { if (mine === task) post({ t: 'error', id: id, code: 'DRAW' }); });
  }

  function onMessage(e) {
    var m;
    try { m = JSON.parse(e.data); } catch (x) { return; }
    if (m.t === 'open') { parts = []; partsId = m.id; }
    else if (m.t === 'part' && m.id === partsId && parts) parts.push(m.d);
    else if (m.t === 'end' && m.id === partsId && parts) {
      var b64 = parts.join(''); parts = null;
      var data;
      try { data = bytesOf(b64); } catch (x) { post({ t: 'error', id: m.id, code: 'DRAW' }); return; }
      open(m.id, data);
    }
  }
  window.addEventListener('message', onMessage);
  document.addEventListener('message', onMessage);

  // Zoomed: the pages near the visible part again, sharper. Turned / resized: new page sizes.
  var timer = null, lastW = fit();
  var redraw = function () {
    clearTimeout(timer);
    timer = setTimeout(function () {
      var w = fit(), resized = w !== lastW;
      lastW = w;
      Array.prototype.forEach.call(pagesEl.children, function (el) {
        if (resized) { sizePage(el); clearPage(el); }
        draw(el);
      });
    }, 250);
  };
  if (window.visualViewport) window.visualViewport.addEventListener('resize', redraw);
  window.addEventListener('resize', redraw);

  // One finger sideways, not zoomed: next / previous document
  var sx = 0, sy = 0, st = 0, multi = false;
  document.addEventListener('touchstart', function (e) {
    if (e.touches.length > 1) { multi = true; return; }
    multi = false; sx = e.touches[0].clientX; sy = e.touches[0].clientY; st = Date.now();
  }, { passive: true });
  document.addEventListener('touchend', function (e) {
    if (multi || e.touches.length) return;
    var t = e.changedTouches[0], dx = t.clientX - sx, dy = t.clientY - sy;
    if (zoom() <= 1.05 && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5 && Date.now() - st < 700) {
      post({ t: 'swipe', dir: dx < 0 ? 1 : -1 });
    }
  }, { passive: true });
  // No long-press menu ("Save image"): the plans are only viewed here
  document.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  import(blobUrl(B.lib)).then(function (m) {
    lib = m;
    worker = new lib.PDFWorker({ port: new Worker(blobUrl(B.worker), { type: 'module' }) });
    post({ t: 'ready' });
  }).catch(function () { post({ t: 'error', code: 'VIEWER' }); });
})();
`;

let html: string | null = null;

/** The whole page with pdf.js inside (built on first use: the bundle is ~2.3 MB of text) */
export function viewerHtml() {
  if (html) return html;
  // Loaded here, not at start-up
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const bundle = require('./pdfjs/pdfjsBundle') as typeof import('./pdfjs/pdfjsBundle');
  // Safe inside <script>: no "</script" or "<!--" can end it early
  const data = JSON.stringify(bundle).replace(/<\//g, '<\\/').replace(/<!--/g, '<\\!--');
  html = '<!DOCTYPE html><html><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=6, user-scalable=yes">'
    + `<style>${STYLE}</style></head><body><div id="pages"></div>`
    + `<script>window.__PDFJS=${data};</script><script>${SCRIPT}</script></body></html>`;
  return html;
}
