import { getFrameSpec } from '../data/frames';
import type { BikeConfig } from '../types';

export interface Point {
  x: number;
  y: number;
}

export interface ComputedBikeGeometry {
  // SVG coordinate frame: 1 unit = 1 mm, y increases downward, groundY = 1000
  groundY: number;
  wheelOuterR: number;
  rimOuterR: number;
  rimInnerR: number;
  tireWidth: number;
  rearAxle: Point;
  frontAxle: Point;
  bb: Point;
  seatCluster: Point; // top of seat tube where top tube meets
  seatTubeTop: Point; // slightly above cluster for collar
  seatstayJoin: Point; // dropped seatstays join lower on seat tube
  headBottom: Point; // lower head tube / fork crown interface
  headTop: Point; // upper head tube
  forkCrown: Point; // crown below lower headset
  steererTop: Point; // top of stem quill/spacers
  stemClamp: Point; // handlebar clamp center
  saddleCenter: Point; // center of saddle rail clamp
  wheelbaseMm: number;
  stackMm: number;
  reachMm: number;
  standoverMm: number;
  seatTubeAngleRad: number;
  headTubeAngleRad: number;
  tubeThickness: {
    main: number;
    downTube: number;
    stays: number;
    fork: number;
  };
  stepThrough: boolean;
  stepThroughMid: Point; // for city mixte/step-through tube
  tripleTriangle: boolean;
  aeroProfile: boolean;
}

const DEG = Math.PI / 180;

export function computeBikeGeometry(config: BikeConfig): ComputedBikeGeometry {
  const arch = getFrameSpec(config.frameModelId, config.archetype);
  const groundY = 980;

  const rimOuterR = arch.wheelIsoMm / 2;
  const tireWidth = config.tireWidthMm;
  const wheelOuterR = rimOuterR + tireWidth;

  // Rim depth by profile
  const rimDepthMap: Record<BikeConfig['rimProfile'], number> = {
    'box-vintage': 18,
    'mid-alloy': 26,
    'deep-carbon': 52,
    'touring-hd': 22,
    'track-deep': 38,
  };
  const rimDepth = rimDepthMap[config.rimProfile];
  const rimInnerR = rimOuterR - rimDepth;

  // Axle vertical position = groundY - wheelOuterR
  const axleY = groundY - wheelOuterR;

  // Bottom bracket drop below axle line
  const bbY = axleY + arch.bbDropMm;
  const rearAxleX = 460;
  const csHoriz = Math.sqrt(Math.max(10000, arch.chainstayMm ** 2 - arch.bbDropMm ** 2));
  const bbX = rearAxleX + csHoriz;

  const rearAxle: Point = { x: rearAxleX, y: axleY };
  const bb: Point = { x: bbX, y: bbY };

  // Seat tube goes up and back from BB at seatTubeAngleDeg
  const stRad = arch.seatTubeAngleDeg * DEG;
  const stLen = arch.seatTubeLengthMm;
  const seatTubeTop: Point = {
    x: bb.x - stLen * Math.cos(stRad),
    y: bb.y - stLen * Math.sin(stRad),
  };

  // Seat cluster (where top tube meets seat tube)
  const clusterOffset = 22;
  const seatCluster: Point = {
    x: bb.x - (stLen - clusterOffset) * Math.cos(stRad),
    y: bb.y - (stLen - clusterOffset) * Math.sin(stRad),
  };

  // Seatstay join (dropped for modern road/gravel, near cluster for classic/track/xbike)
  const stayDrop = arch.droppedSeatstays ? 72 : 24;
  const seatstayJoin: Point = {
    x: bb.x - (stLen - stayDrop) * Math.cos(stRad),
    y: bb.y - (stLen - stayDrop) * Math.sin(stRad),
  };

  // Head tube top from effective top tube + slope
  // For classic bikes, top tube rises slightly toward head tube (topTubeSlopeMm > 0 means lower y in SVG)
  const htRad = arch.headTubeAngleDeg * DEG;

  // Effective top tube horizontal distance from seat tube at head-top height
  // Let's place headTop directly using topTubeLengthMm and topTubeSlopeMm
  const ttHoriz = arch.topTubeLengthMm;
  const headTopY = arch.stepThrough
    ? seatCluster.y - 55 // tall comfortable head tube on city bike
    : seatCluster.y - arch.topTubeSlopeMm;
  const headTop: Point = {
    x: seatCluster.x + ttHoriz,
    y: headTopY,
  };

  // Head tube bottom follows headTubeAngleDeg down and forward (+x, +y)
  const htLen = arch.headTubeLengthMm;
  const headBottom: Point = {
    x: headTop.x + htLen * Math.cos(htRad),
    y: headTop.y + htLen * Math.sin(htRad),
  };

  // Fork crown just below lower headset cup
  const forkCrown: Point = {
    x: headBottom.x + 22 * Math.cos(htRad),
    y: headBottom.y + 22 * Math.sin(htRad),
  };

  // Compute front axle X so that fork touches axleY along steerer line + perpendicular rake!
  // Steerer line from headBottom goes down-right with direction (cos(htRad), sin(htRad)).
  // Perpendicular forward (rake) vector is (+sin(htRad), -cos(htRad)).
  // Wait: let's solve exact intersection with y = axleY:
  // forkCrown.y + L * sin(htRad) - rake * cos(htRad) = axleY
  const rake = arch.forkRakeMm;
  const forkAlongSteerer = (axleY - forkCrown.y + rake * Math.cos(htRad)) / Math.sin(htRad);
  const frontAxle: Point = {
    x: forkCrown.x + forkAlongSteerer * Math.cos(htRad) + rake * Math.sin(htRad),
    y: axleY,
  };

  // Stem & Steerer geometry
  const steererExtension =
    config.stemStyle === 'high-rise' ? 105 : config.stemStyle === 'quill' ? 76 : 44;
  const steererTop: Point = {
    x: headTop.x - steererExtension * Math.cos(htRad),
    y: headTop.y - steererExtension * Math.sin(htRad),
  };

  const stemLen =
    config.archetype === 'road' || config.archetype === 'track'
      ? 105
      : config.archetype === 'city'
        ? 75
        : 92;
  const stemRiseDeg =
    config.stemStyle === 'high-rise'
      ? 26
      : config.stemStyle === 'quill'
        ? 0
        : config.archetype === 'road' || config.archetype === 'track'
          ? -8
          : 6;
  const stemClamp: Point = {
    x: steererTop.x + stemLen * Math.cos(stemRiseDeg * DEG),
    y: steererTop.y - stemLen * Math.sin(stemRiseDeg * DEG),
  };

  // Saddle height above seat tube top
  const postExtension =
    config.archetype === 'city'
      ? 115
      : config.archetype === 'track' || config.archetype === 'road'
        ? 165
        : 145;
  const saddleCenter: Point = {
    x: seatTubeTop.x - postExtension * Math.cos(stRad) - 10,
    y: seatTubeTop.y - postExtension * Math.sin(stRad),
  };

  // Step-through mid point (gracefully curving down toward BB/lower seat tube)
  const stepThroughMid: Point = {
    x: bb.x - 165 * Math.cos(stRad),
    y: bb.y - 165 * Math.sin(stRad),
  };

  // Tube thickness varies cleanly by material + aero profile!
  const baseThick =
    config.frameMaterial === 'steel'
      ? { main: 24, downTube: 28, stays: 13, fork: 20 }
      : config.frameMaterial === 'titanium'
        ? { main: 27, downTube: 32, stays: 15, fork: 22 }
        : config.frameMaterial === 'aluminum'
          ? { main: 32, downTube: 40, stays: 17, fork: 26 }
          : { main: 35, downTube: 46, stays: 15, fork: 30 };
  const tubeThickness = arch.aeroProfile
    ? {
        main: baseThick.main + 2,
        downTube: baseThick.downTube + 10,
        stays: baseThick.stays - 1,
        fork: baseThick.fork + 5,
      }
    : baseThick;

  const wheelbaseMm = Math.round(frontAxle.x - rearAxle.x);
  const stackMm = Math.round(bb.y - headTop.y);
  const reachMm = Math.round(headTop.x - bb.x);
  const midTopY = arch.stepThrough
    ? (headTop.y + stepThroughMid.y) / 2 + 40
    : (seatCluster.y + headTop.y) / 2;
  const standoverMm = Math.round(groundY - midTopY);

  return {
    groundY,
    wheelOuterR,
    rimOuterR,
    rimInnerR,
    tireWidth,
    rearAxle,
    frontAxle,
    bb,
    seatCluster,
    seatTubeTop,
    seatstayJoin,
    headBottom,
    headTop,
    forkCrown,
    steererTop,
    stemClamp,
    saddleCenter,
    wheelbaseMm,
    stackMm,
    reachMm,
    standoverMm,
    seatTubeAngleRad: stRad,
    headTubeAngleRad: htRad,
    tubeThickness,
    stepThrough: Boolean(arch.stepThrough),
    stepThroughMid,
    tripleTriangle: Boolean(arch.tripleTriangle),
    aeroProfile: Boolean(arch.aeroProfile),
  };
}
