import * as THREE from 'three';
import { addTube, UP, type PartBuildContext } from './common';

export function buildAccessoriesPart(ctx: PartBuildContext): THREE.Group {
  const { config, geo, sockets, mats, track } = ctx;
  const { rearAxle, frontAxle, bb, seatCluster, seatTubeTop, headTop, headBottom, forkCrown } =
    sockets;
  const { chromeMat, darkMetalMat } = mats;

  const group = new THREE.Group();
  group.name = 'Part_Accessories';

  const wheelOuterR = geo.wheelOuterR / 1000;
  const rearHalfW = 0.068;
  const frontHalfW = 0.05;
  const fenderMat = config.fenderFinish === 'silver' ? chromeMat : darkMetalMat;

  if (config.accessories.fenders) {
    const fenderR = wheelOuterR + 0.015;
    const rFender = new THREE.Mesh(
      track(new THREE.TorusGeometry(fenderR, 0.022, 10, 36, Math.PI * 0.92)),
      fenderMat,
    );
    rFender.position.copy(rearAxle);
    rFender.rotation.z = Math.PI * 0.14;
    rFender.scale.set(1, 1, 1.15);
    group.add(rFender);

    const fFender = new THREE.Mesh(
      track(new THREE.TorusGeometry(fenderR, 0.022, 10, 32, Math.PI * 0.72)),
      fenderMat,
    );
    fFender.position.copy(frontAxle);
    fFender.rotation.z = Math.PI * 0.42;
    fFender.scale.set(1, 1, 1.15);
    group.add(fFender);
  }

  if (config.accessories['rear-rack']) {
    const deckY = rearAxle.y + wheelOuterR + 0.048;
    const deckBackX = rearAxle.x - 0.19;
    const deckFrontX = rearAxle.x + 0.12;
    const rackW = 0.072;
    for (const side of [-1, 1]) {
      const pBack = new THREE.Vector3(deckBackX, deckY, side * rackW);
      const pFront = new THREE.Vector3(deckFrontX, deckY, side * rackW);
      addTube(group, pBack, pFront, 0.005, 0.005, darkMetalMat, 8);
      addTube(group, new THREE.Vector3(rearAxle.x, rearAxle.y, side * rearHalfW), pBack, 0.0045, 0.0045, darkMetalMat, 8);
      addTube(group, new THREE.Vector3(rearAxle.x, rearAxle.y, side * rearHalfW), pFront, 0.0045, 0.0045, darkMetalMat, 8);
    }
    addTube(group, new THREE.Vector3(deckBackX, deckY, -rackW), new THREE.Vector3(deckBackX, deckY, rackW), 0.005, 0.005, darkMetalMat, 8);
    addTube(group, new THREE.Vector3(deckFrontX, deckY, -rackW), new THREE.Vector3(deckFrontX, deckY, rackW), 0.005, 0.005, darkMetalMat, 8);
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
        addTube(group, p1, p2, 0.005, 0.005, rackMat, 8);
        addTube(group, new THREE.Vector3(frontAxle.x, frontAxle.y, side * frontHalfW), p2, 0.0045, 0.0045, rackMat, 8);
      }
      addTube(group, new THREE.Vector3(bx1, deckY, -rw), new THREE.Vector3(bx1, deckY, rw), 0.005, 0.005, rackMat, 8);
      addTube(group, new THREE.Vector3(bx2, deckY, -rw), new THREE.Vector3(bx2, deckY, rw), 0.005, 0.005, rackMat, 8);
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
      group.add(basket);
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
    const ttFront = new THREE.Vector3().lerpVectors(headTop, headBottom, 0.14);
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
      new THREE.ExtrudeGeometry(shape, {
        depth: 0.052,
        bevelEnabled: true,
        bevelThickness: 0.008,
        bevelSize: 0.006,
        bevelSegments: 2,
      }),
    );
    bagGeom.translate(0, 0, -0.026);
    const bagMesh = new THREE.Mesh(bagGeom, bagMat);
    bagMesh.castShadow = true;
    group.add(bagMesh);
  }

  if (config.accessories['bottle-cages']) {
    const dtPos = new THREE.Vector3().lerpVectors(bb, headBottom, 0.42);
    const bottle = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.034, 0.034, 0.18, 16)),
      track(new THREE.MeshStandardMaterial({ color: '#e5eae7', roughness: 0.4 })),
    );
    bottle.position
      .copy(dtPos)
      .add(new THREE.Vector3(-0.025, config.accessories['frame-bag'] ? -0.048 : 0.048, 0));
    bottle.quaternion.setFromUnitVectors(
      UP,
      new THREE.Vector3().subVectors(headBottom, bb).normalize(),
    );
    bottle.castShadow = true;
    group.add(bottle);
  }

  if (config.accessories.lights) {
    const headLight = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.016, 0.02, 0.048, 14)),
      chromeMat,
    );
    headLight.rotation.z = Math.PI / 2;
    headLight.position.set(forkCrown.x + 0.045, forkCrown.y + 0.01, 0);
    group.add(headLight);

    const tailLight = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.018, 0.032, 0.018)),
      track(
        new THREE.MeshStandardMaterial({
          color: '#e03a2d',
          emissive: '#e03a2d',
          emissiveIntensity: 0.7,
        }),
      ),
    );
    tailLight.position.set(seatTubeTop.x - 0.024, seatTubeTop.y + 0.035, 0);
    group.add(tailLight);
  }

  return group;
}
