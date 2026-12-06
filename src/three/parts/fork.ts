import * as THREE from 'three';
import { addCurveTube, addTube, type PartBuildContext } from './common';

export function buildForkPart(ctx: PartBuildContext): THREE.Group {
  const { config, geo, sockets, mats, track } = ctx;
  const { forkCrown, frontAxle } = sockets;
  const { frameMat, carbonMat, chromeMat, goldMat } = mats;

  const group = new THREE.Group();
  group.name = 'Part_Fork';

  const frontHalfW = 0.05;
  const forkMat =
    config.forkStyle === 'carbon-blade' && !mats.hasPatternTex && !geo.aeroProfile
      ? carbonMat
      : frameMat;
  const forkR = geo.tubeThickness.fork / 2 / 1000;

  const crownBridge = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.032, 0.024, frontHalfW * 1.95)),
    config.forkStyle === 'lugged' || config.forkStyle === 'suspension' ? chromeMat : forkMat,
  );
  crownBridge.position.copy(forkCrown);
  crownBridge.castShadow = true;
  group.add(crownBridge);

  for (const side of [-1, 1]) {
    const fTop = new THREE.Vector3(forkCrown.x, forkCrown.y, side * (frontHalfW * 0.82));
    const fBot = new THREE.Vector3(frontAxle.x, frontAxle.y, side * frontHalfW);

    if (config.forkStyle === 'suspension') {
      const mid = new THREE.Vector3().lerpVectors(fTop, fBot, 0.42);
      addTube(group, fTop, mid, 0.014, 0.014, goldMat, 14);
      addTube(group, mid, fBot, 0.019, 0.017, frameMat, 14);
    } else if (config.forkStyle === 'lugged' || config.forkStyle === 'rigid-steel') {
      const ctrl = new THREE.Vector3()
        .lerpVectors(fTop, fBot, 0.62)
        .add(new THREE.Vector3(-0.018, -0.008, 0));
      addCurveTube(group, [fTop, ctrl, fBot], forkR * 0.9, forkMat, 14, 10);
    } else {
      const blade = addTube(group, fTop, fBot, forkR * 1.22, forkR * 0.74, forkMat, 14);
      if (geo.aeroProfile) {
        blade.scale.set(1.28, 1, 0.56);
      }
      if (config.forkStyle === 'cargo-fork') {
        for (const t of [0.35, 0.52, 0.68]) {
          const bPos = new THREE.Vector3().lerpVectors(fTop, fBot, t);
          const bolt = new THREE.Mesh(track(new THREE.SphereGeometry(0.005, 8, 8)), chromeMat);
          bolt.position.set(bPos.x + 0.012, bPos.y, bPos.z + side * 0.006);
          group.add(bolt);
        }
      }
    }
  }

  return group;
}
