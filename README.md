# Woo Export & Viewer

Exports WooCommerce products (incl. variations) via the REST API and writes either JSONL or CSV.
Includes a local viewer UI and a JSONL→CSV converter.

## Setup
1. `npm install` (only needed if you use dotenv)
2. Copy `.env.example` → `.env` and fill in `WOO_URL`, `WOO_KEY`, `WOO_SECRET`.

## Export products
```bash
node woo_export.mjs

node viewer.mjs
# open http://localhost:3333

node jsonl_to_csv.mjs
# or OUTPUT=products.csv node jsonl_to_csv.mjs
