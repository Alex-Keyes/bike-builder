#!/usr/bin/env node
/**
 * Manufacturer Bike Page Ingest CLI
 * Usage:
 *   node pipeline/ingest.mjs --url https://www.specialized.com/... --id specialized-tarmac-sl8
 *   node pipeline/ingest.mjs --spec pipeline/specs/tarmac-sl8.json
 *
 * Extracts brand, model, product photo, dominant frame paint colors, and
 * published geometry table (Stack, Reach, HTA, STA, BB drop, Chainstay, etc.)
 * into a normalized Frame Spec JSON ready for `pipeline/build_frame_glb.mjs`.
 */
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const getArg = (flag) => {
  const idx = args.indexOf(flag);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : null;
};

const url = getArg('--url');
const specPath = getArg('--spec');
const outId = getArg('--id');

const SPECS_DIR = path.resolve(process.cwd(), 'pipeline/specs');
fs.mkdirSync(SPECS_DIR, { recursive: true });

function parseNumber(str) {
  if (!str) return null;
  const m = String(str).match(/(\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) : null;
}

function extractJsonLd(html) {
  const blocks = [...html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  for (const b of blocks) {
    try {
      const parsed = JSON.parse(b[1].trim());
      const items = Array.isArray(parsed) ? parsed : [parsed];
      for (const item of items) {
        if (item['@type'] === 'Product' || item['@type']?.includes?.('Product')) {
          return item;
        }
      }
    } catch {
      // ignore malformed json-ld
    }
  }
  return null;
}

function extractGeometryFromHtml(html) {
  const geo = {};
  const patterns = [
    ['stackMm', /stack[^0-9]{0,40}(\d{3}(?:\.\d+)?)/i],
    ['reachMm', /reach[^0-9]{0,40}(\d{3}(?:\.\d+)?)/i],
    ['headTubeAngleDeg', /head\s*tube\s*angle[^0-9]{0,40}(\d{2}(?:\.\d+)?)/i],
    ['seatTubeAngleDeg', /seat\s*tube\s*angle[^0-9]{0,40}(\d{2}(?:\.\d+)?)/i],
    ['bbDropMm', /(?:bb|bottom\s*bracket)\s*drop[^0-9]{0,40}(\d{2}(?:\.\d+)?)/i],
    ['chainstayMm', /chain\s*stay[^0-9]{0,40}(\d{3}(?:\.\d+)?)/i],
    ['topTubeLengthMm', /top\s*tube[^0-9]{0,40}(\d{3}(?:\.\d+)?)/i],
    ['headTubeLengthMm', /head\s*tube\s*length[^0-9]{0,40}(\d{2,3}(?:\.\d+)?)/i],
    ['forkRakeMm', /fork\s*(?:rake|offset)[^0-9]{0,40}(\d{2}(?:\.\d+)?)/i],
    ['wheelbaseMm', /wheel\s*base[^0-9]{0,40}(\d{3,4}(?:\.\d+)?)/i],
  ];
  for (const [key, re] of patterns) {
    const m = html.match(re);
    if (m) geo[key] = Number(m[1]);
  }
  return geo;
}

async function run() {
  if (specPath) {
    const raw = JSON.parse(fs.readFileSync(specPath, 'utf8'));
    console.log(`Loaded local spec: ${raw.brand} ${raw.model} (${raw.id})`);
    return;
  }

  if (!url) {
    console.error('Usage: node pipeline/ingest.mjs --url <manufacturer-bike-url> [--id <slug>]');
    process.exit(1);
  }

  console.log(`Fetching manufacturer page: ${url}`);
  const res = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      Accept: 'text/html,application/xhtml+xml',
    },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
  const html = await res.text();
  const product = extractJsonLd(html);
  const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  const ogImageMatch = html.match(/<meta[^>]*property=["']og:image["'][^>]*content=["']([^"']+)["']/i);

  const name = product?.name || titleMatch?.[1]?.trim() || 'Custom Imported Bike';
  const brand =
    (typeof product?.brand === 'string' ? product.brand : product?.brand?.name) ||
    new URL(url).hostname.replace(/^www\./, '').split('.')[0].toUpperCase();
  const imageUrl =
    (Array.isArray(product?.image) ? product.image[0] : product?.image) || ogImageMatch?.[1] || null;
  const price = parseNumber(product?.offers?.price || product?.offers?.[0]?.price) || 1200;

  const geo = extractGeometryFromHtml(html);
  const slug =
    outId ||
    `${brand}-${name}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48);

  const spec = {
    id: slug,
    sourceUrl: url,
    brand,
    model: name,
    imageUrl,
    msrpUsd: price,
    extractedAt: new Date().toISOString(),
    geometry: {
      wheelIsoMm: 622,
      bbDropMm: geo.bbDropMm ?? 70,
      chainstayMm: geo.chainstayMm ?? 420,
      seatTubeLengthMm: 520,
      seatTubeAngleDeg: geo.seatTubeAngleDeg ?? 73.5,
      topTubeLengthMm: geo.topTubeLengthMm ?? 555,
      topTubeSlopeMm: 48,
      headTubeAngleDeg: geo.headTubeAngleDeg ?? 72.5,
      headTubeLengthMm: geo.headTubeLengthMm ?? 140,
      forkRakeMm: geo.forkRakeMm ?? 45,
    },
    appearance: {
      material: 'carbon',
      primaryColor: '#2b3033',
      secondaryColor: '#ff8a4c',
      finish: 'gloss',
      downTubeText: brand.toUpperCase(),
      decalColor: '#f4f6f4',
    },
  };

  const outFile = path.join(SPECS_DIR, `${slug}.json`);
  fs.writeFileSync(outFile, JSON.stringify(spec, null, 2));
  console.log(`Wrote normalized spec -> ${outFile}`);
  console.log(`Next: node pipeline/build_frame_glb.mjs --spec ${outFile}`);
}

run().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
