#!/usr/bin/env node
/**
 * Bike Geometry & Component Spec Crawler
 *
 * Fetches a bike's geometry & component spec from a manufacturer URL,
 * GeometryGeeks, or 99Spokes-style page (or a local HTML file / dry-run)
 * and extracts normalized geometry + component specs into JSON.
 *
 * Usage:
 *   node pipeline/crawl_bike_details.mjs --url <bike-url> [--id <slug>] [--out <path>]
 *   node pipeline/crawl_bike_details.mjs --html <local-file.html> [--id <slug>] [--out <path>]
 *   node pipeline/crawl_bike_details.mjs --dry-run [--out <path>]
 *   node pipeline/crawl_bike_details.mjs --help
 */
import fs from 'node:fs';
import path from 'node:path';

const SPECS_DIR = path.resolve(process.cwd(), 'pipeline/specs');

function printHelp() {
  console.log(`Bike Geometry & Component Spec Crawler

Usage:
  node pipeline/crawl_bike_details.mjs --url <bike-url> [--id <slug>] [--out <path>]
  node pipeline/crawl_bike_details.mjs --html <local-file.html> [--id <slug>] [--out <path>]
  node pipeline/crawl_bike_details.mjs --dry-run [--out <path>]
  node pipeline/crawl_bike_details.mjs --help

Options:
  --url <url>      Fetch bike page HTML from a manufacturer, GeometryGeeks, or 99Spokes URL
  --html <path>    Read bike page HTML from a local file
  --id <slug>      Output spec ID / slug (default: derived from brand & model)
  --out <path>     Output JSON file path (default: pipeline/specs/<id>.json)
  --dry-run        Run extraction using built-in sample HTML (or --html/--url) without requiring network
  --help, -h       Show this help message
`);
}

function parseArgs(argv) {
  const getArg = (flag) => {
    const idx = argv.indexOf(flag);
    return idx !== -1 && argv[idx + 1] && !argv[idx + 1].startsWith('--') ? argv[idx + 1] : null;
  };
  return {
    help: argv.includes('--help') || argv.includes('-h'),
    dryRun: argv.includes('--dry-run'),
    url: getArg('--url'),
    htmlPath: getArg('--html'),
    id: getArg('--id'),
    out: getArg('--out'),
  };
}

function stripTags(str) {
  return String(str || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseNumber(str) {
  if (str === null || str === undefined) return null;
  const m = String(str).replace(/,/g, '').match(/(\d+(?:\.\d+)?)/);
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

function extractTableRows(html) {
  const rows = [];
  const rowMatches = html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi);
  for (const rm of rowMatches) {
    const cells = [...rm[1].matchAll(/<(?:th|td)[^>]*>([\s\S]*?)<\/(?:th|td)>/gi)].map((c) => stripTags(c[1]));
    if (cells.length >= 2 && cells[0]) {
      rows.push({ label: cells[0], values: cells.slice(1) });
    }
  }
  return rows;
}

function extractDefinitionPairs(html) {
  const pairs = [];
  const dtMatches = html.matchAll(/<dt[^>]*>([\s\S]*?)<\/dt>\s*<dd[^>]*>([\s\S]*?)<\/dd>/gi);
  for (const m of dtMatches) {
    pairs.push({ label: stripTags(m[1]), value: stripTags(m[2]) });
  }
  return pairs;
}

function extractGeometry(html, rows) {
  const geo = {};
  const labelMap = [
    ['stackMm', /^(?:stack)$/i],
    ['reachMm', /^(?:reach)$/i],
    ['headTubeAngleDeg', /^(?:head\s*tube\s*angle|hta)$/i],
    ['seatTubeAngleDeg', /^(?:seat\s*tube\s*angle|sta)$/i],
    ['bbDropMm', /^(?:bb\s*drop|bottom\s*bracket\s*drop)$/i],
    ['chainstayMm', /^(?:chain\s*stay(?:\s*length)?)$/i],
    ['topTubeLengthMm', /^(?:top\s*tube(?:\s*length)?|effective\s*top\s*tube)$/i],
    ['headTubeLengthMm', /^(?:head\s*tube(?:\s*length)?)$/i],
    ['forkRakeMm', /^(?:fork\s*(?:rake|offset))$/i],
    ['wheelbaseMm', /^(?:wheel\s*base)$/i],
  ];

  for (const row of rows) {
    for (const [key, re] of labelMap) {
      if (geo[key] == null && re.test(row.label)) {
        const val = parseNumber(row.values[0]);
        if (val !== null) geo[key] = val;
      }
    }
  }

  const textPatterns = [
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

  for (const [key, re] of textPatterns) {
    if (geo[key] == null) {
      const m = html.match(re);
      if (m) geo[key] = Number(m[1]);
    }
  }

  return {
    stackMm: geo.stackMm ?? null,
    reachMm: geo.reachMm ?? null,
    headTubeAngleDeg: geo.headTubeAngleDeg ?? null,
    seatTubeAngleDeg: geo.seatTubeAngleDeg ?? null,
    bbDropMm: geo.bbDropMm ?? null,
    chainstayMm: geo.chainstayMm ?? null,
    topTubeLengthMm: geo.topTubeLengthMm ?? null,
    headTubeLengthMm: geo.headTubeLengthMm ?? null,
    forkRakeMm: geo.forkRakeMm ?? null,
    wheelbaseMm: geo.wheelbaseMm ?? null,
  };
}

function extractComponents(rows, pairs, product) {
  const allEntries = [
    ...rows.map((r) => ({ label: r.label, value: r.values[0] || '' })),
    ...pairs,
  ];

  const findVal = (re) => {
    const hit = allEntries.find((e) => re.test(e.label) && e.value);
    return hit ? hit.value : null;
  };

  const msrpRaw = findVal(/^(?:msrp|price|retail\s*price)$/i);
  const msrpUsd =
    parseNumber(product?.offers?.price || product?.offers?.[0]?.price) ??
    parseNumber(msrpRaw);

  const weightRaw = findVal(/^(?:weight|claimed\s*weight)$/i);

  return {
    fork: findVal(/^fork$/i),
    wheelset: findVal(/^(?:wheelset|wheels|rims)$/i),
    tires: findVal(/^(?:tires|tyres)$/i),
    drivetrain: findVal(/^(?:crankset|drivetrain|groupset|crankset\s*\/\s*drivetrain)$/i),
    brakes: findVal(/^brakes$/i),
    handlebars: findVal(/^(?:handlebars?|bar)$/i),
    stem: findVal(/^stem$/i),
    saddle: findVal(/^saddle$/i),
    msrpUsd,
    weight: weightRaw,
  };
}

const SAMPLE_HTML = `<!doctype html>
<html>
<head>
  <title>Cannondale SuperSix EVO Hi-MOD 2</title>
  <script type="application/ld+json">
  {
    "@context": "https://schema.org",
    "@type": "Product",
    "name": "SuperSix EVO Hi-MOD 2",
    "brand": { "@type": "Brand", "name": "Cannondale" },
    "offers": { "@type": "Offer", "price": "8300", "priceCurrency": "USD" }
  }
  </script>
</head>
<body>
  <h1>Cannondale SuperSix EVO Hi-MOD 2 (54cm)</h1>
  <table id="geometry">
    <tr><th>Stack</th><td>555 mm</td></tr>
    <tr><th>Reach</th><td>384 mm</td></tr>
    <tr><th>Head Tube Angle</th><td>73.0°</td></tr>
    <tr><th>Seat Tube Angle</th><td>73.7°</td></tr>
    <tr><th>BB Drop</th><td>72 mm</td></tr>
    <tr><th>Chainstay</th><td>410 mm</td></tr>
    <tr><th>Top Tube</th><td>546 mm</td></tr>
    <tr><th>Head Tube Length</th><td>148 mm</td></tr>
    <tr><th>Fork Rake</th><td>45 mm</td></tr>
    <tr><th>Wheelbase</th><td>988 mm</td></tr>
  </table>
  <dl id="components">
    <dt>Fork</dt><dd>SuperSix EVO Hi-MOD Carbon, integrated crown race, 12x100mm thru-axle</dd>
    <dt>Wheelset</dt><dd>HollowGram R-SL 50, Carbon, 50mm deep</dd>
    <dt>Tires</dt><dd>Continental Grand Prix 5000, 700x25c</dd>
    <dt>Crankset/Drivetrain</dt><dd>Shimano Ultegra Di2 R8170 12-speed, 52/36T</dd>
    <dt>Brakes</dt><dd>Shimano Ultegra R8170 hydraulic disc, 160/140mm</dd>
    <dt>Handlebars</dt><dd>Vision Trimax Carbon Aero</dd>
    <dt>Stem</dt><dd>Cannondale C1 Conceal, Alloy</dd>
    <dt>Saddle</dt><dd>Prologo Dimension TiRox NDR</dd>
    <dt>MSRP</dt><dd>$8,300</dd>
    <dt>Weight</dt><dd>7.3 kg (16.1 lbs)</dd>
  </dl>
</body>
</html>`;

export function parseBikeHtml(html, sourceUrl = null, overrideId = null) {
  const product = extractJsonLd(html);
  const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  const name = product?.name || titleMatch?.[1]?.trim() || 'Unknown Bike';
  const brand =
    (typeof product?.brand === 'string' ? product.brand : product?.brand?.name) ||
    (sourceUrl ? new URL(sourceUrl).hostname.replace(/^www\./, '').split('.')[0] : 'Unknown');

  const rows = extractTableRows(html);
  const pairs = extractDefinitionPairs(html);
  const geometry = extractGeometry(html, rows);
  const components = extractComponents(rows, pairs, product);

  const id =
    overrideId ||
    `${brand}-${name}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48);

  return {
    id,
    sourceUrl,
    brand,
    model: name,
    extractedAt: new Date().toISOString(),
    geometry,
    components,
  };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    return;
  }

  let html = '';
  let sourceUrl = opts.url || null;

  if (opts.htmlPath) {
    html = fs.readFileSync(path.resolve(opts.htmlPath), 'utf8');
  } else if (opts.url) {
    const res = await fetch(opts.url, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml',
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} fetching ${opts.url}`);
    }
    html = await res.text();
  } else if (opts.dryRun) {
    html = SAMPLE_HTML;
    sourceUrl = 'dry-run://sample';
  } else {
    printHelp();
    process.exit(1);
  }

  const spec = parseBikeHtml(html, sourceUrl, opts.id || (opts.dryRun && !opts.htmlPath && !opts.url ? 'sample-enriched' : null));

  if (opts.out) {
    const outPath = path.resolve(opts.out);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(spec, null, 2));
    console.log(`Wrote enriched spec -> ${outPath}`);
  } else if (opts.dryRun) {
    console.log(JSON.stringify(spec, null, 2));
  } else {
    fs.mkdirSync(SPECS_DIR, { recursive: true });
    const outPath = path.join(SPECS_DIR, `${spec.id}.json`);
    fs.writeFileSync(outPath, JSON.stringify(spec, null, 2));
    console.log(`Wrote enriched spec -> ${outPath}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
