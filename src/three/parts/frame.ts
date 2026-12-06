import * as THREE from 'three';
import {
  addCurveTube,
  addTube,
  createBrandDecalTexture,
  getContrastDecalColor,
  UP,
  type PartBuildContext,
} from './common';

export function buildFramePart(ctx: PartBuildContext): THREE.Group {
  const { config, geo, spec, sockets, mats, track } = ctx;
  const {
    bb,
    seatCluster,
    seatTubeTop,
    seatstayJoin,
    headTop,
    headBottom,
    rearAxle,
    stepThroughMid,
  } = sockets;
  const { frameMat, secondaryMat, stemMat } = mats;

  const group = new THREE.Group();
  group.name = 'Part_Frame';

  const mainR = geo.tubeThickness.main / 2 / 1000;
  const dtR = geo.tubeThickness.downTube / 2 / 1000;
  const stayR = geo.tubeThickness.stays / 2 / 1000;

  // Seat tube, Down tube, Head tube
  const stMesh = addTube(
    group,
    bb,
    seatTubeTop,
    geo.aeroProfile ? mainR * 1.15 : mainR,
    geo.aeroProfile ? mainR * 1.25 : mainR * 1.04,
    secondaryMat,
  );
  const dtMesh = addTube(
    group,
    bb,
    headBottom,
    geo.aeroProfile ? dtR * 1.32 : dtR,
    geo.aeroProfile ? dtR * 1.18 : dtR * 1.06,
    frameMat,
  );
  addTube(group, headTop, headBottom, dtR * 1.12, dtR * 1.16, frameMat);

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
      group.add(dropPlate);
    }
  }

  // Brand decal sleeves
  const decalColor = getContrastDecalColor(mats.primaryHex, spec.decalColor);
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
  group.add(decalSleeve);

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
    group.add(stSleeve);
  }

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
    group.add(ttSleeve);
  }

  // Top tube (standard or step-through)
  if (geo.stepThrough) {
    const midCurve = new THREE.Vector3()
      .lerpVectors(ttFrontPos, stepThroughMid, 0.55)
      .add(new THREE.Vector3(0, -0.045, 0));
    addCurveTube(group, [ttFrontPos, midCurve, stepThroughMid], mainR * 0.9, frameMat);
  } else {
    addTube(group, seatCluster, ttFrontPos, mainR * 0.94, mainR * 0.94, frameMat);
  }

  // Rear triangle
  const rearHalfW = 0.068;
  const bbHalfW = 0.032;
  const tripleTarget = new THREE.Vector3().lerpVectors(seatCluster, ttFrontPos, 0.16);

  for (const side of [-1, 1]) {
    const dropout = new THREE.Vector3(rearAxle.x, rearAxle.y, side * rearHalfW);
    const bbSide = new THREE.Vector3(bb.x, bb.y, side * bbHalfW);
    const csMid = new THREE.Vector3().lerpVectors(bbSide, dropout, 0.35);
    csMid.z = side * (bbHalfW + 0.02);
    addCurveTube(group, [bbSide, csMid, dropout], stayR * 1.05, secondaryMat, 12, 10);

    const ssTop = geo.tripleTriangle
      ? new THREE.Vector3(tripleTarget.x, tripleTarget.y, side * (mainR * 0.8))
      : new THREE.Vector3(seatstayJoin.x, seatstayJoin.y, side * (mainR * 0.85));
    addTube(group, dropout, ssTop, stayR * 0.85, stayR * 0.95, secondaryMat, 10);
  }

  // BB shell & headset cups
  const bbShell = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.022, 0.022, 0.072, 20)),
    secondaryMat,
  );
  bbShell.position.copy(bb);
  bbShell.rotation.x = Math.PI / 2;
  bbShell.castShadow = true;
  group.add(bbShell);

  const headDir = new THREE.Vector3().subVectors(headTop, headBottom).normalize();
  for (const pt of [headTop, headBottom]) {
    const cup = new THREE.Mesh(
      track(new THREE.CylinderGeometry(dtR * 1.24, dtR * 1.24, 0.014, 18)),
      stemMat,
    );
    cup.position.copy(pt);
    cup.quaternion.setFromUnitVectors(UP, headDir);
    group.add(cup);
  }

  return group;
}
