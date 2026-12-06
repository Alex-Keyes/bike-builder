import * as THREE from 'three';
import { UP, type PartBuildContext } from './common';

export function buildWheelPart(
  ctx: PartBuildContext,
  center: THREE.Vector3,
  isRear: boolean,
): THREE.Group {
  const { config, geo, mats, track } = ctx;
  const { rubberMat, sidewallMat, rimMat, chromeMat, darkMetalMat } = mats;

  const wg = new THREE.Group();
  wg.name = isRear ? 'Part_RearWheel' : 'Part_FrontWheel';
  wg.position.copy(center);

  const rimOuterR = geo.rimOuterR / 1000;
  const rimInnerR = geo.rimInnerR / 1000;
  const tireHalf = geo.tireWidth / 2 / 1000;
  const tireMajorR = rimOuterR + tireHalf * 0.92;
  const rimDepth = rimOuterR - rimInnerR;
  const rimMidR = (rimOuterR + rimInnerR) / 2;

  const tireMesh = new THREE.Mesh(
    track(new THREE.TorusGeometry(tireMajorR, tireHalf, 18, 52)),
    rubberMat,
  );
  tireMesh.castShadow = true;
  tireMesh.receiveShadow = true;
  wg.add(tireMesh);

  if (config.sidewall !== 'black') {
    const swMesh = new THREE.Mesh(
      track(new THREE.TorusGeometry(rimOuterR + tireHalf * 0.45, tireHalf * 0.54, 12, 48)),
      sidewallMat,
    );
    swMesh.scale.set(1, 1, 1.04);
    wg.add(swMesh);
  }

  const rimMesh = new THREE.Mesh(
    track(new THREE.TorusGeometry(rimMidR, Math.max(0.01, rimDepth * 0.52), 12, 52)),
    rimMat,
  );
  rimMesh.scale.set(1, 1, Math.min(1.0, (tireHalf * 0.85) / Math.max(0.01, rimDepth * 0.52)));
  rimMesh.castShadow = true;
  wg.add(rimMesh);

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

  if (config.brakes === 'disc') {
    const rotor = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.08, 0.08, 0.003, 28)),
      chromeMat,
    );
    rotor.rotation.x = Math.PI / 2;
    rotor.position.z = -(hubW * 0.42);
    wg.add(rotor);
  }

  if (isRear) {
    const isMulti = config.drivetrain === '1x' || config.drivetrain === '2x';
    const cogRadii = isMulti ? [0.056, 0.048, 0.041, 0.035, 0.029, 0.024] : [0.028];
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

  return wg;
}
