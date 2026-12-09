export interface SolverPoint {
  x: number;
  y: number;
}

export interface FrameSolverInput {
  bbDropMm?: number;
  chainstayMm?: number;
  seatTubeLengthMm?: number;
  seatTubeAngleDeg?: number;
  headTubeAngleDeg?: number;
  headTubeLengthMm?: number;
  forkRakeMm?: number;
  forkAxleToCrownMm?: number;
  stackMm?: number;
  reachMm?: number;
  effectiveTopTubeMm?: number;
  wheelbaseMm?: number;
  topTubeLengthMm?: number;
  topTubeSlopeMm?: number;
  stepThrough?: boolean;
  droppedSeatstays?: boolean;
}

export type FrameNodeId =
  | 'bb'
  | 'rearAxle'
  | 'frontAxle'
  | 'seatTubeTop'
  | 'seatCluster'
  | 'seatstayJoin'
  | 'stepThroughMid'
  | 'headTop'
  | 'headBottom'
  | 'forkCrown';

export interface SolvedFrame {
  mode: 'stack-reach' | 'ett-fork' | 'legacy';
  nodes: Record<FrameNodeId, SolverPoint>;
  seatTubeAngleRad: number;
  headTubeAngleRad: number;
  stackMm: number;
  reachMm: number;
  wheelbaseMm: number;
  wheelbaseErrorMm: number | null;
}

export function solveFrame(g: FrameSolverInput): SolvedFrame;
export function normaliseChartRow(row: Record<string, unknown>): FrameSolverInput;
