import * as THREE from 'three';
import { addTube, type PartBuildContext } from './common';

export function buildDrivetrainPart(ctx: PartBuildContext): {
  crankGroup: THREE.Group;
  chainGroup: THREE.Group;
} {
  const { config, sockets, mats, track } = ctx;
  const { bb, rearAxle } = sockets;
  const { crankMat, darkMetalMat, chromeMat } = mats;

  const crankGroup = new THREE.Group();
  crankGroup.name = 'Part_Crankset';
  crankGroup.position.copy(bb);

  const ringR =
    config.drivetrain === 'fixed' ? 0.098 : config.drivetrain === '2x' ? 0.092 : 0.08;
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

  const chainGroup = new THREE.Group();
  chainGroup.name = 'Part_Chain';
  const chainZ = 0.048;
  const rearCogR = config.drivetrain === '1x' ? 0.05 : 0.032;
  addTube(
    chainGroup,
    new THREE.Vector3(rearAxle.x, rearAxle.y + rearCogR, chainZ),
    new THREE.Vector3(bb.x, bb.y + ringR, chainZ),
    0.004,
    0.004,
    darkMetalMat,
    6,
  );
  addTube(
    chainGroup,
    new THREE.Vector3(rearAxle.x, rearAxle.y - rearCogR, chainZ),
    new THREE.Vector3(bb.x, bb.y - ringR, chainZ),
    0.004,
    0.004,
    darkMetalMat,
    6,
  );

  return { crankGroup, chainGroup };
}
