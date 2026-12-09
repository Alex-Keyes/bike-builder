#!/usr/bin/env node
/**
 * Photo -> fitted parametric 3D frame, for every size in the geometry chart.
 *
 * Usage:
 *   node pipeline/fit_frame.mjs --spec pipeline/specs/<id>.json
 *   node pipeline/fit_frame.mjs --all            (every spec that lists cutouts)
 *
 * The spec needs `sizes` (geometry-chart rows), `standards` (named interface
 * standards) and `cutouts` (ids from src/data/frameCutouts.json). This script
 * solves each chart row with the shared solver, then hands the photo work to
 * pipeline/fit/fit_frame.py.
 *
 * Writes:
 *   public/models/fitted/<id>/<size>.glb + <colourway>.jpg
 *   src/data/fittedFrames.json   (sockets + urls the app reads)
 *   pipeline/fits/<id>.framegraph.json + overlay images (fit record)
 *   public/models/manifest.json  (entry marked source: 'photo-fit')
 *
 * Exit code is 1 if any frame fails the acceptance gate.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { normaliseChartRow, solveFrame } from '../src/geometry/frameSolver.js';

const ROOT = process.cwd();
const SPECS_DIR = path.join(ROOT, 'pipeline/specs');
const FITS_DIR = path.join(ROOT, 'pipeline/fits');
const FITTED_JSON = path.join(ROOT, 'src/data/fittedFrames.json');
const MANIFEST = path.join(ROOT, 'public/models/manifest.json');
const VENV_PY = path.join(ROOT, 'pipeline/.venv/bin/python');
const PYTHON = fs.existsSync(VENV_PY) ? VENV_PY : 'python3';

const args = process.argv.slice(2);
const getArg = (flag) => {
  const i = args.indexOf(flag);
  return i !== -1 && args[i + 1] ? args[i + 1] : null;
};

const readJson = (p, fallback) => (fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : fallback);

export function solveSizes(spec) {
  const sizes = {};
  for (const [name, row] of Object.entries(spec.sizes ?? {})) {
    const chart = Object.fromEntries(
      Object.entries(normaliseChartRow(row)).filter(([, v]) => v !== undefined && !Number.isNaN(v)),
    );
    const input = { ...(spec.geometryDefaults ?? {}), ...chart, droppedSeatstays: spec.droppedSeatstays };
    const solved = solveFrame(input);
    sizes[name] = { ...solved, input };
  }
  return sizes;
}

function fitOne(specPath) {
  const spec = readJson(specPath);
  if (!spec.cutouts?.length || !spec.sizes) {
    console.log(`Skipped ${path.basename(specPath)}: needs both "cutouts" and "sizes"`);
    return null;
  }
  const cutoutMeta = readJson(path.join(ROOT, 'src/data/frameCutouts.json'), {});
  const cutouts = spec.cutouts.map((c) => {
    const meta = cutoutMeta[c.id];
    if (!meta) throw new Error(`Cutout "${c.id}" is not in src/data/frameCutouts.json`);
    return { ...c, path: path.join(ROOT, 'public', meta.url), anchors: meta.anchors };
  });

  const urlBase = `/models/fitted/${spec.id}`;
  const outDir = path.join(ROOT, 'public', urlBase);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fit-'));
  const jobPath = path.join(tmp, 'job.json');
  const resultPath = path.join(tmp, 'result.json');
  fs.writeFileSync(
    jobPath,
    JSON.stringify({ spec, sizes: solveSizes(spec), cutouts, outDir, urlBase, fitsDir: FITS_DIR, resultPath }),
  );
  execFileSync(PYTHON, [path.join(ROOT, 'pipeline/fit/fit_frame.py'), '--job', jobPath], { stdio: 'inherit' });
  const result = readJson(resultPath);
  fs.rmSync(tmp, { recursive: true, force: true });

  const fitted = readJson(FITTED_JSON, {});
  fitted[spec.id] = { ...result, brand: spec.brand, model: spec.model, chartSource: spec.chartSource };
  fs.writeFileSync(FITTED_JSON, `${JSON.stringify(fitted, null, 2)}\n`);

  const manifest = readJson(MANIFEST, {});
  const def = result.sizes[result.photoSize];
  manifest[spec.id] = {
    url: def.url,
    brand: spec.brand,
    model: spec.model,
    source: 'photo-fit',
    sizes: Object.keys(result.sizes),
    colourways: Object.keys(result.colourways),
    gatePass: result.gate.pass,
    sizeKb: Number((fs.statSync(path.join(ROOT, 'public', def.url)).size / 1024).toFixed(1)),
  };
  fs.writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2));
  return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const specArg = getArg('--spec');
  const specs = specArg
    ? [specArg]
    : args.includes('--all')
      ? fs
          .readdirSync(SPECS_DIR)
          .filter((f) => f.endsWith('.json'))
          .map((f) => path.join(SPECS_DIR, f))
          .filter((p) => readJson(p).cutouts?.length)
      : [];
  if (!specs.length) {
    console.error('Usage: node pipeline/fit_frame.mjs --spec <spec.json> | --all');
    process.exit(1);
  }
  let failed = 0;
  for (const s of specs) {
    const r = fitOne(s);
    if (r && !r.gate.pass) failed += 1;
  }
  if (failed) {
    console.error(`${failed} frame(s) failed the acceptance gate; see pipeline/fits/*-overlay.jpg`);
    process.exit(1);
  }
}
