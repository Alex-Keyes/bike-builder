#!/usr/bin/env node
/**
 * 1-Command Photo -> Silhouette -> Binary .glb Frame Pipeline
 *
 * Usage:
 *   npm run pipeline:from-photo -- --image <path-or-url> --brand "Specialized" --model "Tarmac SL8"
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const getArg = (flag) => {
  const idx = args.indexOf(flag);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : null;
};

const imageInput = getArg('--image');
const brand = getArg('--brand') || 'Custom';
const model = getArg('--model') || 'Imported Frame';
const customId = getArg('--id');

if (!imageInput) {
  console.error('Usage: node pipeline/from_photo.mjs --image <path-or-url> --brand "Brand" --model "Model"');
  process.exit(1);
}

const slug =
  customId ||
  `${brand}-${model}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);

const SPECS_DIR = path.resolve(process.cwd(), 'pipeline/specs');
fs.mkdirSync(SPECS_DIR, { recursive: true });

let localImagePath = imageInput;
if (/^https?:\/\//i.test(imageInput)) {
  const res = await fetch(imageInput);
  if (!res.ok) throw new Error(`HTTP ${res.status} downloading ${imageInput}`);
  const buf = Buffer.from(await res.arrayBuffer());
  localImagePath = path.join(SPECS_DIR, `${slug}-source.png`);
  fs.writeFileSync(localImagePath, buf);
  console.log(`Downloaded source photo -> ${localImagePath}`);
}

const specPath = path.join(SPECS_DIR, `${slug}.json`);
const baseSpec = {
  id: slug,
  brand,
  model,
  sourceImage: localImagePath,
  geometry: {
    wheelIsoMm: 622,
    defaultTireMm: 32,
    bbDropMm: 70,
    chainstayMm: 420,
    seatTubeLengthMm: 520,
    seatTubeAngleDeg: 73.5,
    topTubeLengthMm: 555,
    topTubeSlopeMm: 45,
    headTubeAngleDeg: 72.5,
    headTubeLengthMm: 140,
    forkRakeMm: 45,
  },
  appearance: {
    material: 'carbon',
    primaryColor: '#2b3033',
    secondaryColor: '#2b3033',
    finish: 'gloss',
    downTubeText: brand.toUpperCase(),
    decalColor: '#f4f6f4',
  },
};
fs.writeFileSync(specPath, JSON.stringify(baseSpec, null, 2));

console.log('1) Extracting silhouette, wheelbase, tube profile & paint from photo...');
const pyOut = execFileSync(
  'python3',
  ['pipeline/extract_silhouette.py', '--image', localImagePath, '--spec', specPath],
  { encoding: 'utf8' },
);
console.log(pyOut.trim());

console.log('2) Compiling binary .glb with 3D sockets...');
const glbOut = execFileSync('node', ['pipeline/build_frame_glb.mjs', '--spec', specPath], {
  encoding: 'utf8',
});
console.log(glbOut.trim());
