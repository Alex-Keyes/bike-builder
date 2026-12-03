#!/usr/bin/env node
/**
 * Parametric Bike Frame -> Binary glTF 2.0 (.glb) Compiler
 *
 * Usage:
 *   node pipeline/build_frame_glb.mjs --all
 *   node pipeline/build_frame_glb.mjs --spec pipeline/specs/<slug>.json
 *
 * Outputs:
 *   public/models/<frame-id>.glb  (with embedded named 3D Socket nodes)
 *   public/models/manifest.json
 */
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';

// Lightweight FileReader polyfill for GLTFExporter binary mode in Node.js
if (typeof globalThis.FileReader === 'undefined') {
  globalThis.FileReader = class FileReader {
    readAsArrayBuffer(blob) {
      blob
        .arrayBuffer()
        .then((buf) => {
          this.result = buf;
          if (this.onloadend) this.onloadend({ target: this });
        })
        .catch((err) => {
          if (this.onerror) this.onerror(err);
        });
    }
    readAsDataURL(blob) {
      blob
        .arrayBuffer()
        .then((buf) => {
          const b64 = Buffer.from(buf).toString('base64');
          this.result = `data:${blob.type || 'application/octet-stream'};base64,${b64}`;
          if (this.onloadend) this.onloadend({ target: this });
        })
        .catch((err) => {
          if (this.onerror) this.onerror(err);
        });
    }
  };
}

const OUT_DIR = path.resolve(process.cwd(), 'public/models');
fs.mkdirSync(OUT_DIR, { recursive: true });

const DEG = Math.PI / 180;
const UP = new THREE.Vector3(0, 1, 0);

function addTube(parent, a, b, rTop, rBot, mat, radialSegments = 16) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const geom = new THREE.CylinderGeometry(rTop, rBot, Math.max(0.001, len), radialSegments);
  const mesh = new THREE.Mesh(geom, mat);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(UP, dir.normalize());
  parent.add(mesh);
  return mesh;
}

function addCurveTube(parent, points, radius, mat, tubularSegments = 18, radialSegments = 10) {
  const curve = new THREE.CatmullRomCurve3(points);
  const geom = new THREE.TubeGeometry(curve, tubularSegments, radius, radialSegments, false);
  const mesh = new THREE.Mesh(geom, mat);
  parent.add(mesh);
  return mesh;
}

function addSocket(parent, name, pos) {
  const node = new THREE.Object3D();
  node.name = name;
  node.position.copy(pos);
  parent.add(node);
  return node;
}

function buildFrameScene(spec) {
  const g = spec.geometry;
  const app = spec.appearance;
  const groundY = 980;
  const rimOuterR = (g.wheelIsoMm ?? 622) / 2;
  const tireW = g.defaultTireMm ?? 32;
  const wheelOuterR = rimOuterR + tireW;
  const axleY = groundY - wheelOuterR;

  const bbY = axleY + g.bbDropMm;
  const rearAxleX = 460;
  const csHoriz = Math.sqrt(Math.max(10000, g.chainstayMm ** 2 - g.bbDropMm ** 2));
  const bbX = rearAxleX + csHoriz;

  const stRad = g.seatTubeAngleDeg * DEG;
  const htRad = g.headTubeAngleDeg * DEG;
  const stLen = g.seatTubeLengthMm;

  const seatTubeTop2D = {
    x: bbX - stLen * Math.cos(stRad),
    y: bbY - stLen * Math.sin(stRad),
  };
  const seatCluster2D = {
    x: bbX - (stLen - 22) * Math.cos(stRad),
    y: bbY - (stLen - 22) * Math.sin(stRad),
  };
  const stayDrop = g.droppedSeatstays ? 72 : 24;
  const seatstayJoin2D = {
    x: bbX - (stLen - stayDrop) * Math.cos(stRad),
    y: bbY - (stLen - stayDrop) * Math.sin(stRad),
  };

  const headTop2D = {
    x: seatCluster2D.x + g.topTubeLengthMm,
    y: g.stepThrough ? seatCluster2D.y - 55 : seatCluster2D.y - (g.topTubeSlopeMm ?? 45),
  };
  const headBottom2D = {
    x: headTop2D.x + g.headTubeLengthMm * Math.cos(htRad),
    y: headTop2D.y + g.headTubeLengthMm * Math.sin(htRad),
  };
  const forkCrown2D = {
    x: headBottom2D.x + 22 * Math.cos(htRad),
    y: headBottom2D.y + 22 * Math.sin(htRad),
  };
  const rake = g.forkRakeMm ?? 45;
  const forkAlong = (axleY - forkCrown2D.y + rake * Math.cos(htRad)) / Math.sin(htRad);
  const frontAxle2D = {
    x: forkCrown2D.x + forkAlong * Math.cos(htRad) + rake * Math.sin(htRad),
    y: axleY,
  };
  const stepThroughMid2D = {
    x: bbX - 165 * Math.cos(stRad),
    y: bbY - 165 * Math.sin(stRad),
  };

  const midX = (rearAxleX + frontAxle2D.x) / 2;
  const toV3 = (p, zMm = 0) =>
    new THREE.Vector3((p.x - midX) / 1000, (groundY - p.y) / 1000, zMm / 1000);

  const rearAxle = toV3({ x: rearAxleX, y: axleY });
  const frontAxle = toV3(frontAxle2D);
  const bb = toV3({ x: bbX, y: bbY });
  const seatCluster = toV3(seatCluster2D);
  const seatTubeTop = toV3(seatTubeTop2D);
  const seatstayJoin = toV3(seatstayJoin2D);
  const headTop = toV3(headTop2D);
  const headBottom = toV3(headBottom2D);
  const forkCrown = toV3(forkCrown2D);
  const stepThroughMid = toV3(stepThroughMid2D);

  const scene = new THREE.Scene();
  scene.name = `Frame_${spec.id}`;

  const primaryMat = new THREE.MeshStandardMaterial({
    name: 'FramePaintPrimary',
    color: new THREE.Color(app.primaryColor || '#2b3033'),
    metalness: app.finish === 'raw' ? 0.85 : app.finish === 'metallic' ? 0.6 : 0.2,
    roughness: app.finish === 'matte' ? 0.7 : 0.28,
  });

  const secondaryMat = new THREE.MeshStandardMaterial({
    name: 'FramePaintSecondary',
    color: new THREE.Color(
      app.finish === 'fade' ? app.secondaryColor || app.primaryColor : app.primaryColor || '#2b3033',
    ),
    metalness: primaryMat.metalness,
    roughness: primaryMat.roughness,
  });

  const baseR = app.material === 'carbon' ? 0.018 : app.material === 'aluminum' ? 0.016 : 0.0125;
  const dtR = g.aeroProfile ? baseR * 1.45 : baseR * 1.18;
  const stayR = baseR * 0.56;

  // Main tubes
  addTube(scene, bb, seatTubeTop, baseR, baseR * 1.04, secondaryMat);
  addTube(scene, bb, headBottom, dtR, dtR * 1.06, primaryMat);
  addTube(scene, headTop, headBottom, dtR * 1.06, dtR * 1.1, primaryMat);

  const ttFront = new THREE.Vector3().lerpVectors(headTop, headBottom, 0.14);
  if (g.stepThrough) {
    const midCurve = new THREE.Vector3()
      .lerpVectors(ttFront, stepThroughMid, 0.55)
      .add(new THREE.Vector3(0, -0.045, 0));
    addCurveTube(scene, [ttFront, midCurve, stepThroughMid], baseR * 0.9, primaryMat);
  } else {
    addTube(scene, seatCluster, ttFront, baseR * 0.94, baseR * 0.94, primaryMat);
  }

  // Rear triangle
  const tripleTarget = new THREE.Vector3().lerpVectors(seatCluster, ttFront, 0.16);
  for (const side of [-1, 1]) {
    const dropout = new THREE.Vector3(rearAxle.x, rearAxle.y, side * 0.068);
    const bbSide = new THREE.Vector3(bb.x, bb.y, side * 0.032);
    const csMid = new THREE.Vector3().lerpVectors(bbSide, dropout, 0.35);
    csMid.z = side * 0.052;
    addCurveTube(scene, [bbSide, csMid, dropout], stayR * 1.05, secondaryMat, 12, 10);

    const ssTop = g.tripleTriangle
      ? new THREE.Vector3(tripleTarget.x, tripleTarget.y, side * (baseR * 0.8))
      : new THREE.Vector3(seatstayJoin.x, seatstayJoin.y, side * (baseR * 0.85));
    addTube(scene, dropout, ssTop, stayR * 0.85, stayR * 0.95, secondaryMat, 10);
  }

  // BB shell
  const bbShell = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.072, 18), secondaryMat);
  bbShell.position.copy(bb);
  bbShell.rotation.x = Math.PI / 2;
  scene.add(bbShell);

  // Standardized 3D Sockets for snapping wheels, crankset, cockpit, and saddle
  addSocket(scene, 'Socket_RearAxle', rearAxle);
  addSocket(scene, 'Socket_FrontAxle', frontAxle);
  addSocket(scene, 'Socket_BB', bb);
  addSocket(scene, 'Socket_HeadTop', headTop);
  addSocket(scene, 'Socket_SeatTubeTop', seatTubeTop);
  addSocket(scene, 'Socket_ForkCrown', forkCrown);

  return scene;
}

async function exportGlb(scene, outPath) {
  const exporter = new GLTFExporter();
  const arrayBuffer = await new Promise((resolve, reject) => {
    exporter.parse(
      scene,
      (result) => resolve(result),
      (err) => reject(err),
      { binary: true },
    );
  });
  fs.writeFileSync(outPath, Buffer.from(arrayBuffer));
}

const DEFAULT_SAMPLE_SPECS = [
  {
    id: 'specialized-rockhopper-93',
    brand: 'Specialized',
    model: 'Rockhopper Comp (1993)',
    geometry: {
      wheelIsoMm: 559,
      defaultTireMm: 52,
      bbDropMm: 44,
      chainstayMm: 428,
      seatTubeLengthMm: 485,
      seatTubeAngleDeg: 73,
      topTubeLengthMm: 575,
      topTubeSlopeMm: 48,
      headTubeAngleDeg: 71,
      headTubeLengthMm: 122,
      forkRakeMm: 45,
    },
    appearance: {
      material: 'steel',
      primaryColor: '#157f7f',
      secondaryColor: '#d94d90',
      finish: 'fade',
    },
  },
  {
    id: 'specialized-tarmac-sl8',
    brand: 'Specialized',
    model: 'S-Works Tarmac SL8',
    geometry: {
      wheelIsoMm: 622,
      defaultTireMm: 28,
      bbDropMm: 72,
      chainstayMm: 410,
      seatTubeLengthMm: 515,
      seatTubeAngleDeg: 73.5,
      topTubeLengthMm: 555,
      topTubeSlopeMm: 50,
      headTubeAngleDeg: 73.5,
      headTubeLengthMm: 136,
      forkRakeMm: 44,
      droppedSeatstays: true,
      aeroProfile: true,
    },
    appearance: {
      material: 'carbon',
      primaryColor: '#2b3033',
      secondaryColor: '#ff8a4c',
      finish: 'metallic',
    },
  },
  {
    id: 'gt-karakoram-94',
    brand: 'GT',
    model: 'Karakoram Triple Triangle (1994)',
    geometry: {
      wheelIsoMm: 559,
      defaultTireMm: 54,
      bbDropMm: 40,
      chainstayMm: 426,
      seatTubeLengthMm: 480,
      seatTubeAngleDeg: 73.5,
      topTubeLengthMm: 572,
      topTubeSlopeMm: 56,
      headTubeAngleDeg: 71,
      headTubeLengthMm: 118,
      forkRakeMm: 44,
      tripleTriangle: true,
    },
    appearance: {
      material: 'steel',
      primaryColor: '#28558c',
      secondaryColor: '#e4b34b',
      finish: 'gloss',
    },
  },
  {
    id: 'bianchi-super-pista',
    brand: 'Bianchi',
    model: 'Super Pista',
    geometry: {
      wheelIsoMm: 622,
      defaultTireMm: 25,
      bbDropMm: 55,
      chainstayMm: 396,
      seatTubeLengthMm: 555,
      seatTubeAngleDeg: 74.5,
      topTubeLengthMm: 545,
      topTubeSlopeMm: -8,
      headTubeAngleDeg: 74.2,
      headTubeLengthMm: 122,
      forkRakeMm: 32,
      aeroProfile: true,
    },
    appearance: {
      material: 'aluminum',
      primaryColor: '#76d1be',
      secondaryColor: '#192221',
      finish: 'gloss',
    },
  },
];

async function main() {
  const args = process.argv.slice(2);
  const specIdx = args.indexOf('--spec');
  const specsToBuild = [];

  if (specIdx !== -1 && args[specIdx + 1]) {
    specsToBuild.push(JSON.parse(fs.readFileSync(args[specIdx + 1], 'utf8')));
  } else {
    specsToBuild.push(...DEFAULT_SAMPLE_SPECS);
  }

  const manifest = {};
  for (const spec of specsToBuild) {
    const scene = buildFrameScene(spec);
    const outFile = path.join(OUT_DIR, `${spec.id}.glb`);
    await exportGlb(scene, outFile);
    const kb = (fs.statSync(outFile).size / 1024).toFixed(1);
    manifest[spec.id] = {
      url: `/models/${spec.id}.glb`,
      brand: spec.brand,
      model: spec.model,
      sizeKb: Number(kb),
    };
    console.log(`Compiled GLB -> public/models/${spec.id}.glb (${kb} KB)`);
  }

  const manifestPath = path.join(OUT_DIR, 'manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  console.log(`Updated manifest -> public/models/manifest.json (${Object.keys(manifest).length} models)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
