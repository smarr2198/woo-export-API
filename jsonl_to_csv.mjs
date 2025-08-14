// jsonl_to_csv.mjs  (Node 18+, zero deps)
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import 'dotenv/config';

const INPUT  = process.env.INPUT  ?? path.resolve(process.cwd(), 'products.jsonl');
const OUTPUT = process.env.OUTPUT ?? path.resolve(process.cwd(), 'products.csv');

const HEADERS = ['name','short_desc','description','price','size','type','image_urls','permalink'];

function cell(v) {
  if (v == null) return '';
  const s = String(v);
  const needsQuotes = /[",\n\r,]/.test(s);
  const esc = s.replace(/"/g, '""');
  return needsQuotes ? `"${esc}"` : esc;
}

async function run() {
  const out = fs.createWriteStream(OUTPUT, { encoding: 'utf8' });
  out.write('\uFEFF' + HEADERS.join(',') + '\r\n'); // BOM for Excel

  const rl = readline.createInterface({
    input: fs.createReadStream(INPUT, { encoding: 'utf8' }),
    crlfDelay: Infinity
  });

  let rows = 0;
  for await (const line of rl) {
    const s = line.trim();
    if (!s) continue;
    const r = JSON.parse(s);

    const sizeRaw = r?.attributes?.Size ?? null;
    const size = Array.isArray(sizeRaw) ? sizeRaw.join('|') : (sizeRaw ?? '');

    const imgs = Array.isArray(r.image_urls) ? r.image_urls.join('|') : '';

    const row = [
      r.name ?? '',
      r.short_desc ?? '',
      r.description ?? '',
      r.price ?? '',
      size,
      r.type ?? '',
      imgs,
      r.permalink ?? ''
    ];

    out.write(row.map(cell).join(',') + '\r\n');
    rows++;
  }
  out.end();
  console.log(`Wrote ${rows} rows to ${OUTPUT}`);
}

run().catch(err => { console.error(err); process.exit(1); });
