// viewer.mjs — Node 18+, zero deps
// Run: node viewer.mjs  → http://localhost:3333
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import readline from 'node:readline';
import 'dotenv/config';

const PORT = Number(process.env.PORT || 3333);
const DATA_FILE = process.env.DATA_FILE || path.resolve(process.cwd(), 'products.jsonl');

let DATA = [];
let LOADED = false;

async function loadJsonlOnce() {
  if (LOADED) return DATA;
  if (!fs.existsSync(DATA_FILE)) {
    console.error(`Could not find ${DATA_FILE}.`);
    process.exit(1);
  }
  console.log(`Loading ${DATA_FILE}...`);
  const rl = readline.createInterface({
    input: fs.createReadStream(DATA_FILE, { encoding: 'utf8' }),
    crlfDelay: Infinity
  });
  DATA = [];
  for await (const line of rl) {
    const s = line.trim();
    if (!s) continue;
    try { DATA.push(JSON.parse(s)); } catch {}
  }
  LOADED = true;
  console.log(`Loaded ${DATA.length} records.`);
  return DATA;
}

function filterSortPaginate({ q = '', sortBy = 'name', sortDir = 'asc', page = 1, perPage = 50 }) {
  const needle = (q || '').toLowerCase();
  let rows = DATA;

  if (needle) {
    rows = rows.filter(r => {
      const fields = [
        r.name, r.sku, r.type, r.categories, r.tags,
        r.permalink, r.item_id, r.parent_id
      ].map(v => (v == null ? '' : String(v).toLowerCase()));
      return fields.some(v => v.includes(needle));
    });
  }

  const dir = sortDir === 'desc' ? -1 : 1;
  rows = rows.slice().sort((a, b) => {
    const av = (a?.[sortBy] ?? '').toString().toLowerCase();
    const bv = (b?.[sortBy] ?? '').toString().toLowerCase();
    if (av < bv) return -1 * dir;
    if (av > bv) return  1 * dir;
    return 0;
  });

  const total = rows.length;
  page = Math.max(1, Number(page) || 1);
  perPage = Math.min(200, Math.max(1, Number(perPage) || 50));
  const start = (page - 1) * perPage;
  const items = rows.slice(start, start + perPage);
  return { page, perPage, total, items, all: rows };
}

function schemaFor(rows) {
  const root = new Set();
  const attr = new Set();
  const meta = new Set();
  for (const r of rows) {
    Object.keys(r || {}).forEach(k => root.add(k));
    if (r?.attributes && typeof r.attributes === 'object') {
      Object.keys(r.attributes).forEach(k => attr.add(k));
    }
    if (r?.meta && typeof r.meta === 'object') {
      Object.keys(r.meta).forEach(k => meta.add(k));
    }
  }
  return {
    root_keys: Array.from(root).sort(),
    attribute_keys: Array.from(attr).sort(),
    meta_keys: Array.from(meta).sort(),
    sample: rows[0] ?? null
  };
}

const STYLES = `
:root { --bg:#0b0f14; --fg:#e7edf3; --muted:#9fb3c8; --card:#121821; --accent:#59b2ff;}
body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.45 system-ui,Segoe UI,Roboto,Arial}
header{padding:14px 18px;background:#0f1520;border-bottom:1px solid #223042;display:flex;gap:12px;align-items:center}
input,select,button{background:#0c131c;color:var(--fg);border:1px solid #223042;border-radius:8px;padding:8px 10px}
button{cursor:pointer}
.wrap{display:grid;grid-template-columns:1fr 420px;gap:14px;padding:14px}
table{width:100%;border-collapse:collapse;background:var(--card);border-radius:12px;overflow:hidden}
th,td{padding:10px;border-bottom:1px solid #223042;vertical-align:top}
th{text-align:left;background:#101826;position:sticky;top:0}
tr:hover{background:#0f1a26}
.right{margin-left:auto;color:var(--muted)}
.pill{background:#11273a;color:#9fd1ff;padding:2px 6px;border-radius:999px;font-size:12px}
.thumb{width:42px;height:42px;object-fit:cover;border-radius:8px}
pre{white-space:pre-wrap;background:#0c131c;border:1px solid #223042;border-radius:12px;padding:12px}
a.btn,button.btn{background:#123250;border:1px solid #234a70;padding:8px 12px;border-radius:8px;text-decoration:none;color:var(--fg)}
@media(max-width:980px){ .wrap{grid-template-columns:1fr} }
`;

const INDEX_HTML = `<!doctype html><html><head><meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>Woo Products Viewer</title>
<style>${STYLES}</style></head><body>
<header>
  <strong>Woo Products Viewer</strong>
  <input id="q" placeholder="Search name / SKU / category..." style="min-width:260px"/>
  <label>Sort</label>
  <select id="sortBy"><option>name</option><option>price</option><option>sku</option><option>item_id</option><option>date_modified</option></select>
  <select id="sortDir"><option>asc</option><option>desc</option></select>
  <select id="perPage"><option>25</option><option selected>50</option><option>100</option><option>200</option></select>
  <button id="prev">Prev</button><button id="next">Next</button>
  <a class="btn" id="btnPretty" target="_blank">Pretty JSON (page)</a>
  <a class="btn" id="btnSchema" target="_blank">Schema</a>
  <div class="right" id="meta"></div>
</header>
<div class="wrap">
  <div>
    <table id="tbl"><thead><tr>
      <th>Thumb</th><th>Name</th><th>SKU</th><th>Price</th><th>Stock</th><th>Type</th><th>Categories</th><th>Link</th>
    </tr></thead><tbody></tbody></table>
  </div>
  <div>
    <div style="margin-bottom:6px;color:#9fb3c8">Details</div>
    <pre id="detail">Select a row…</pre>
  </div>
</div>
<script>
  let page=1;
  const q=document.getElementById('q');
  const sortBy=document.getElementById('sortBy');
  const sortDir=document.getElementById('sortDir');
  const perPage=document.getElementById('perPage');
  const meta=document.getElementById('meta');
  const tbody=document.querySelector('#tbl tbody');
  const detail=document.getElementById('detail');
  const btnPretty=document.getElementById('btnPretty');
  const btnSchema=document.getElementById('btnSchema');

  function qs(){ return new URLSearchParams({q:q.value,sortBy:sortBy.value,sortDir:sortDir.value,page:String(page),perPage:perPage.value}); }

  async function load(){
    const params = qs();
    const res = await fetch('/api/products?'+params.toString());
    const {page:p, perPage:pp, total, items} = await res.json();
    page = p;
    meta.textContent = \`Page \${p} • \${items.length} shown • \${total} total\`;
    tbody.innerHTML = items.map(r => {
      const img = Array.isArray(r.image_urls) && r.image_urls.length ? r.image_urls[0] : '';
      const cats = (r.categories || '').split('|').filter(Boolean).slice(0,3).join(', ');
      const stock = r.in_stock ? '<span class="pill">in stock</span>' : '<span class="pill" style="opacity:.6">out</span>';
      const price = r.price || r.sale_price || r.regular_price || '';
      const link = r.permalink ? \`<a href="\${r.permalink}" target="_blank">view</a>\` : '';
      return \`<tr data-id="\${r.item_id}"><td>\${img?'<img class="thumb" src="'+img+'">':''}</td>
        <td>\${r.name || ''}</td><td>\${r.sku || ''}</td><td>\${price}</td>
        <td>\${stock}</td><td>\${r.type || ''}</td><td>\${cats}</td><td>\${link}</td></tr>\`;
    }).join('');
    [...tbody.querySelectorAll('tr')].forEach(tr=>{
      tr.addEventListener('click', async () => {
        const id = tr.getAttribute('data-id');
        const r = await (await fetch('/api/product/'+id)).json();
        detail.textContent = JSON.stringify(r, null, 2);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });
    btnPretty.href = '/pretty?'+params.toString();
    btnSchema.href = '/schema?'+params.toString();
  }

  document.getElementById('prev').onclick = () => { if (page>1) { page--; load(); } };
  document.getElementById('next').onclick = () => { page++; load(); };
  q.oninput = () => { page=1; load(); };
  sortBy.onchange = sortDir.onchange = perPage.onchange = () => { page=1; load(); };
  load();
</script>
</body></html>
`;

const PRETTY_HTML = (json) => `<!doctype html><html><head><meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>Pretty JSON</title><style>${STYLES}</style></head>
<body><header><strong>Pretty JSON</strong>
<a class="btn" href="javascript:copy()" id="copyBtn">Copy</a>
<a class="btn" id="dl">Download .json</a>
</header>
<div style="padding:14px"><pre id="j"></pre></div>
<script>
const data = ${JSON.stringify(json, null, 2)};
document.getElementById('j').textContent = JSON.stringify(data, null, 2);
document.getElementById('dl').href = 'data:application/json;charset=utf-8,'+encodeURIComponent(JSON.stringify(data, null, 2));
document.getElementById('dl').download = 'products_page.json';
function copy(){ navigator.clipboard.writeText(JSON.stringify(data,null,2)); }
</script></body></html>`;

function send(res, code, body, type='text/html') {
  res.writeHead(code, {'Content-Type': type});
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  try {
    const u = url.parse(req.url, true);

    if (u.pathname === '/') {
      return send(res, 200, INDEX_HTML);
    }

    if (u.pathname === '/api/products') {
      await loadJsonlOnce();
      const { q='', sortBy='name', sortDir='asc', page='1', perPage='50', pretty='0', itemsOnly='0' } = u.query;
      const result = filterSortPaginate({ q, sortBy, sortDir, page, perPage });
      if (pretty === '1') {
        const payload = itemsOnly === '1' ? result.items : result;
        return send(res, 200, JSON.stringify(payload, null, 2), 'application/json; charset=utf-8');
      }
      return send(res, 200, JSON.stringify(result), 'application/json; charset=utf-8');
    }

    if (u.pathname?.startsWith('/api/product/')) {
      await loadJsonlOnce();
      const id = u.pathname.split('/').pop();
      const obj = DATA.find(r => String(r.item_id) === id) || { error: 'Not found' };
      return send(res, 200, JSON.stringify(obj, null, 2), 'application/json; charset=utf-8');
    }

    if (u.pathname === '/schema') {
      await loadJsonlOnce();
      const { q='', sortBy='name', sortDir='asc', page='1', perPage='50' } = u.query;
      const { items, all } = filterSortPaginate({ q, sortBy, sortDir, page, perPage });
      const sch = schemaFor(items);
      return send(res, 200, PRETTY_HTML({ scope: 'page', ...sch }));
    }

    if (u.pathname === '/pretty') {
      await loadJsonlOnce();
      const { q='', sortBy='name', sortDir='asc', page='1', perPage='50' } = u.query;
      const result = filterSortPaginate({ q, sortBy, sortDir, page, perPage });
      return send(res, 200, PRETTY_HTML({ page: result.page, perPage: result.perPage, total: result.total, items: result.items }));
    }

    return send(res, 404, 'Not found', 'text/plain');
  } catch (e) {
    console.error(e);
    return send(res, 500, 'Server error', 'text/plain');
  }
});

server.listen(PORT, () => {
  console.log(`Viewer running at http://localhost:${PORT}`);
});
