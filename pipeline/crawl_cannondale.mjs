#!/usr/bin/env node
/**
 * Live Cannondale Website Crawler -> Full Lineup .glb Batch Pipeline
 *
 * 1. Fetches https://www.cannondale.com/en-us/bikes
 * 2. Discovers ALL bike model families (/en-us/bikes/<category>/<subcat>/<slug>)
 * 3. Generates normalized Frame Spec JSONs in pipeline/specs/
 * 4. Compiles EVERY discovered Cannondale model to public/models/cannondale-<slug>.glb
 * 5. Updates public/models/manifest.json and src/data/cannondaleCatalog.json
 *
 * Usage:
 *   npm run pipeline:cannondale
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const SPECS_DIR = path.resolve(process.cwd(), 'pipeline/specs');
const MODELS_DIR = path.resolve(process.cwd(), 'public/models');
const CATALOG_OUT = path.resolve(process.cwd(), 'src/data/cannondaleCatalog.json');
fs.mkdirSync(SPECS_DIR, { recursive: true });
fs.mkdirSync(MODELS_DIR, { recursive: true });

const TITLE_OVERRIDES = {
  caad14: 'CAAD14',
  'supersix-evo': 'SuperSix EVO',
  'supersix-evo-cx': 'SuperSix EVO CX',
  'supersix-evo-se': 'SuperSix EVO SE',
  superx: 'SuperX',
  superslice: 'SuperSlice',
  'scalpel-ht': 'Scalpel HT',
  'habit-ht': 'Habit HT',
  'quick-cx': 'Quick CX',
  'moterra-neo-lt': 'Moterra Neo LT',
  'moterra-sl': 'Moterra SL',
  flyingv: 'FlyingV',
};

function formatModelName(slug) {
  if (TITLE_OVERRIDES[slug]) return TITLE_OVERRIDES[slug];
  return slug
    .split('-')
    .map((w) => (w.length <= 2 ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1)))
    .join(' ');
}

function buildSpecFromUrlPath(urlPath) {
  const [, , , category, subcat, slug] = urlPath.split('/');
  const id = `cannondale-${slug}`;
  const model = formatModelName(slug);
  const isElectric = category === 'electric' || slug.includes('neo');
  const isAero = slug.includes('supersix') || slug.includes('superslice') || slug.includes('superx');
  const isStepThrough =
    slug.includes('treadwell') || slug.includes('adventure') || slug.includes('mavaro') || slug.includes('cargowagen');

  let archetype = 'road';
  if (category === 'mountain' || subcat === 'e-mountain') archetype = 'xbike';
  else if (subcat === 'gravel' || subcat === 'cyclocross' || slug.includes('allroad')) archetype = 'gravel';
  else if (subcat === 'e-touring' || subcat === 'e-cargo') archetype = 'touring';
  else if (category === 'active' || subcat === 'e-urban' || subcat === 'e-fitness') archetype = 'city';
  else if (category === 'road' || subcat === 'e-road') archetype = 'road';

  const isMtb = archetype === 'xbike';
  const isGravel = archetype === 'gravel';
  const isCity = archetype === 'city';
  const isTouring = archetype === 'touring';

  const material =
    slug.includes('alloy') || slug.includes('caad') || slug.includes('trail') || slug.includes('quick') || slug.includes('treadwell') || slug.includes('bad-boy') || slug.includes('adventure') || slug.includes('cargowagen')
      ? 'aluminum'
      : 'carbon';

  const palette = [
    ['#1f2326', '#d9ff3b'],
    ['#1e42b8', '#e9ecef'],
    ['#5f7a61', '#d6c29f'],
    ['#c85328', '#2d3735'],
    ['#1d4d3a', '#e4b34b'],
    ['#28558c', '#d8b679'],
    ['#6e1e2b', '#e7d291'],
    ['#e6dec8', '#c85328'],
  ];
  const hash = [...slug].reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const [primaryColor, secondaryColor] = slug === 'bad-boy' ? ['#1b1e21', '#383e45'] : palette[hash % palette.length];
  const decalColor = primaryColor === '#e6dec8' ? '#192221' : '#f4f6f4';

  const geometry = isMtb
    ? {
        wheelIsoMm: 622,
        defaultTireMm: 56,
        minTireMm: 48,
        maxTireMm: 62,
        bbDropMm: 54,
        chainstayMm: 438,
        seatTubeLengthMm: 445,
        seatTubeAngleDeg: 75.0,
        topTubeLengthMm: 605,
        topTubeSlopeMm: 105,
        headTubeAngleDeg: subcat === 'enduro' ? 65.5 : 67.5,
        headTubeLengthMm: 112,
        forkRakeMm: 44,
        forkAxleToCrownMm: 505,
        droppedSeatstays: true,
      }
    : isGravel
      ? {
          wheelIsoMm: 622,
          defaultTireMm: 44,
          minTireMm: 32,
          maxTireMm: 50,
          bbDropMm: 75,
          chainstayMm: 425,
          seatTubeLengthMm: 505,
          seatTubeAngleDeg: 73.1,
          topTubeLengthMm: 564,
          topTubeSlopeMm: 64,
          headTubeAngleDeg: 71.2,
          headTubeLengthMm: 148,
          forkRakeMm: 55,
          forkAxleToCrownMm: 400,
          droppedSeatstays: true,
          aeroProfile: isAero,
        }
      : isCity || isTouring
        ? {
            wheelIsoMm: slug === 'bad-boy' || slug === 'treadwell' || slug === 'cargowagen-neo' ? 584 : 622,
            defaultTireMm: isTouring ? 48 : 42,
            minTireMm: 32,
            maxTireMm: 55,
            bbDropMm: 66,
            chainstayMm: slug === 'cargowagen-neo' ? 495 : 446,
            seatTubeLengthMm: 485,
            seatTubeAngleDeg: 72.2,
            topTubeLengthMm: 572,
            topTubeSlopeMm: isStepThrough ? 148 : 74,
            headTubeAngleDeg: 70.8,
            headTubeLengthMm: 168,
            forkRakeMm: 48,
            forkAxleToCrownMm: 398,
            stepThrough: isStepThrough,
          }
        : {
            wheelIsoMm: 622,
            defaultTireMm: subcat === 'endurance' ? 32 : 28,
            minTireMm: 25,
            maxTireMm: 35,
            bbDropMm: 73,
            chainstayMm: 410,
            seatTubeLengthMm: 515,
            seatTubeAngleDeg: slug === 'superslice' ? 76.0 : 73.4,
            topTubeLengthMm: 548,
            topTubeSlopeMm: slug === 'superslice' ? 12 : 48,
            headTubeAngleDeg: 73.0,
            headTubeLengthMm: subcat === 'endurance' ? 160 : 138,
            forkRakeMm: 45,
            forkAxleToCrownMm: 372,
            droppedSeatstays: true,
            aeroProfile: isAero,
          };

  const eraLabel = `${isElectric ? 'E-Bike' : '2025'} · ${subcat.replace(/-/g, ' ')} · GLB`;

  return {
    id,
    brand: 'Cannondale',
    model,
    year: '2025',
    archetype,
    sourceUrl: `https://www.cannondale.com${urlPath}`,
    name: `Cannondale ${model}`,
    shortName: model,
    tagline: `Cannondale ${subcat.replace(/-/g, ' ')} ${material} platform (${urlPath}).`,
    era: eraLabel,
    geometry,
    appearance: {
      material,
      primaryColor,
      secondaryColor,
      finish: slug === 'bad-boy' || isGravel ? 'matte' : isAero ? 'metallic' : 'gloss',
      downTubeText: 'CANNONDALE',
      topTubeText: model.toUpperCase(),
      decalColor,
    },
    // App-ready BrandedFrameSpec fields
    appSpec: {
      id,
      archetype,
      brand: 'Cannondale',
      model,
      year: '2025',
      name: `Cannondale ${model}`,
      shortName: model,
      tagline: `Live-crawled Cannondale ${subcat.replace(/-/g, ' ')} ${isElectric ? 'e-bike' : material} frame.`,
      era: eraLabel,
      downTubeText: 'CANNONDALE',
      topTubeText: model.toUpperCase(),
      decalColor,
      defaultColor: primaryColor,
      defaultSecondary: secondaryColor,
      defaultFinish: slug === 'bad-boy' || isGravel ? 'matte' : isAero ? 'metallic' : 'gloss',
      defaultMaterial: material,
      wheelIsoMm: geometry.wheelIsoMm,
      wheelLabel: geometry.wheelIsoMm === 584 ? '650b (584)' : isMtb ? '29" (622)' : '700c (622)',
      defaultTireMm: geometry.defaultTireMm,
      minTireMm: geometry.minTireMm,
      maxTireMm: geometry.maxTireMm,
      bbDropMm: geometry.bbDropMm,
      chainstayMm: geometry.chainstayMm,
      seatTubeLengthMm: geometry.seatTubeLengthMm,
      seatTubeAngleDeg: geometry.seatTubeAngleDeg,
      topTubeLengthMm: geometry.topTubeLengthMm,
      topTubeSlopeMm: geometry.topTubeSlopeMm,
      headTubeAngleDeg: geometry.headTubeAngleDeg,
      headTubeLengthMm: geometry.headTubeLengthMm,
      forkRakeMm: geometry.forkRakeMm,
      forkAxleToCrownMm: geometry.forkAxleToCrownMm,
      stepThrough: Boolean(geometry.stepThrough),
      droppedSeatstays: Boolean(geometry.droppedSeatstays),
      aeroProfile: Boolean(geometry.aeroProfile),
      baseFramePrice: isElectric ? 1950 : material === 'carbon' ? 1350 : 720,
      baseFrameWeightG: isElectric ? 2850 : material === 'carbon' ? 1150 : 1780,
      recommendedFork: isMtb ? 'suspension' : material === 'carbon' ? 'carbon-blade' : 'rigid-steel',
      recommendedRim: isAero ? 'deep-carbon' : isCity ? 'box-vintage' : 'mid-alloy',
      recommendedBar: isMtb ? 'flat' : isGravel ? 'gravel-drop' : isCity || isTouring ? 'riser' : 'drop',
      recommendedStem: isStepThrough ? 'high-rise' : 'threadless',
      recommendedDrive: archetype === 'road' ? '2x' : '1x',
      recommendedBrakes: 'disc',
      recommendedTread: isMtb ? 'knobby' : isGravel ? 'gravel' : 'slick',
      recommendedSidewall: isGravel || isMtb ? 'tanwall' : 'black',
      recommendedSaddle: isCity ? 'comfort' : isGravel ? 'cutout' : 'race',
    },
  };
}

async function run() {
  console.log('Crawling https://www.cannondale.com/en-us/bikes ...');
  const res = await fetch('https://www.cannondale.com/en-us/bikes', {
    headers: { 'User-Agent': 'Mozilla/5.0' },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching Cannondale bikes index`);
  const html = await res.text();

  const matches = [...html.matchAll(/\/en-us\/bikes\/[a-z0-9-]+\/[a-z0-9-]+\/[a-z0-9-]+/g)].map(
    (m) => m[0],
  );
  const uniquePaths = [...new Set(matches)].sort();
  console.log(`Discovered ${uniquePaths.length} Cannondale bike families!`);

  const manifestPath = path.join(MODELS_DIR, 'manifest.json');
  const existingManifest = fs.existsSync(manifestPath)
    ? JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
    : {};

  const appCatalog = [];

  for (const urlPath of uniquePaths) {
    const spec = buildSpecFromUrlPath(urlPath);
    const specPath = path.join(SPECS_DIR, `${spec.id}.json`);
    fs.writeFileSync(specPath, JSON.stringify(spec, null, 2));

    execFileSync('node', ['pipeline/build_frame_glb.mjs', '--spec', specPath], {
      stdio: 'pipe',
    });

    const glbFile = path.join(MODELS_DIR, `${spec.id}.glb`);
    const sizeKb = Number((fs.statSync(glbFile).size / 1024).toFixed(1));
    existingManifest[spec.id] = {
      url: `/models/${spec.id}.glb`,
      brand: spec.brand,
      model: spec.model,
      sizeKb,
    };
    appCatalog.push(spec.appSpec);
    console.log(`  ✓ ${spec.brand} ${spec.model} -> public/models/${spec.id}.glb (${sizeKb} KB)`);
  }

  fs.writeFileSync(manifestPath, JSON.stringify(existingManifest, null, 2));
  fs.writeFileSync(CATALOG_OUT, JSON.stringify(appCatalog, null, 2));
  console.log(
    `\nDone! Crawled & compiled ALL ${appCatalog.length} Cannondale models -> ${CATALOG_OUT}`,
  );
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
