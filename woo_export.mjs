import fs from 'node:fs';
// ── Force-load .env that sits NEXT TO THIS FILE ───────────────────────────────
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const envPath = path.join(__dirname, '.env');
dotenv.config({ path: envPath, override: true, debug: true }); // <-- override!

// Read vars (no hard-coded fallbacks)
const WOO_URL    = process.env.WOO_URL;
const WOO_KEY    = process.env.WOO_KEY;
const WOO_SECRET = process.env.WOO_SECRET;
const OUTPUT = process.env.OUTPUT;


if (!/^https?:\/\//.test(WOO_URL || '')) {
  throw new Error(`Missing WOO_URL in ${envPath} (include https://)`);
}
if (!WOO_KEY || !WOO_SECRET) {
  throw new Error(`Missing WOO_KEY or WOO_SECRET in ${envPath}`);
}

// Optional: confirm what's being used (keys truncated)
console.log('Using:', {
  WOO_URL,
  WOO_KEY: (WOO_KEY || '').slice(0,6) + '…',
  WOO_SECRET: (WOO_SECRET || '').slice(0,6) + '…'
});

function stripHtml(s=''){ return s.replace(/<(script|style)[\s\S]*?<\/\1>/gi,'').replace(/<[^>]+>/g,'').replace(/\s+/g,' ').trim(); }
function flatten(a){ return Array.isArray(a) ? a.join('|') : ''; }

async function fetchJSON(url, {headers={}} = {}) {
  const res = await fetch(url, {headers});
  if (!res.ok) {
    const text = await res.text();
    const err = new Error(`HTTP ${res.status} ${res.statusText} for ${url}\n${text.slice(0,500)}`);
    err.status = res.status;
    throw err;
  }
  const data = await res.json();
  return {data, headers: res.headers};
}

async function wcGet(pathname, params={}) {
  const base = WOO_URL.replace(/\/$/, '');
  const qs = new URLSearchParams({
    ...params,
    consumer_key: WOO_KEY,
    consumer_secret: WOO_SECRET
  }).toString();

  const pretty = `${base}/wp-json/wc/v3/${pathname.replace(/^\//,'')}?${qs}`;
  const ugly   = `${base}/index.php?rest_route=/wc/v3/${pathname.replace(/^\//,'')}&${qs}`;
  const headers = {'Accept':'application/json','User-Agent':'woo-export/1.0'};

  for (const url of [pretty, ugly]) {
    for (let attempt=0; attempt<3; attempt++) {
      try {
        return await fetchJSON(url, {headers});
      } catch (e) {
        // retry on 429/5xx, switch URL on 404
        if (e.status && e.status !== 429 && e.status < 500 && e.status !== 404) throw e;
        await new Promise(r => setTimeout(r, 500*(attempt+1)));
        if (e.status === 404) break;
      }
    }
  }
  throw new Error('All wc/v3 endpoints failed (pretty & index.php). Is WooCommerce REST API reachable?');
}

async function getAllProducts(status='any') {
  let page=1, per_page=100, out=[];
  while (true) {
    const {data, headers} = await wcGet('products', {per_page, page, status});
    if (!Array.isArray(data) || data.length===0) break;
    out.push(...data);
    const totalPages = Number(headers.get('x-wp-totalpages') ?? '1');
    if (page >= totalPages) break;
    page++;
  }
  return out;
}

async function getVariations(productId) {
  let page=1, per_page=100, out=[];
  while (true) {
    const {data, headers} = await wcGet(`products/${productId}/variations`, {per_page, page});
    if (!Array.isArray(data) || data.length===0) break;
    out.push(...data);
    const totalPages = Number(headers.get('x-wp-totalpages') ?? '1');
    if (page >= totalPages) break;
    page++;
  }
  return out;
}

// helper: pull only the "Size" attribute (case-insensitive, handles "option" vs "options")
function extractSizeAttribute(p) {
  const attrs = Array.isArray(p.attributes) ? p.attributes : [];
  for (const a of attrs) {
    const name = String(a?.name || '').toLowerCase().replace(/^pa_/, '');
    if (name === 'size') {
      if ('option' in a && a.option != null) return a.option;     // variation row: e.g., "L"
      if (Array.isArray(a.options)) return a.options;              // parent row: e.g., ["S","M","L"]
    }
  }
  return null;
}

// keep your stripHtml the same as before
function mapRecord(p) {
  const imgs  = (p.images || []).map(i => i.src).filter(Boolean);
  const price = p.price || p.sale_price || p.regular_price || '';
  const size  = extractSizeAttribute(p);

  return {
    name: p.name || '',
    short_desc: stripHtml(p.short_description || ''),
    description: stripHtml(p.description || ''),
    price,
    attributes: (size !== null ? { Size: size } : {}),  // only "Size"
    type: p.type || '',
    image_urls: imgs,
    permalink: p.permalink || ''
  };
}


async function run() {
  if (!/^https?:\/\//.test(WOO_URL)) throw new Error('Set WOO_URL, WOO_KEY, WOO_SECRET.');
  const parents = await getAllProducts('any');

  const sellable = [];
  for (const p of parents) {
    if (p.type === 'variable') {
      const vars = await getVariations(p.id);
      for (const v of vars) {
        const merged = {...p, ...v};
        if (!merged.images?.length) merged.images = p.images || [];
        sellable.push(merged);
      }
    } else {
      sellable.push(p);
    }
  }

  const fh = fs.createWriteStream(OUTPUT, {encoding:'utf8'});
  for (const item of sellable) fh.write(JSON.stringify(mapRecord(item))+'\n');
  fh.end();
  console.log(`Wrote ${sellable.length} records to ${OUTPUT}`);
}

run().catch(e => { console.error('FAILED:', e.message); process.exit(1); });
