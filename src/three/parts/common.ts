import * as THREE from 'three';
import type { ComputedBikeGeometry, Point } from '../../geometry/bikeGeometry';
import type { BrandedFrameSpec, BikeConfig } from '../../types';

export const UP = new THREE.Vector3(0, 1, 0);

export interface FrameSockets {
  rearAxle: THREE.Vector3;
  frontAxle: THREE.Vector3;
  bb: THREE.Vector3;
  seatCluster: THREE.Vector3;
  seatTubeTop: THREE.Vector3;
  seatstayJoin: THREE.Vector3;
  headTop: THREE.Vector3;
  headBottom: THREE.Vector3;
  forkCrown: THREE.Vector3;
  steererTop: THREE.Vector3;
  stemClamp: THREE.Vector3;
  saddleCenter: THREE.Vector3;
  stepThroughMid: THREE.Vector3;
}

export interface PartMaterials {
  frameMat: THREE.MeshPhysicalMaterial;
  secondaryMat: THREE.MeshPhysicalMaterial;
  rimMat: THREE.MeshStandardMaterial;
  crankMat: THREE.MeshStandardMaterial;
  stemMat: THREE.MeshStandardMaterial;
  postMat: THREE.MeshStandardMaterial;
  chromeMat: THREE.MeshStandardMaterial;
  darkMetalMat: THREE.MeshStandardMaterial;
  carbonMat: THREE.MeshStandardMaterial;
  rubberMat: THREE.MeshStandardMaterial;
  sidewallMat: THREE.MeshStandardMaterial;
  tapeMat: THREE.MeshStandardMaterial;
  saddleMat: THREE.MeshStandardMaterial;
  goldMat: THREE.MeshStandardMaterial;
  hasPatternTex: boolean;
  primaryHex: string;
}

export interface PartBuildContext {
  config: BikeConfig;
  geo: ComputedBikeGeometry;
  spec: BrandedFrameSpec;
  sockets: FrameSockets;
  mats: PartMaterials;
  track: <T extends { dispose: () => void }>(obj: T) => T;
}

export function addTube(
  parent: THREE.Object3D,
  a: THREE.Vector3,
  b: THREE.Vector3,
  rTop: number,
  rBot: number,
  mat: THREE.Material,
  radialSegments = 16,
): THREE.Mesh {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const geom = new THREE.CylinderGeometry(rTop, rBot, Math.max(0.001, len), radialSegments);
  const mesh = new THREE.Mesh(geom, mat);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(UP, dir.normalize());
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

export function addCurveTube(
  parent: THREE.Object3D,
  points: THREE.Vector3[],
  radius: number,
  mat: THREE.Material,
  tubularSegments = 20,
  radialSegments = 12,
): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3(points);
  const geom = new THREE.TubeGeometry(curve, tubularSegments, radius, radialSegments, false);
  const mesh = new THREE.Mesh(geom, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

export function createPaintPatternTexture(
  primaryHex: string,
  secondaryHex: string,
  mode: 'marble' | 'splatter',
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = primaryHex;
    ctx.fillRect(0, 0, 512, 512);

    let seed = mode === 'marble' ? 42 : 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    if (mode === 'marble') {
      for (let i = 0; i < 65; i++) {
        ctx.beginPath();
        let x = rand() * 512;
        let y = rand() * 512;
        ctx.moveTo(x, y);
        for (let s = 0; s < 5; s++) {
          x += (rand() - 0.5) * 140;
          y += (rand() - 0.5) * 140;
          ctx.quadraticCurveTo(x + (rand() - 0.5) * 60, y + (rand() - 0.5) * 60, x, y);
        }
        ctx.strokeStyle = secondaryHex;
        ctx.globalAlpha = 0.28 + rand() * 0.55;
        ctx.lineWidth = 4 + rand() * 14;
        ctx.lineCap = 'round';
        ctx.stroke();
      }
    } else {
      for (let i = 0; i < 180; i++) {
        ctx.fillStyle = i % 5 === 0 ? '#ffffff' : secondaryHex;
        ctx.globalAlpha = 0.65 + rand() * 0.35;
        ctx.beginPath();
        ctx.ellipse(
          rand() * 512,
          rand() * 512,
          2 + rand() * 11,
          2 + rand() * 6,
          rand() * Math.PI,
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function getContrastDecalColor(hex: string, fallback: string): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return fallback;
  const n = parseInt(clean, 16);
  const lum = 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return lum > 155 ? '#16181b' : '#f4f6f4';
}

export function createBrandDecalTexture(text: string, color: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 512, 512);
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const upper = text.toUpperCase();
    const isBianchi = upper.includes('BIANCHI');
    const isCannondale = upper.includes('CANNONDALE');
    const fontSize = text.length <= 4 ? 112 : text.length <= 7 ? 96 : 68;
    const style = isBianchi || isCannondale ? '900' : 'italic 900';
    const family = isCannondale
      ? '"IBM Plex Sans", system-ui, sans-serif'
      : '"Barlow Condensed", "Arial Narrow", sans-serif';
    ctx.font = `${style} ${fontSize}px ${family}`;

    for (const cx of [0, 256, 512]) {
      ctx.save();
      ctx.translate(cx, 256);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText(text, 0, 0);
      ctx.restore();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function computeFrameSockets(geo: ComputedBikeGeometry): FrameSockets {
  const midX = (geo.rearAxle.x + geo.frontAxle.x) / 2;
  const toV3 = (p: Point, zMm = 0): THREE.Vector3 =>
    new THREE.Vector3((p.x - midX) / 1000, (geo.groundY - p.y) / 1000, zMm / 1000);

  return {
    rearAxle: toV3(geo.rearAxle),
    frontAxle: toV3(geo.frontAxle),
    bb: toV3(geo.bb),
    seatCluster: toV3(geo.seatCluster),
    seatTubeTop: toV3(geo.seatTubeTop),
    seatstayJoin: toV3(geo.seatstayJoin),
    headTop: toV3(geo.headTop),
    headBottom: toV3(geo.headBottom),
    forkCrown: toV3(geo.forkCrown),
    steererTop: toV3(geo.steererTop),
    stemClamp: toV3(geo.stemClamp),
    saddleCenter: toV3(geo.saddleCenter),
    stepThroughMid: toV3(geo.stepThroughMid),
  };
}
