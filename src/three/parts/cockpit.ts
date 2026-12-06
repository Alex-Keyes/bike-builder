import * as THREE from 'three';
import { addCurveTube, addTube, type PartBuildContext } from './common';

export function buildCockpitPart(ctx: PartBuildContext): THREE.Group {
  const { config, sockets, mats, track } = ctx;
  const { headTop, steererTop, stemClamp } = sockets;
  const { stemMat, tapeMat, rubberMat } = mats;

  const group = new THREE.Group();
  group.name = 'Part_Cockpit';

  addTube(group, headTop, steererTop, 0.012, 0.013, stemMat, 14);
  addTube(group, steererTop, stemClamp, 0.014, 0.015, stemMat, 14);

  const barR = 0.0115;
  const gripR = 0.0145;

  if (config.handlebar === 'drop' || config.handlebar === 'gravel-drop') {
    const halfW = config.handlebar === 'gravel-drop' ? 0.215 : 0.195;
    const flare = config.handlebar === 'gravel-drop' ? 0.048 : 0.008;
    const reach = 0.085;
    const drop = 0.118;

    addTube(
      group,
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
      addCurveTube(group, pts, gripR, tapeMat, 20, 10);

      if (config.brakes !== 'brakeless') {
        const hood = new THREE.Mesh(
          track(new THREE.BoxGeometry(0.036, 0.056, 0.028)),
          rubberMat,
        );
        hood.position.set(stemClamp.x + reach * 0.88, stemClamp.y + 0.018, z0);
        hood.rotation.z = -0.35;
        group.add(hood);
      }
    }
  } else if (config.handlebar === 'bullhorn') {
    const halfW = 0.195;
    addTube(
      group,
      new THREE.Vector3(stemClamp.x, stemClamp.y, -halfW),
      new THREE.Vector3(stemClamp.x, stemClamp.y, halfW),
      barR,
      barR,
      stemMat,
    );
    for (const side of [-1, 1]) {
      const z = side * halfW;
      addCurveTube(
        group,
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
      addCurveTube(group, pts, barR, stemMat, 18, 10);
      addCurveTube(group, pts.slice(2), gripR, tapeMat, 10, 10);
    }
  } else {
    const isRiser = config.handlebar === 'riser';
    const halfW = isRiser ? 0.32 : 0.3;
    const rise = isRiser ? 0.045 : 0.008;
    for (const side of [-1, 1]) {
      const p0 = new THREE.Vector3(stemClamp.x, stemClamp.y, 0);
      const p1 = new THREE.Vector3(stemClamp.x - 0.01, stemClamp.y + rise, side * 0.12);
      const p2 = new THREE.Vector3(stemClamp.x - 0.045, stemClamp.y + rise + 0.006, side * halfW);
      addCurveTube(group, [p0, p1, p2], barR, stemMat, 14, 10);
      const gripStart = new THREE.Vector3().lerpVectors(p1, p2, 0.4);
      addTube(group, gripStart, p2, gripR, gripR, tapeMat, 12);
    }
  }

  return group;
}
