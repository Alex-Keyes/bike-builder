import * as THREE from 'three';
import { SIDEWALLS } from '../data/catalog';
import { getFrameSpec } from '../data/frames';
import { computeBikeGeometry } from '../geometry/bikeGeometry';
import type { BikeConfig } from '../types';
import { buildAccessoriesPart } from './parts/accessories';
import { buildCockpitPart } from './parts/cockpit';
import {
  computeFrameSockets,
  createPaintPatternTexture,
  type PartBuildContext,
  type PartMaterials,
} from './parts/common';
import { buildDrivetrainPart } from './parts/drivetrain';
import { buildForkPart } from './parts/fork';
import { buildFramePart } from './parts/frame';
import { buildSaddlePart } from './parts/saddle';
import { buildWheelPart } from './parts/wheels';

export interface BuiltBike3D {
  root: THREE.Group;
  frameGroup: THREE.Group;
  saddleGroup: THREE.Group;
  rearWheel: THREE.Group;
  frontWheel: THREE.Group;
  crankGroup: THREE.Group;
  bbPos: THREE.Vector3;
  centerPos: THREE.Vector3;
  dispose: () => void;
}

export function buildBike3D(config: BikeConfig): BuiltBike3D {
  const geo = computeBikeGeometry(config);
  const spec = getFrameSpec(config.frameModelId, config.archetype);
  const sockets = computeFrameSockets(geo);

  const root = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(obj: T): T => {
    disposables.push(obj);
    return obj;
  };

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
  const sidewallHex = SIDEWALLS.find((s) => s.id === config.sidewall)?.hex ?? '#c89e69';

  const mats: PartMaterials = {
    frameMat,
    secondaryMat,
    rimMat: track(new THREE.MeshStandardMaterial(metalColors[config.rimFinish])),
    crankMat: track(new THREE.MeshStandardMaterial(metalColors[config.crankFinish])),
    stemMat: track(
      new THREE.MeshStandardMaterial(
        config.stemStyle === 'quill'
          ? metalColors.silver
          : config.rimFinish === 'silver'
            ? metalColors.silver
            : metalColors.black,
      ),
    ),
    postMat: track(
      new THREE.MeshStandardMaterial(
        config.seatpostStyle === 'silver' ? metalColors.silver : metalColors.black,
      ),
    ),
    chromeMat: track(
      new THREE.MeshStandardMaterial({ color: '#dde3e8', metalness: 0.92, roughness: 0.16 }),
    ),
    darkMetalMat: track(
      new THREE.MeshStandardMaterial({ color: '#25292e', metalness: 0.65, roughness: 0.42 }),
    ),
    carbonMat: track(
      new THREE.MeshStandardMaterial({ color: '#23272b', metalness: 0.2, roughness: 0.36 }),
    ),
    rubberMat: track(
      new THREE.MeshStandardMaterial({ color: '#1d2022', metalness: 0.04, roughness: 0.86 }),
    ),
    sidewallMat: track(
      new THREE.MeshStandardMaterial({ color: sidewallHex, metalness: 0.02, roughness: 0.84 }),
    ),
    tapeMat: track(
      new THREE.MeshStandardMaterial({ color: config.barTapeColor, metalness: 0.05, roughness: 0.82 }),
    ),
    saddleMat: track(
      new THREE.MeshStandardMaterial({ color: config.saddleColor, metalness: 0.06, roughness: 0.58 }),
    ),
    goldMat: track(
      new THREE.MeshStandardMaterial({ color: '#d4b160', metalness: 0.85, roughness: 0.24 }),
    ),
    hasPatternTex: Boolean(patternTex),
    primaryHex,
  };

  const ctx: PartBuildContext = { config, geo, spec, sockets, mats, track };

  // Programmatic socket-connected assembly
  const frameGroup = new THREE.Group();
  frameGroup.add(buildFramePart(ctx), buildForkPart(ctx));

  const rearWheel = buildWheelPart(ctx, sockets.rearAxle, true);
  const frontWheel = buildWheelPart(ctx, sockets.frontAxle, false);
  const { crankGroup, chainGroup } = buildDrivetrainPart(ctx);
  const cockpitGroup = buildCockpitPart(ctx);
  const saddleGroup = buildSaddlePart(ctx);
  const accessoriesGroup = buildAccessoriesPart(ctx);

  root.add(
    frameGroup,
    rearWheel,
    frontWheel,
    crankGroup,
    chainGroup,
    cockpitGroup,
    saddleGroup,
    accessoriesGroup,
  );

  return {
    root,
    frameGroup,
    saddleGroup,
    rearWheel,
    frontWheel,
    crankGroup,
    bbPos: sockets.bb,
    centerPos: new THREE.Vector3(0, 0.48, 0),
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
