#!/usr/bin/env node
/**
 * Photo -> Photoreal 3D .glb via Replicate (TRELLIS)
 *
 * Sends a clean manufacturer frame photo (local file or URL) to Replicate's
 * TRELLIS Image-to-3D model, downloads the generated `.glb`, and registers it
 * in `public/models/manifest.json` with `hasDecals: true`.
 *
 * Usage:
 *   REPLICATE_API_TOKEN=r8_... npm run pipeline:ai-3d -- --image path/or/url.jpg --id bianchi-super-pista
 */
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const getArg = (flag) => {
  const idx = args.indexOf(flag);
  return idx !== -1 && args[idx + 1] ? args[idx + 1] : null;
};

const imageInput = getArg('--image');
const frameId = getArg('--id');

if (!imageInput || !frameId) {
  console.error('Usage: node pipeline/photo_to_3d_ai.mjs --image <path-or-url> --id <frame-id>');
  process.exit(1);
}

// Load .env if present
const envPath = path.resolve(process.cwd(), '.env');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.+?)\s*$/);
    if (m && !process.env[m[1]]) {
      process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
}

const token = process.env.REPLICATE_API_TOKEN;
if (!token) {
  console.error('Missing REPLICATE_API_TOKEN. Add it to .env or pass it in your environment.');
  process.exit(1);
}

let imagePayload = imageInput;
if (!/^https?:\/\//i.test(imageInput)) {
  const ext = path.extname(imageInput).toLowerCase().replace('.', '') || 'png';
  const mime = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
  const b64 = fs.readFileSync(imageInput).toString('base64');
  imagePayload = `data:${mime};base64,${b64}`;
}

console.log(`Resolving latest Replicate TRELLIS version...`);
const modelRes = await fetch('https://api.replicate.com/v1/models/firtoz/trellis', {
  headers: { Authorization: `Bearer ${token}` },
});
if (!modelRes.ok) {
  throw new Error(`Replicate model lookup failed (${modelRes.status}): ${await modelRes.text()}`);
}
const modelInfo = await modelRes.json();
const versionId = modelInfo.latest_version?.id;
if (!versionId) {
  throw new Error('Could not resolve latest_version.id for firtoz/trellis');
}

console.log(`Submitting ${frameId} to Replicate TRELLIS (${versionId.slice(0, 12)})...`);
const createRes = await fetch('https://api.replicate.com/v1/predictions', {
  method: 'POST',
  headers: {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({
    version: versionId,
    input: {
      images: [imagePayload],
      texture_size: 1024,
      mesh_simplify: 0.92,
      generate_model: true,
    },
  }),
});

if (!createRes.ok) {
  throw new Error(`Replicate create failed (${createRes.status}): ${await createRes.text()}`);
}

let prediction = await createRes.json();
console.log(`Prediction ${prediction.id} queued (${prediction.status})...`);

while (prediction.status === 'starting' || prediction.status === 'processing') {
  await new Promise((r) => setTimeout(r, 2500));
  const pollRes = await fetch(prediction.urls.get, {
    headers: { Authorization: `Bearer ${token}` },
  });
  prediction = await pollRes.json();
  process.stdout.write('.');
}
console.log(`\nStatus: ${prediction.status}`);

if (prediction.status !== 'succeeded') {
  throw new Error(`Prediction failed: ${JSON.stringify(prediction.error || prediction)}`);
}

const glbUrl = prediction.output?.model_file || prediction.output;
if (!glbUrl || typeof glbUrl !== 'string') {
  throw new Error(`Unexpected Replicate output: ${JSON.stringify(prediction.output)}`);
}

const modelsDir = path.resolve(process.cwd(), 'public/models');
fs.mkdirSync(modelsDir, { recursive: true });
const outFile = path.join(modelsDir, `${frameId}.glb`);

const dlRes = await fetch(glbUrl);
if (!dlRes.ok) throw new Error(`Failed downloading GLB (${dlRes.status})`);
const buf = Buffer.from(await dlRes.arrayBuffer());
fs.writeFileSync(outFile, buf);

const manifestPath = path.join(modelsDir, 'manifest.json');
const manifest = fs.existsSync(manifestPath)
  ? JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  : {};
manifest[frameId] = {
  ...(manifest[frameId] || {}),
  url: `/models/${frameId}.glb`,
  hasDecals: true,
  source: 'replicate-trellis',
  sizeKb: Number((buf.length / 1024).toFixed(1)),
};
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));

console.log(`Saved AI-generated 3D model -> public/models/${frameId}.glb (${manifest[frameId].sizeKb} KB)`);
