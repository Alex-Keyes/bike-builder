import * as THREE from 'three';
import { SIDEWALLS } from '../data/catalog';
import { getFrameSpec } from '../data/frames';
import { computeBikeGeometry, type Point } from '../geometry/bikeGeometry';
import type { BikeConfig } from '../types';

export interface BuiltBike3D {
  root: THREE.Group;
  frameGroup: THREE.Group;
  rearWheel: THREE.Group;
  frontWheel: THREE.Group;
  crankGroup: THREE.Group;
  bbPos: THREE.Vector3;
  centerPos: THREE.Vector3;
  dispose: () => void;
}

const UP = new THREE.Vector3(0, 1, 0);

function addTube(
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

function addCurveTube(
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

function createPaintPatternTexture(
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

    if (mode === 'marble') {
      // Organic S-Works Tarmac SL8 marble / blaze swirl
      let seed = 42;
      const rand = () => {
        seed = (seed * 16807) % 2147483647;
        return (seed - 1) / 2147483646;
      };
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
      ctx.globalAlpha = 1;
    } else {
      // 90s MTB splatter paint
      let seed = 1337;
      const rand = () => {
        seed = (seed * 16807) % 2147483647;
        return (seed - 1) / 2147483646;
      };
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
      ctx.globalAlpha = 1;
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function getContrastDecalColor(hex: string, fallback: string): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return fallback;
  const n = parseInt(clean, 16);
  const lum = 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
  return lum > 155 ? '#16181b' : '#f4f6f4';
}

function createBrandDecalTexture(text: string, color: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 512, 512);
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const fontSize = text.length <= 4 ? 112 : text.length <= 7 ? 96 : 68;
    ctx.font = `italic 900 ${fontSize}px "Barlow Condensed", "Arial Narrow", sans-serif`;

    // Paint boldly on both sides of the tube: u=0.5 (cx=256, +Z drive side) and u=0/1 (cx=0,512, -Z non-drive side)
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

export function buildBike3D(config: BikeConfig): BuiltBike3D {
  const geo = computeBikeGeometry(config);
  const spec = getFrameSpec(config.frameModelId, config.archetype);

  const root = new THREE.Group();
  const frameGroup = new THREE.Group();
  root.add(frameGroup);
  const disposables: Array<{ dispose: () => void }> = [];

  const track = <T extends { dispose: () => void }>(obj: T): T => {
    disposables.push(obj);
    return obj;
  };

  const midX = (geo.rearAxle.x + geo.frontAxle.x) / 2;
  const toV3 = (p: Point, zMm = 0): THREE.Vector3 =>
    new THREE.Vector3((p.x - midX) / 1000, (geo.groundY - p.y) / 1000, zMm / 1000);

  // Key 3D points
  const rearAxle = toV3(geo.rearAxle, 0);
  const frontAxle = toV3(geo.frontAxle, 0);
  const bb = toV3(geo.bb, 0);
  const seatCluster = toV3(geo.seatCluster, 0);
  const seatTubeTop = toV3(geo.seatTubeTop, 0);
  const seatstayJoin = toV3(geo.seatstayJoin, 0);
  const headTop = toV3(geo.headTop, 0);
  const headBottom = toV3(geo.headBottom, 0);
  const forkCrown = toV3(geo.forkCrown, 0);
  const steererTop = toV3(geo.steererTop, 0);
  const stemClamp = toV3(geo.stemClamp, 0);
  const saddleCenter = toV3(geo.saddleCenter, 0);
  const stepThroughMid = toV3(geo.stepThroughMid, 0);

  // Materials
  const isRaw = config.paintFinish === 'raw';
  const isMatte = config.paintFinish === 'matte';
  const isMetallic = config.paintFinish === 'metallic';
  const primaryHex = isRaw
    ? config.frameMaterial === 'titanium'
      ? '#9ea5ab'
      : '#858d94'
    : config.frameColor;

  const patternTex =
    config.paintFinish === 'marble' || config.paintFinish === 'splatter'
      ? track(createPaintPatternTexture(primaryHex, config.secondaryColor, config.paintFinish))
      : null;

  const frameMat = track(
    new THREE.MeshPhysicalMaterial({
      color: patternTex ? new THREE.Color('#ffffff') : new THREE.Color(primaryHex),
      map: patternTex ?? undefined,
      metalness: isRaw ? 0.85 : isMetallic ? 0.62 : 0.16,
      roughness: isRaw ? 0.34 : isMatte ? 0.68 : isMetallic ? 0.24 : 0.26,
      clearcoat: isMatte || isRaw ? 0 : 0.82,
      clearcoatRoughness: 0.14,
    }),
  );

  const secondaryMat = track(
    new THREE.MeshPhysicalMaterial({
      color: patternTex
        ? new THREE.Color('#ffffff')
        : new THREE.Color(config.paintFinish === 'fade' ? config.secondaryColor : primaryHex),
      map: patternTex ?? undefined,
      metalness: frameMat.metalness,
      roughness: frameMat.roughness,
      clearcoat: frameMat.clearcoat,
      clearcoatRoughness: 0.14,
    }),
  );

  const metalColors = {
    silver: { color: '#d4dce2', metalness: 0.88, roughness: 0.22 },
    black: { color: '#22262a', metalness: 0.55, roughness: 0.42 },
    bronze: { color: '#a07c56', metalness: 0.78, roughness: 0.3 },
  };

  const rimMat = track(new THREE.MeshStandardMaterial(metalColors[config.rimFinish]));
  const crankMat = track(new THREE.MeshStandardMaterial(metalColors[config.crankFinish]));
  const stemMat = track(
    new THREE.MeshStandardMaterial(
      config.stemStyle === 'quill'
        ? metalColors.silver
        : config.rimFinish === 'silver'
          ? metalColors.silver
          : metalColors.black,
    ),
  );
  const postMat = track(
    new THREE.MeshStandardMaterial(
      config.seatpostStyle === 'silver' ? metalColors.silver : metalColors.black,
    ),
  );
  const chromeMat = track(
    new THREE.MeshStandardMaterial({ color: '#dde3e8', metalness: 0.92, roughness: 0.16 }),
  );
  const darkMetalMat = track(
    new THREE.MeshStandardMaterial({ color: '#25292e', metalness: 0.65, roughness: 0.42 }),
  );
  const carbonMat = track(
    new THREE.MeshStandardMaterial({ color: '#23272b', metalness: 0.2, roughness: 0.36 }),
  );
  const rubberMat = track(
    new THREE.MeshStandardMaterial({ color: '#1d2022', metalness: 0.04, roughness: 0.86 }),
  );
  const sidewallHex = SIDEWALLS.find((s) => s.id === config.sidewall)?.hex ?? '#c89e69';
  const sidewallMat = track(
    new THREE.MeshStandardMaterial({ color: sidewallHex, metalness: 0.02, roughness: 0.84 }),
  );
  const tapeMat = track(
    new THREE.MeshStandardMaterial({ color: config.barTapeColor, metalness: 0.05, roughness: 0.82 }),
  );
  const saddleMat = track(
    new THREE.MeshStandardMaterial({ color: config.saddleColor, metalness: 0.06, roughness: 0.58 }),
  );
  const goldMat = track(
    new THREE.MeshStandardMaterial({ color: '#d4b160', metalness: 0.85, roughness: 0.24 }),
  );

  // --- 1. MAIN FRAME ---
  const mainR = (geo.tubeThickness.main / 2) / 1000;
  const dtR = (geo.tubeThickness.downTube / 2) / 1000;
  const stayR = (geo.tubeThickness.stays / 2) / 1000;

  // Seat tube & Down tube & Head tube (sculpted hydroformed aero when aeroProfile is true)
  const stMesh = addTube(
    frameGroup,
    bb,
    seatTubeTop,
    geo.aeroProfile ? mainR * 1.15 : mainR,
    geo.aeroProfile ? mainR * 1.25 : mainR * 1.04,
    secondaryMat,
  );
  const dtMesh = addTube(
    frameGroup,
    bb,
    headBottom,
    geo.aeroProfile ? dtR * 1.32 : dtR,
    geo.aeroProfile ? dtR * 1.18 : dtR * 1.06,
    frameMat,
  );
  addTube(frameGroup, headTop, headBottom, dtR * 1.12, dtR * 1.16, frameMat);
  if (geo.aeroProfile) {
    dtMesh.scale.set(1.24, 1, 0.56);
    stMesh.scale.set(1.26, 1, 0.58);
  }

  // Track horizontal dropouts
  if (config.archetype === 'track') {
    for (const side of [-1, 1]) {
      const dropPlate = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.056, 0.026, 0.008)),
        secondaryMat,
      );
      dropPlate.position.set(rearAxle.x - 0.012, rearAxle.y, side * 0.068);
      frameGroup.add(dropPlate);
    }
  }

  // Brand decal sleeve wrapped around down tube!
  const decalColor = getContrastDecalColor(primaryHex, spec.decalColor);
  const decalTex = track(createBrandDecalTexture(spec.downTubeText, decalColor));
  const decalMat = track(
    new THREE.MeshBasicMaterial({
      map: decalTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
  );
  const dtDir = new THREE.Vector3().subVectors(headBottom, bb);
  const decalSleeve = new THREE.Mesh(
    track(new THREE.CylinderGeometry(dtR * 1.34, dtR * 1.36, dtDir.length() * 0.84, 24, 1, true)),
    decalMat,
  );
  decalSleeve.position.copy(dtMesh.position);
  decalSleeve.quaternion.copy(dtMesh.quaternion);
  decalSleeve.renderOrder = 2;
  if (geo.aeroProfile) {
    decalSleeve.scale.set(1.24, 1, 0.58);
  }
  frameGroup.add(decalSleeve);

  // Seat tube vertical brand decal on aero/track frames
  if (geo.aeroProfile) {
    const stDir = new THREE.Vector3().subVectors(seatTubeTop, bb);
    const stSleeve = new THREE.Mesh(
      track(new THREE.CylinderGeometry(mainR * 1.3, mainR * 1.3, stDir.length() * 0.58, 20, 1, true)),
      decalMat,
    );
    stSleeve.position.copy(bb).lerp(seatTubeTop, 0.54);
    stSleeve.quaternion.copy(stMesh.quaternion);
    stSleeve.scale.set(1.26, 1, 0.6);
    stSleeve.renderOrder = 2;
    frameGroup.add(stSleeve);
  }

  // Top tube model decal (e.g., "SUPER PISTA", "TARMAC SL8")
  const ttFrontPos = new THREE.Vector3().lerpVectors(headTop, headBottom, 0.14);
  if (!geo.stepThrough && spec.topTubeText) {
    const ttDecalTex = track(createBrandDecalTexture(spec.topTubeText, decalColor));
    const ttDecalMat = track(
      new THREE.MeshBasicMaterial({
        map: ttDecalTex,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
    );
    const ttDir = new THREE.Vector3().subVectors(ttFrontPos, seatCluster);
    const ttSleeve = new THREE.Mesh(
      track(new THREE.CylinderGeometry(mainR * 1.12, mainR * 1.12, ttDir.length() * 0.42, 20, 1, true)),
      ttDecalMat,
    );
    ttSleeve.position.copy(seatCluster).lerp(ttFrontPos, 0.72);
    ttSleeve.quaternion.setFromUnitVectors(UP, ttDir.clone().normalize());
    ttSleeve.renderOrder = 2;
    frameGroup.add(ttSleeve);
  }

  // Top tube (standard or curved step-through)
  const ttFront = new THREE.Vector3().lerpVectors(headTop, headBottom, 0.14);
  if (geo.stepThrough) {
    const midCurve = new THREE.Vector3()
      .lerpVectors(ttFront, stepThroughMid, 0.55)
      .add(new THREE.Vector3(0, -0.045, 0));
    addCurveTube(frameGroup, [ttFront, midCurve, stepThroughMid], mainR * 0.9, frameMat);
  } else {
    addTube(frameGroup, seatCluster, ttFront, mainR * 0.94, mainR * 0.94, frameMat);
  }

  // Rear Triangle (left & right chainstays + seatstays spaced to 135mm rear hub!)
  const rearHalfW = 0.068;
  const bbHalfW = 0.032;
  const ttEnd = ttFront;
  const tripleTarget = new THREE.Vector3().lerpVectors(seatCluster, ttEnd, 0.16);

  for (const side of [-1, 1]) {
    const dropout = new THREE.Vector3(rearAxle.x, rearAxle.y, side * rearHalfW);
    const bbSide = new THREE.Vector3(bb.x, bb.y, side * bbHalfW);
    const csMid = new THREE.Vector3().lerpVectors(bbSide, dropout, 0.35);
    csMid.z = side * (bbHalfW + 0.02);
    addCurveTube(frameGroup, [bbSide, csMid, dropout], stayR * 1.05, secondaryMat, 12, 10);

    const ssTop = geo.tripleTriangle
      ? new THREE.Vector3(tripleTarget.x, tripleTarget.y, side * (mainR * 0.8))
      : new THREE.Vector3(seatstayJoin.x, seatstayJoin.y, side * (mainR * 0.85));
    addTube(frameGroup, dropout, ssTop, stayR * 0.85, stayR * 0.95, secondaryMat, 10);
  }

  // Bottom bracket shell
  const bbShell = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.022, 0.022, 0.072, 20)),
    secondaryMat,
  );
  bbShell.position.copy(bb);
  bbShell.rotation.x = Math.PI / 2;
  bbShell.castShadow = true;
  frameGroup.add(bbShell);

  // Headset cups & seat collar
  const headDir = new THREE.Vector3().subVectors(headTop, headBottom).normalize();
  for (const pt of [headTop, headBottom]) {
    const cup = new THREE.Mesh(
      track(new THREE.CylinderGeometry(dtR * 1.24, dtR * 1.24, 0.014, 18)),
      stemMat,
    );
    cup.position.copy(pt);
    cup.quaternion.setFromUnitVectors(UP, headDir);
    frameGroup.add(cup);
  }

  // --- 2. FORK (Dual Left & Right Blades to 100mm Front Hub) ---
  const frontHalfW = 0.05;
  const forkMat =
    (config.forkStyle === 'carbon-blade' && !patternTex && !geo.aeroProfile)
      ? carbonMat
      : frameMat;
  const forkR = (geo.tubeThickness.fork / 2) / 1000;

  // Fork crown bridge
  const crownBridge = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.032, 0.024, frontHalfW * 1.95)),
    config.forkStyle === 'lugged' || config.forkStyle === 'suspension' ? chromeMat : forkMat,
  );
  crownBridge.position.copy(forkCrown);
  crownBridge.castShadow = true;
  frameGroup.add(crownBridge);

  for (const side of [-1, 1]) {
    const fTop = new THREE.Vector3(forkCrown.x, forkCrown.y, side * (frontHalfW * 0.82));
    const fBot = new THREE.Vector3(frontAxle.x, frontAxle.y, side * frontHalfW);

    if (config.forkStyle === 'suspension') {
      const mid = new THREE.Vector3().lerpVectors(fTop, fBot, 0.42);
      addTube(frameGroup, fTop, mid, 0.014, 0.014, goldMat, 14);
      addTube(frameGroup, mid, fBot, 0.019, 0.017, frameMat, 14);
    } else if (config.forkStyle === 'lugged' || config.forkStyle === 'rigid-steel') {
      const ctrl = new THREE.Vector3()
        .lerpVectors(fTop, fBot, 0.62)
        .add(new THREE.Vector3(-0.018, -0.008, 0));
      addCurveTube(frameGroup, [fTop, ctrl, fBot], forkR * 0.9, forkMat, 14, 10);
    } else {
      const blade = addTube(frameGroup, fTop, fBot, forkR * 1.22, forkR * 0.74, forkMat, 14);
      if (geo.aeroProfile) {
        blade.scale.set(1.28, 1, 0.56);
      }
      if (config.forkStyle === 'cargo-fork') {
        for (const t of [0.35, 0.52, 0.68]) {
          const bPos = new THREE.Vector3().lerpVectors(fTop, fBot, t);
          const bolt = new THREE.Mesh(track(new THREE.SphereGeometry(0.005, 8, 8)), chromeMat);
          bolt.position.set(bPos.x + 0.012, bPos.y, bPos.z + side * 0.006);
          root.add(bolt);
        }
      }
    }
  }

  // --- 3. WHEELS (3D Torus Tires + Sidewalls + Rims + Crossed Spokes + Hubs + Disc Rotors) ---
  const buildWheel = (center: THREE.Vector3, isRear: boolean): THREE.Group => {
    const wg = new THREE.Group();
    wg.position.copy(center);

    const rimOuterR = geo.rimOuterR / 1000;
    const rimInnerR = geo.rimInnerR / 1000;
    const tireHalf = (geo.tireWidth / 2) / 1000;
    const tireMajorR = rimOuterR + tireHalf * 0.92;
    const rimDepth = rimOuterR - rimInnerR;
    const rimMidR = (rimOuterR + rimInnerR) / 2;

    // Outer Rubber Tire
    const tireMesh = new THREE.Mesh(
      track(new THREE.TorusGeometry(tireMajorR, tireHalf, 18, 52)),
      rubberMat,
    );
    tireMesh.castShadow = true;
    tireMesh.receiveShadow = true;
    wg.add(tireMesh);

    // Sidewall rings (if tanwall / gumwall / whitewall)
    if (config.sidewall !== 'black') {
      const swMesh = new THREE.Mesh(
        track(new THREE.TorusGeometry(rimOuterR + tireHalf * 0.45, tireHalf * 0.54, 12, 48)),
        sidewallMat,
      );
      swMesh.scale.set(1, 1, 1.04);
      wg.add(swMesh);
    }

    // Rim Ring
    const rimMesh = new THREE.Mesh(
      track(new THREE.TorusGeometry(rimMidR, Math.max(0.01, rimDepth * 0.52), 12, 52)),
      rimMat,
    );
    rimMesh.scale.set(1, 1, Math.min(1.0, (tireHalf * 0.85) / Math.max(0.01, rimDepth * 0.52)));
    rimMesh.castShadow = true;
    wg.add(rimMesh);

    // Hub Shell + Flanges
    const hubW = isRear ? 0.126 : 0.094;
    const hub = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.015, 0.015, hubW, 18)),
      rimMat,
    );
    hub.rotation.x = Math.PI / 2;
    wg.add(hub);

    const flangeR = config.rimProfile === 'track-deep' ? 0.03 : 0.024;
    for (const side of [-1, 1]) {
      const flange = new THREE.Mesh(
        track(new THREE.CylinderGeometry(flangeR, flangeR, 0.004, 20)),
        rimMat,
      );
      flange.rotation.x = Math.PI / 2;
      flange.position.z = side * (hubW * 0.34);
      wg.add(flange);
    }

    // Laced Spokes
    const spokeCount = config.rimProfile === 'deep-carbon' ? 20 : 28;
    const spokeGeom = track(new THREE.CylinderGeometry(0.0011, 0.0011, rimInnerR - flangeR * 0.8, 5));
    const spokeMat = config.rimFinish === 'black' ? darkMetalMat : chromeMat;
    for (let i = 0; i < spokeCount; i++) {
      const a = (i / spokeCount) * Math.PI * 2;
      const side = i % 2 === 0 ? 1 : -1;
      const p1 = new THREE.Vector3(
        flangeR * 0.85 * Math.cos(a + side * 0.3),
        flangeR * 0.85 * Math.sin(a + side * 0.3),
        side * (hubW * 0.34),
      );
      const p2 = new THREE.Vector3(rimInnerR * Math.cos(a), rimInnerR * Math.sin(a), 0);
      const dir = new THREE.Vector3().subVectors(p2, p1);
      const sp = new THREE.Mesh(spokeGeom, spokeMat);
      sp.position.copy(p1).add(p2).multiplyScalar(0.5);
      sp.quaternion.setFromUnitVectors(UP, dir.normalize());
      wg.add(sp);
    }

    // Disc Brake Rotor (non-drive side, -Z)
    if (config.brakes === 'disc') {
      const rotor = new THREE.Mesh(
        track(new THREE.CylinderGeometry(0.08, 0.08, 0.003, 28)),
        chromeMat,
      );
      rotor.rotation.x = Math.PI / 2;
      rotor.position.z = -(hubW * 0.42);
      wg.add(rotor);
    }

    // Rear Cassette / Single Cog (drive side, +Z)
    if (isRear) {
      const isMulti = config.drivetrain === '1x' || config.drivetrain === '2x';
      const cogRadii = isMulti
        ? [0.056, 0.048, 0.041, 0.035, 0.029, 0.024]
        : [0.028];
      cogRadii.forEach((r, idx) => {
        const cog = new THREE.Mesh(
          track(new THREE.CylinderGeometry(r, r, 0.003, 24)),
          idx === 0 && isMulti ? darkMetalMat : chromeMat,
        );
        cog.rotation.x = Math.PI / 2;
        cog.position.z = hubW * 0.24 + idx * 0.0045;
        wg.add(cog);
      });
    }

    root.add(wg);
    return wg;
  };

  const rearWheel = buildWheel(rearAxle, true);
  const frontWheel = buildWheel(frontAxle, false);

  // --- 4. COCKPIT (Stem + 3D Handlebars + Grips/Hoods) ---
  addTube(root, headTop, steererTop, 0.012, 0.013, stemMat, 14);
  addTube(root, steererTop, stemClamp, 0.014, 0.015, stemMat, 14);

  const barR = 0.0115;
  const gripR = 0.0145;

  if (config.handlebar === 'drop' || config.handlebar === 'gravel-drop') {
    const halfW = config.handlebar === 'gravel-drop' ? 0.215 : 0.195;
    const flare = config.handlebar === 'gravel-drop' ? 0.048 : 0.008;
    const reach = 0.085;
    const drop = 0.118;

    // Top bar
    addTube(
      root,
      new THREE.Vector3(stemClamp.x, stemClamp.y, -halfW),
      new THREE.Vector3(stemClamp.x, stemClamp.y, halfW),
      barR,
      barR,
      stemMat,
    );

    for (const side of [-1, 1]) {
      const z0 = side * halfW;
      const zEnd = side * (halfW + flare);
      const pts = [
        new THREE.Vector3(stemClamp.x, stemClamp.y, z0),
        new THREE.Vector3(stemClamp.x + reach * 0.8, stemClamp.y - 0.005, z0),
        new THREE.Vector3(stemClamp.x + reach, stemClamp.y - drop * 0.45, (z0 + zEnd) * 0.5),
        new THREE.Vector3(stemClamp.x + reach * 0.72, stemClamp.y - drop, zEnd),
        new THREE.Vector3(stemClamp.x + 0.01, stemClamp.y - drop - 0.004, zEnd),
      ];
      addCurveTube(root, pts, gripR, tapeMat, 20, 10);

      // Brifter Hoods
      if (config.brakes !== 'brakeless') {
        const hood = new THREE.Mesh(
          track(new THREE.BoxGeometry(0.036, 0.056, 0.028)),
          rubberMat,
        );
        hood.position.set(stemClamp.x + reach * 0.88, stemClamp.y + 0.018, z0);
        hood.rotation.z = -0.35;
        root.add(hood);
      }
    }
  } else if (config.handlebar === 'bullhorn') {
    const halfW = 0.195;
    addTube(
      root,
      new THREE.Vector3(stemClamp.x, stemClamp.y, -halfW),
      new THREE.Vector3(stemClamp.x, stemClamp.y, halfW),
      barR,
      barR,
      stemMat,
    );
    for (const side of [-1, 1]) {
      const z = side * halfW;
      addCurveTube(
        root,
        [
          new THREE.Vector3(stemClamp.x, stemClamp.y, z),
          new THREE.Vector3(stemClamp.x + 0.09, stemClamp.y - 0.006, z),
          new THREE.Vector3(stemClamp.x + 0.14, stemClamp.y + 0.032, z),
        ],
        gripR,
        tapeMat,
        14,
        10,
      );
    }
  } else if (config.handlebar === 'alt-bar') {
    const halfW = 0.285;
    for (const side of [-1, 1]) {
      const pts = [
        new THREE.Vector3(stemClamp.x, stemClamp.y, 0),
        new THREE.Vector3(stemClamp.x + 0.015, stemClamp.y + 0.025, side * 0.12),
        new THREE.Vector3(stemClamp.x - 0.045, stemClamp.y + 0.035, side * 0.23),
        new THREE.Vector3(stemClamp.x - 0.145, stemClamp.y + 0.015, side * halfW),
      ];
      addCurveTube(root, pts, barR, stemMat, 18, 10);
      addCurveTube(root, pts.slice(2), gripR, tapeMat, 10, 10);
    }
  } else {
    // Flat or Riser MTB bar
    const isRiser = config.handlebar === 'riser';
    const halfW = isRiser ? 0.32 : 0.3;
    const rise = isRiser ? 0.045 : 0.008;
    for (const side of [-1, 1]) {
      const p0 = new THREE.Vector3(stemClamp.x, stemClamp.y, 0);
      const p1 = new THREE.Vector3(stemClamp.x - 0.01, stemClamp.y + rise, side * 0.12);
      const p2 = new THREE.Vector3(stemClamp.x - 0.045, stemClamp.y + rise + 0.006, side * halfW);
      addCurveTube(root, [p0, p1, p2], barR, stemMat, 14, 10);
      const gripStart = new THREE.Vector3().lerpVectors(p1, p2, 0.4);
      addTube(root, gripStart, p2, gripR, gripR, tapeMat, 12);
    }
  }

  // --- 5. SADDLE & SEATPOST ---
  addTube(root, seatTubeTop, new THREE.Vector3(saddleCenter.x + 0.006, saddleCenter.y - 0.015, 0), 0.0135, 0.0135, postMat, 14);
  if (config.seatpostStyle === 'dropper') {
    const dropMid = new THREE.Vector3().lerpVectors(seatTubeTop, saddleCenter, 0.52);
    addTube(root, dropMid, new THREE.Vector3(saddleCenter.x + 0.006, saddleCenter.y - 0.015, 0), 0.011, 0.011, goldMat, 14);
  }

  // Sculpted 3D Saddle
  const saddleGroup = new THREE.Group();
  saddleGroup.position.copy(saddleCenter);
  const saddleWidth = config.saddleStyle === 'comfort' ? 0.17 : config.saddleStyle === 'leather' ? 0.15 : 0.135;
  const saddleShell = new THREE.Mesh(
    track(new THREE.SphereGeometry(1, 20, 14)),
    saddleMat,
  );
  saddleShell.scale.set(0.135, 0.022, saddleWidth * 0.5);
  saddleShell.castShadow = true;
  saddleGroup.add(saddleShell);
  root.add(saddleGroup);

  // --- 6. DRIVETRAIN & CRANKSET (3D Chainring + Crank Arms + Pedals + Chain) ---
  const crankGroup = new THREE.Group();
  crankGroup.position.copy(bb);

  const ringR =
    config.drivetrain === 'fixed'
      ? 0.098
      : config.drivetrain === '2x'
        ? 0.092
        : 0.08;
  const ringMesh = new THREE.Mesh(
    track(new THREE.CylinderGeometry(ringR, ringR, 0.004, 32)),
    crankMat,
  );
  ringMesh.rotation.x = Math.PI / 2;
  ringMesh.position.z = 0.048;
  ringMesh.castShadow = true;
  crankGroup.add(ringMesh);

  if (config.drivetrain === '2x') {
    const innerRing = new THREE.Mesh(
      track(new THREE.CylinderGeometry(ringR * 0.72, ringR * 0.72, 0.004, 28)),
      darkMetalMat,
    );
    innerRing.rotation.x = Math.PI / 2;
    innerRing.position.z = 0.042;
    crankGroup.add(innerRing);
  }

  // Left & Right Crank Arms + Pedals (180° opposed)
  const crankLen = 0.172;
  for (const side of [1, -1]) {
    const angle = side === 1 ? -0.45 : Math.PI - 0.45;
    const armEnd = new THREE.Vector3(
      Math.cos(angle) * crankLen,
      Math.sin(angle) * crankLen,
      side * 0.068,
    );
    addTube(
      crankGroup,
      new THREE.Vector3(0, 0, side * 0.058),
      armEnd,
      0.011,
      0.013,
      crankMat,
      10,
    );

    const pedal = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.088, 0.018, 0.092)),
      config.pedals === 'track-cage' ? chromeMat : darkMetalMat,
    );
    pedal.position.set(armEnd.x, armEnd.y, armEnd.z + side * 0.048);
    pedal.castShadow = true;
    crankGroup.add(pedal);
  }
  root.add(crankGroup);

  // Chain runs (drive side, +Z = 0.048)
  const chainZ = 0.048;
  const rearCogR = config.drivetrain === '1x' ? 0.05 : 0.032;
  addTube(
    root,
    new THREE.Vector3(rearAxle.x, rearAxle.y + rearCogR, chainZ),
    new THREE.Vector3(bb.x, bb.y + ringR, chainZ),
    0.004,
    0.004,
    darkMetalMat,
    6,
  );
  addTube(
    root,
    new THREE.Vector3(rearAxle.x, rearAxle.y - rearCogR, chainZ),
    new THREE.Vector3(bb.x, bb.y - ringR, chainZ),
    0.004,
    0.004,
    darkMetalMat,
    6,
  );

  // --- 7. ACCESSORIES (Fenders, Racks, Wald Basket, Frame Bag, Bottle Cages, Lights) ---
  const wheelOuterR = geo.wheelOuterR / 1000;
  const fenderMat = config.fenderFinish === 'silver' ? chromeMat : darkMetalMat;

  if (config.accessories.fenders) {
    const fenderR = wheelOuterR + 0.015;
    // Rear Fender Arc
    const rFender = new THREE.Mesh(
      track(new THREE.TorusGeometry(fenderR, 0.022, 10, 36, Math.PI * 0.92)),
      fenderMat,
    );
    rFender.position.copy(rearAxle);
    rFender.rotation.z = Math.PI * 0.14;
    rFender.scale.set(1, 1, 1.15);
    root.add(rFender);

    // Front Fender Arc
    const fFender = new THREE.Mesh(
      track(new THREE.TorusGeometry(fenderR, 0.022, 10, 32, Math.PI * 0.72)),
      fenderMat,
    );
    fFender.position.copy(frontAxle);
    fFender.rotation.z = Math.PI * 0.42;
    fFender.scale.set(1, 1, 1.15);
    root.add(fFender);
  }

  if (config.accessories['rear-rack']) {
    const deckY = rearAxle.y + wheelOuterR + 0.048;
    const deckBackX = rearAxle.x - 0.19;
    const deckFrontX = rearAxle.x + 0.12;
    const rackW = 0.072;
    for (const side of [-1, 1]) {
      const pBack = new THREE.Vector3(deckBackX, deckY, side * rackW);
      const pFront = new THREE.Vector3(deckFrontX, deckY, side * rackW);
      addTube(root, pBack, pFront, 0.005, 0.005, darkMetalMat, 8);
      addTube(root, new THREE.Vector3(rearAxle.x, rearAxle.y, side * rearHalfW), pBack, 0.0045, 0.0045, darkMetalMat, 8);
      addTube(root, new THREE.Vector3(rearAxle.x, rearAxle.y, side * rearHalfW), pFront, 0.0045, 0.0045, darkMetalMat, 8);
    }
    addTube(root, new THREE.Vector3(deckBackX, deckY, -rackW), new THREE.Vector3(deckBackX, deckY, rackW), 0.005, 0.005, darkMetalMat, 8);
    addTube(root, new THREE.Vector3(deckFrontX, deckY, -rackW), new THREE.Vector3(deckFrontX, deckY, rackW), 0.005, 0.005, darkMetalMat, 8);
  }

  if (config.accessories['front-rack'] || config.accessories.basket) {
    const deckY = frontAxle.y + wheelOuterR + 0.048;
    const rackMat = config.rimFinish === 'silver' ? chromeMat : darkMetalMat;
    if (config.accessories['front-rack']) {
      const bx1 = frontAxle.x - 0.08;
      const bx2 = frontAxle.x + 0.16;
      const rw = 0.11;
      for (const side of [-1, 1]) {
        const p1 = new THREE.Vector3(bx1, deckY, side * rw);
        const p2 = new THREE.Vector3(bx2, deckY, side * rw);
        addTube(root, p1, p2, 0.005, 0.005, rackMat, 8);
        addTube(root, new THREE.Vector3(frontAxle.x, frontAxle.y, side * frontHalfW), p2, 0.0045, 0.0045, rackMat, 8);
      }
      addTube(root, new THREE.Vector3(bx1, deckY, -rw), new THREE.Vector3(bx1, deckY, rw), 0.005, 0.005, rackMat, 8);
      addTube(root, new THREE.Vector3(bx2, deckY, -rw), new THREE.Vector3(bx2, deckY, rw), 0.005, 0.005, rackMat, 8);
    }

    if (config.accessories.basket) {
      const wireMat = track(
        new THREE.MeshStandardMaterial({
          color: config.rimFinish === 'silver' ? '#d4dce2' : '#32383e',
          metalness: 0.75,
          roughness: 0.3,
          wireframe: true,
        }),
      );
      const basket = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.24, 0.125, 0.32, 4, 3, 5)),
        wireMat,
      );
      basket.position.set(frontAxle.x + 0.04, deckY + 0.072, 0);
      root.add(basket);
    }
  }

  if (config.accessories['frame-bag'] && !geo.stepThrough) {
    const bagMat = track(
      new THREE.MeshStandardMaterial({
        color: config.frameBagColor,
        roughness: 0.86,
        metalness: 0.05,
      }),
    );
    const shape = new THREE.Shape();
    const p1 = new THREE.Vector3().lerpVectors(seatCluster, ttFront, 0.06);
    const p2 = new THREE.Vector3().lerpVectors(seatCluster, ttFront, 0.92);
    const p3 = new THREE.Vector3().lerpVectors(headBottom, bb, 0.28);
    const p4 = new THREE.Vector3().lerpVectors(seatCluster, bb, 0.48);
    shape.moveTo(p1.x, p1.y - 0.015);
    shape.lineTo(p2.x, p2.y - 0.015);
    shape.lineTo(p3.x, p3.y + 0.015);
    shape.lineTo(p4.x + 0.015, p4.y);
    shape.closePath();

    const bagGeom = track(
      new THREE.ExtrudeGeometry(shape, { depth: 0.052, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.006, bevelSegments: 2 }),
    );
    bagGeom.translate(0, 0, -0.026);
    const bagMesh = new THREE.Mesh(bagGeom, bagMat);
    bagMesh.castShadow = true;
    root.add(bagMesh);
  }

  if (config.accessories['bottle-cages']) {
    const dtPos = new THREE.Vector3().lerpVectors(bb, headBottom, 0.42);
    const bottle = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.034, 0.034, 0.18, 16)),
      track(new THREE.MeshStandardMaterial({ color: '#e5eae7', roughness: 0.4 })),
    );
    bottle.position.copy(dtPos).add(new THREE.Vector3(-0.025, config.accessories['frame-bag'] ? -0.048 : 0.048, 0));
    bottle.quaternion.setFromUnitVectors(UP, new THREE.Vector3().subVectors(headBottom, bb).normalize());
    bottle.castShadow = true;
    root.add(bottle);
  }

  if (config.accessories.lights) {
    const headLight = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.016, 0.02, 0.048, 14)),
      chromeMat,
    );
    headLight.rotation.z = Math.PI / 2;
    headLight.position.set(forkCrown.x + 0.045, forkCrown.y + 0.01, 0);
    root.add(headLight);

    const tailLight = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.018, 0.032, 0.018)),
      track(new THREE.MeshStandardMaterial({ color: '#e03a2d', emissive: '#e03a2d', emissiveIntensity: 0.7 })),
    );
    tailLight.position.set(seatTubeTop.x - 0.024, seatTubeTop.y + 0.035, 0);
    root.add(tailLight);
  }

  const centerPos = new THREE.Vector3(0, 0.48, 0);

  return {
    root,
    frameGroup,
    rearWheel,
    frontWheel,
    crankGroup,
    bbPos: bb,
    centerPos,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
