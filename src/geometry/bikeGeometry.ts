import { getFrameSpec } from '../data/frames';
import type { BikeConfig } from '../types';
import { solveFrame, type FrameNodeId, type SolverPoint } from './frameSolver.js';

export type FrameNodeOverride = Partial<Record<FrameNodeId, SolverPoint>>;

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

export function computeBikeGeometry(
  config: BikeConfig,
  nodeOverride?: FrameNodeOverride,
): ComputedBikeGeometry {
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
  const rearAxleX = 460;

  // All frame nodes come from the shared solver (mm, BB origin, y up), optionally
  // replaced by photo-fitted nodes, then mapped into the SVG frame.
  const solved = solveFrame(arch);
  const n = { ...solved.nodes, ...(nodeOverride ?? {}) };
  const toSvg = (p: SolverPoint): Point => ({
    x: rearAxleX + (p.x - n.rearAxle.x),
    y: axleY - (p.y - n.rearAxle.y),
  });

  const rearAxle = toSvg(n.rearAxle);
  const frontAxle: Point = { x: toSvg(n.frontAxle).x, y: axleY };
  const bb = toSvg(n.bb);
  const seatTubeTop = toSvg(n.seatTubeTop);
  const seatCluster = toSvg(n.seatCluster);
  const seatstayJoin = toSvg(n.seatstayJoin);
  const headTop = toSvg(n.headTop);
  const headBottom = toSvg(n.headBottom);
  const forkCrown = toSvg(n.forkCrown);
  const stRad = Math.atan2(n.seatTubeTop.y - n.bb.y, n.bb.x - n.seatTubeTop.x);
  const htRad = Math.atan2(n.headTop.y - n.headBottom.y, n.headBottom.x - n.headTop.x);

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

  const stepThroughMid = toSvg(n.stepThroughMid);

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
