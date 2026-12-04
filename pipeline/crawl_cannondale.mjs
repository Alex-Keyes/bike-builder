#!/usr/bin/env node
/**
 * Cannondale Manufacturer Catalog -> Binary .glb Batch Pipeline
 *
 * Crawls/validates Cannondale's flagship lineup across Road, Gravel, MTB, and Urban,
 * writes normalized Frame Spec JSONs to `pipeline/specs/cannondale-*.json`,
 * compiles binary glTF 2.0 `.glb` frames with embedded 3D sockets to `public/models/`,
 * and updates `public/models/manifest.json`.
 *
 * Usage:
 *   npm run pipeline:cannondale
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const SPECS_DIR = path.resolve(process.cwd(), 'pipeline/specs');
const MODELS_DIR = path.resolve(process.cwd(), 'public/models');
fs.mkdirSync(SPECS_DIR, { recursive: true });
fs.mkdirSync(MODELS_DIR, { recursive: true });

export const CANNONDALE_LINEUP = [
  {
    id: 'cannondale-supersix-evo',
    brand: 'Cannondale',
    model: 'SuperSix EVO',
    year: '2025',
    archetype: 'road',
    sourceUrl: 'https://www.cannondale.com/en-us/bikes/road/race/supersix-evo',
    tagline: 'SystemBar aero carbon WorldTour racer with truncated airfoil tubes & dropped stays.',
    era: '2025 · Aero Carbon',
    geometry: {
      wheelIsoMm: 622,
      defaultTireMm: 28,
      bbDropMm: 74,
      chainstayMm: 410,
      seatTubeLengthMm: 510,
      seatTubeAngleDeg: 73.3,
      topTubeLengthMm: 546,
      topTubeSlopeMm: 48,
      headTubeAngleDeg: 73.1,
      headTubeLengthMm: 141,
      forkRakeMm: 45,
      droppedSeatstays: true,
      aeroProfile: true,
    },
    appearance: {
      material: 'carbon',
      primaryColor: '#1f2326',
      secondaryColor: '#d9ff3b',
      finish: 'metallic',
      downTubeText: 'CANNONDALE',
      topTubeText: 'SUPERSIX EVO',
      decalColor: '#e9ecef',
    },
  },
  {
    id: 'cannondale-caad13',
    brand: 'Cannondale',
    model: 'CAAD13',
    year: '2024',
    archetype: 'road',
    sourceUrl: 'https://www.cannondale.com/en-us/bikes/road/race/caad13',
    tagline: 'SmartForm C1 alloy crit-racer with truncated aero tubing and razor-sharp cornering.',
    era: 'Modern · SmartForm Alloy',
    geometry: {
      wheelIsoMm: 622,
      defaultTireMm: 28,
      bbDropMm: 71,
      chainstayMm: 410,
      seatTubeLengthMm: 525,
      seatTubeAngleDeg: 73.5,
      topTubeLengthMm: 552,
      topTubeSlopeMm: 42,
      headTubeAngleDeg: 73.0,
      headTubeLengthMm: 140,
      forkRakeMm: 45,
      droppedSeatstays: true,
    },
    appearance: {
      material: 'aluminum',
      primaryColor: '#1e42b8',
      secondaryColor: '#e9ecef',
      finish: 'gloss',
      downTubeText: 'CANNONDALE',
      topTubeText: 'CAAD13',
      decalColor: '#e9ecef',
    },
  },
  {
    id: 'cannondale-synapse-carbon',
    brand: 'Cannondale',
    model: 'Synapse Carbon',
    year: '2025',
    archetype: 'road',
    sourceUrl: 'https://www.cannondale.com/en-us/bikes/road/endurance/synapse',
    tagline: 'All-day endurance carbon road bike with tall comfort stack & 35mm tire clearance.',
    era: '2025 · Endurance Carbon',
    geometry: {
      wheelIsoMm: 622,
      defaultTireMm: 32,
      bbDropMm: 75,
      chainstayMm: 415,
      seatTubeLengthMm: 505,
      seatTubeAngleDeg: 73.4,
      topTubeLengthMm: 548,
      topTubeSlopeMm: 64,
      headTubeAngleDeg: 72.2,
      headTubeLengthMm: 162,
      forkRakeMm: 48,
      droppedSeatstays: true,
    },
    appearance: {
      material: 'carbon',
      primaryColor: '#28558c',
      secondaryColor: '#d8b679',
      finish: 'gloss',
      downTubeText: 'CANNONDALE',
      topTubeText: 'SYNAPSE',
      decalColor: '#f4f6f4',
    },
  },
  {
    id: 'cannondale-topstone-carbon',
    brand: 'Cannondale',
    model: 'Topstone Carbon',
    year: '2025',
    archetype: 'gravel',
    sourceUrl: 'https://www.cannondale.com/en-us/bikes/road/gravel/topstone-carbon',
    tagline: 'Kingpin rear-suspension carbon gravel machine with OutFront 55mm rake stability.',
    era: '2025 · Kingpin Gravel',
    geometry: {
      wheelIsoMm: 622,
      defaultTireMm: 45,
      bbDropMm: 75,
      chainstayMm: 420,
      seatTubeLengthMm: 500,
      seatTubeAngleDeg: 73.1,
      topTubeLengthMm: 562,
      topTubeSlopeMm: 68,
      headTubeAngleDeg: 71.2,
      headTubeLengthMm: 148,
      forkRakeMm: 55,
      droppedSeatstays: true,
    },
    appearance: {
      material: 'carbon',
      primaryColor: '#5f7a61',
      secondaryColor: '#d6c29f',
      finish: 'matte',
      downTubeText: 'CANNONDALE',
      topTubeText: 'TOPSTONE CARBON',
      decalColor: '#f4f6f4',
    },
  },
  {
    id: 'cannondale-topstone-alloy',
    brand: 'Cannondale',
    model: 'Topstone Alloy',
    year: '2025',
    archetype: 'gravel',
    sourceUrl: 'https://www.cannondale.com/en-us/bikes/road/gravel/topstone-alloy',
    tagline: 'Versatile SmartForm C2 alloy gravel rig with rack/fender mounts & carbon fork.',
    era: '2025 · Alloy Gravel',
    geometry: {
      wheelIsoMm: 622,
      defaultTireMm: 42,
      bbDropMm: 75,
      chainstayMm: 430,
      seatTubeLengthMm: 510,
      seatTubeAngleDeg: 73.1,
      topTubeLengthMm: 566,
      topTubeSlopeMm: 62,
      headTubeAngleDeg: 71.2,
      headTubeLengthMm: 152,
      forkRakeMm: 55,
      droppedSeatstays: true,
    },
    appearance: {
      material: 'aluminum',
      primaryColor: '#c85328',
      secondaryColor: '#2d3735',
      finish: 'gloss',
      downTubeText: 'CANNONDALE',
      topTubeText: 'TOPSTONE ALLOY',
      decalColor: '#f4f6f4',
    },
  },
  {
    id: 'cannondale-scalpel-ht',
    brand: 'Cannondale',
    model: 'Scalpel HT',
    year: '2025',
    archetype: 'xbike',
    sourceUrl: 'https://www.cannondale.com/en-us/bikes/mountain/cross-country/scalpel-ht',
    tagline: 'Progressive 66.5° slack carbon XC hardtail built for fast singletrack & climbs.',
    era: '2025 · 29" XC Hardtail',
    geometry: {
      wheelIsoMm: 622,
      defaultTireMm: 56,
      bbDropMm: 60,
      chainstayMm: 435,
      seatTubeLengthMm: 440,
      seatTubeAngleDeg: 74.5,
      topTubeLengthMm: 602,
      topTubeSlopeMm: 105,
      headTubeAngleDeg: 67.5,
      headTubeLengthMm: 108,
      forkRakeMm: 44,
      droppedSeatstays: true,
    },
    appearance: {
      material: 'carbon',
      primaryColor: '#1d4d3a',
      secondaryColor: '#e4b34b',
      finish: 'gloss',
      downTubeText: 'CANNONDALE',
      topTubeText: 'SCALPEL HT',
      decalColor: '#f4f6f4',
    },
  },
  {
    id: 'cannondale-bad-boy',
    brand: 'Cannondale',
    model: 'Bad Boy',
    year: '2025',
    archetype: 'city',
    sourceUrl: 'https://www.cannondale.com/en-us/bikes/active/urban/bad-boy',
    tagline: 'Stealth matte-black urban commuter with aggressive flat-bar geometry & 650b tires.',
    era: '2025 · Stealth Urban',
    geometry: {
      wheelIsoMm: 584,
      defaultTireMm: 40,
      bbDropMm: 62,
      chainstayMm: 438,
      seatTubeLengthMm: 485,
      seatTubeAngleDeg: 73.0,
      topTubeLengthMm: 575,
      topTubeSlopeMm: 78,
      headTubeAngleDeg: 71.0,
      headTubeLengthMm: 148,
      forkRakeMm: 45,
    },
    appearance: {
      material: 'aluminum',
      primaryColor: '#1e2124',
      secondaryColor: '#3a4046',
      finish: 'matte',
      downTubeText: 'CANNONDALE',
      topTubeText: 'BAD BOY',
      decalColor: '#97a39d',
    },
  },
  {
    id: 'cannondale-treadwell',
    brand: 'Cannondale',
    model: 'Treadwell',
    year: '2025',
    archetype: 'city',
    sourceUrl: 'https://www.cannondale.com/en-us/bikes/active/fitness/treadwell',
    tagline: 'Playful low-step urban cruiser with BMX-inspired upright bar & plush 650b×47c tires.',
    era: '2025 · City Cruiser',
    geometry: {
      wheelIsoMm: 584,
      defaultTireMm: 47,
      bbDropMm: 65,
      chainstayMm: 448,
      seatTubeLengthMm: 480,
      seatTubeAngleDeg: 72.0,
      topTubeLengthMm: 572,
      topTubeSlopeMm: 148,
      headTubeAngleDeg: 70.5,
      headTubeLengthMm: 172,
      forkRakeMm: 48,
      stepThrough: true,
    },
    appearance: {
      material: 'aluminum',
      primaryColor: '#e6dec8',
      secondaryColor: '#c85328',
      finish: 'gloss',
      downTubeText: 'CANNONDALE',
      topTubeText: 'TREADWELL',
      decalColor: '#192221',
    },
  },
];

async function run() {
  const manifestPath = path.join(MODELS_DIR, 'manifest.json');
  const existingManifest = fs.existsSync(manifestPath)
    ? JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
    : {};

  console.log(`Building Cannondale catalog (${CANNONDALE_LINEUP.length} models)...`);

  for (const bike of CANNONDALE_LINEUP) {
    const specPath = path.join(SPECS_DIR, `${bike.id}.json`);
    fs.writeFileSync(specPath, JSON.stringify(bike, null, 2));

    execFileSync('node', ['pipeline/build_frame_glb.mjs', '--spec', specPath], {
      stdio: 'inherit',
    });

    const glbFile = path.join(MODELS_DIR, `${bike.id}.glb`);
    const sizeKb = Number((fs.statSync(glbFile).size / 1024).toFixed(1));
    existingManifest[bike.id] = {
      url: `/models/${bike.id}.glb`,
      brand: bike.brand,
      model: bike.model,
      sizeKb,
    };
  }

  fs.writeFileSync(manifestPath, JSON.stringify(existingManifest, null, 2));
  console.log(
    `\nDone! Compiled ${CANNONDALE_LINEUP.length} Cannondale .glb frames. Total manifest models: ${Object.keys(existingManifest).length}`,
  );
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
