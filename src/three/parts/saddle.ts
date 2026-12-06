import * as THREE from 'three';
import { addTube, type PartBuildContext } from './common';

export function buildSaddlePart(ctx: PartBuildContext): THREE.Group {
  const { config, sockets, mats, track } = ctx;
  const { seatTubeTop, saddleCenter } = sockets;
  const { postMat, goldMat, saddleMat } = mats;

  const group = new THREE.Group();
  group.name = 'Part_Saddle';

  addTube(
    group,
    seatTubeTop,
    new THREE.Vector3(saddleCenter.x + 0.006, saddleCenter.y - 0.015, 0),
    0.0135,
    0.0135,
    postMat,
    14,
  );
  if (config.seatpostStyle === 'dropper') {
    const dropMid = new THREE.Vector3().lerpVectors(seatTubeTop, saddleCenter, 0.52);
    addTube(
      group,
      dropMid,
      new THREE.Vector3(saddleCenter.x + 0.006, saddleCenter.y - 0.015, 0),
      0.011,
      0.011,
      goldMat,
      14,
    );
  }

  const saddleGroup = new THREE.Group();
  saddleGroup.position.copy(saddleCenter);
  const saddleWidth =
    config.saddleStyle === 'comfort' ? 0.17 : config.saddleStyle === 'leather' ? 0.15 : 0.135;
  const saddleShell = new THREE.Mesh(track(new THREE.SphereGeometry(1, 20, 14)), saddleMat);
  saddleShell.scale.set(0.135, 0.022, saddleWidth * 0.5);
  saddleShell.castShadow = true;
  saddleGroup.add(saddleShell);
  group.add(saddleGroup);

  return group;
}
