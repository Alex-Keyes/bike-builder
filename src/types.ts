export type BikeArchetypeId = 'xbike' | 'gravel' | 'road' | 'track' | 'city' | 'touring';
export type FrameMaterialId = 'steel' | 'aluminum' | 'carbon' | 'titanium';
export type PaintFinishId = 'gloss' | 'matte' | 'metallic' | 'raw' | 'fade' | 'marble' | 'splatter';
export type ForkStyleId = 'rigid-steel' | 'carbon-blade' | 'lugged' | 'suspension' | 'cargo-fork';
export type RimProfileId = 'box-vintage' | 'mid-alloy' | 'deep-carbon' | 'touring-hd' | 'track-deep';
export type MetalFinishId = 'silver' | 'black' | 'bronze';
export type TireTreadId = 'slick' | 'gravel' | 'knobby';
export type SidewallId = 'tanwall' | 'gumwall' | 'black' | 'whitewall';
export type HandlebarId = 'drop' | 'gravel-drop' | 'flat' | 'riser' | 'bullhorn' | 'alt-bar';
export type StemStyleId = 'quill' | 'threadless' | 'high-rise';
export type SaddleStyleId = 'race' | 'leather' | 'comfort' | 'cutout';
export type SeatpostStyleId = 'silver' | 'black' | 'dropper';
export type DrivetrainId = '1x' | '2x' | 'single-speed' | 'fixed';
export type BrakeTypeId = 'disc' | 'rim-caliper' | 'canti-v' | 'brakeless';
export type PedalTypeId = 'platform' | 'clipless' | 'track-cage';
export type AccessoryId =
  | 'front-rack'
  | 'basket'
  | 'rear-rack'
  | 'fenders'
  | 'frame-bag'
  | 'bottle-cages'
  | 'lights';

export type BuildTierId = 'used' | 'budget' | 'mid' | 'dream';

export type CostLineId =
  | 'frame'
  | 'fork'
  | 'wheels'
  | 'tires'
  | 'cockpit'
  | 'saddle'
  | 'drivetrain'
  | 'brakes'
  | 'pedals'
  | AccessoryId;

export type TabId = 'frame' | 'wheels' | 'cockpit' | 'drive' | 'extras' | 'budget';

export interface BikeConfig {
  buildName: string;
  archetype: BikeArchetypeId;
  frameModelId: string;
  frameMaterial: FrameMaterialId;
  frameColor: string;
  secondaryColor: string;
  paintFinish: PaintFinishId;
  forkStyle: ForkStyleId;
  rimProfile: RimProfileId;
  rimFinish: MetalFinishId;
  tireWidthMm: number;
  tireTread: TireTreadId;
  sidewall: SidewallId;
  handlebar: HandlebarId;
  barTapeColor: string;
  stemStyle: StemStyleId;
  saddleStyle: SaddleStyleId;
  saddleColor: string;
  seatpostStyle: SeatpostStyleId;
  drivetrain: DrivetrainId;
  crankFinish: MetalFinishId;
  brakes: BrakeTypeId;
  pedals: PedalTypeId;
  accessories: Record<AccessoryId, boolean>;
  frameBagColor: string;
  fenderFinish: 'silver' | 'black';
  tier: BuildTierId;
  budgetTarget: number;
  priceOverrides: Partial<Record<CostLineId, number>>;
  ownedParts: Partial<Record<CostLineId, boolean>>;
}

export interface ArchetypeSpec {
  id: BikeArchetypeId;
  name: string;
  shortName: string;
  tagline: string;
  era: string;
  wheelIsoMm: number; // 559 (26"), 584 (650b), 622 (700c)
  wheelLabel: string;
  defaultTireMm: number;
  minTireMm: number;
  maxTireMm: number;
  bbDropMm: number;
  chainstayMm: number;
  seatTubeLengthMm: number;
  seatTubeAngleDeg: number;
  topTubeLengthMm: number;
  topTubeSlopeMm: number; // positive = sloping down toward seat tube, negative = pursuit
  headTubeAngleDeg: number;
  headTubeLengthMm: number;
  forkRakeMm: number;
  forkAxleToCrownMm: number;
  // Geometry-chart values. When stack and reach are present the solver uses them
  // in preference to topTubeLengthMm / topTubeSlopeMm.
  stackMm?: number;
  reachMm?: number;
  effectiveTopTubeMm?: number;
  wheelbaseMm?: number;
  stepThrough?: boolean;
  droppedSeatstays?: boolean;
  tripleTriangle?: boolean;
  aeroProfile?: boolean;
  baseFramePrice: number;
  baseFrameWeightG: number;
  recommendedFork: ForkStyleId;
  recommendedRim: RimProfileId;
  recommendedBar: HandlebarId;
  recommendedStem: StemStyleId;
  recommendedDrive: DrivetrainId;
  recommendedBrakes: BrakeTypeId;
  recommendedTread: TireTreadId;
  recommendedSidewall: SidewallId;
  recommendedSaddle: SaddleStyleId;
}

export interface CatalogOption<T extends string = string> {
  id: T;
  name: string;
  subtitle: string;
  price: number; // Mid-range baseline USD
  weightG: number;
  multiplier?: number; // For frame material multiplier
}

export interface FrameTrimSpec {
  id: string;
  name: string;
  msrp: number;
  frameColor?: string;
  secondaryColor?: string;
  paintFinish?: PaintFinishId;
  frameMaterial?: FrameMaterialId;
  drivetrain?: DrivetrainId;
  rimProfile?: RimProfileId;
  brakes?: BrakeTypeId;
  handlebar?: HandlebarId;
  forkStyle?: ForkStyleId;
}

export interface BrandedFrameSpec extends Omit<ArchetypeSpec, 'id'> {
  id: string;
  archetype: BikeArchetypeId;
  brand: string;
  model: string;
  year: string;
  downTubeText: string;
  topTubeText: string;
  decalColor: string;
  defaultColor: string;
  defaultSecondary: string;
  defaultFinish: PaintFinishId;
  defaultMaterial: FrameMaterialId;
  trims?: FrameTrimSpec[];
}

export interface BuildPreset {
  id: string;
  name: string;
  priceBadge: string;
  tagline: string;
  config: Partial<BikeConfig>;
}

export interface CostLineItem {
  id: CostLineId;
  category: string;
  label: string;
  tab: TabId;
  estimatedPrice: number;
  effectivePrice: number;
  weightG: number;
  isOwned: boolean;
  isOverridden: boolean;
}
