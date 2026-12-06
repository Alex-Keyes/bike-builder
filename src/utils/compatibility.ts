import { getFrameSpec } from '../data/frames';
import type { BikeConfig } from '../types';

export interface CompatibilityIssue {
  id: string;
  severity: 'ok' | 'warn' | 'bad';
  title: string;
  detail: string;
}

export function checkBuildCompatibility(config: BikeConfig): CompatibilityIssue[] {
  const frame = getFrameSpec(config.frameModelId, config.archetype);
  const issues: CompatibilityIssue[] = [];

  // 1. Tire clearance (+ fender clearance)
  const effectiveMaxTire = config.accessories.fenders ? frame.maxTireMm - 4 : frame.maxTireMm;
  if (config.tireWidthMm > effectiveMaxTire) {
    issues.push({
      id: 'tire-clearance',
      severity: 'bad',
      title: `Tire Clearance (${config.tireWidthMm}mm > ${effectiveMaxTire}mm max)`,
      detail: config.accessories.fenders
        ? `${frame.brand} ${frame.model} clears ${frame.maxTireMm}mm bare, or ~${effectiveMaxTire}mm with full fenders.`
        : `${frame.brand} ${frame.model} maxes out at ${frame.maxTireMm}mm tires.`,
    });
  } else {
    issues.push({
      id: 'tire-clearance',
      severity: 'ok',
      title: `Tire Clearance OK (${config.tireWidthMm}mm / ${effectiveMaxTire}mm max)`,
      detail: `Fits ${frame.wheelLabel} with ${effectiveMaxTire - config.tireWidthMm}mm to spare.`,
    });
  }

  // 2. Brakeless safety check
  if (config.brakes === 'brakeless' && config.drivetrain !== 'fixed') {
    issues.push({
      id: 'brakeless-drive',
      severity: 'bad',
      title: 'Brakeless requires Fixed-Gear',
      detail: 'Freewheel / geared drivetrains cannot slow the bike without brakes.',
    });
  }

  // 3. Brake mount compatibility
  if (config.brakes === 'disc' && (frame.archetype === 'xbike' || frame.archetype === 'track')) {
    issues.push({
      id: 'disc-mounts',
      severity: 'warn',
      title: 'Disc Brakes on Rim-Brake Frame',
      detail: `${frame.brand} ${frame.model} uses rim/canti posts — disc calipers require a disc-tab fork or frame weld-on.`,
    });
  } else if (config.brakes === 'canti-v' && frame.archetype === 'road') {
    issues.push({
      id: 'canti-road',
      severity: 'warn',
      title: 'Canti/V-Brake Posts Missing',
      detail: `${frame.brand} ${frame.model} is built for disc or road calipers, not MTB canti posts.`,
    });
  } else if (config.brakes !== 'brakeless') {
    issues.push({
      id: 'brakes-ok',
      severity: 'ok',
      title: 'Brake Mounts Compatible',
      detail: `Matches ${frame.brand} ${frame.model} frame & fork mounts.`,
    });
  }

  // 4. Stem & Fork Steerer standard
  if (config.stemStyle === 'quill' && config.forkStyle === 'carbon-blade') {
    issues.push({
      id: 'quill-carbon',
      severity: 'bad',
      title: 'Quill Stem vs. Threadless Carbon Fork',
      detail: '1" threaded quill stems only fit threaded steel forks — switch to Threadless Ahead.',
    });
  } else if (config.stemStyle === 'threadless' && frame.era.includes('199')) {
    issues.push({
      id: 'threadless-vintage',
      severity: 'warn',
      title: 'Threadless Stem on 90s Threaded Fork',
      detail: '90s frames typically use 1" or 1-1/8" threaded steerers (needs a quill-to-threadless adapter).',
    });
  }

  // 5. Fixed-gear chain tension on vertical-dropout frames
  if (config.drivetrain === 'fixed' && frame.archetype !== 'track') {
    issues.push({
      id: 'fixed-dropouts',
      severity: 'warn',
      title: 'Fixed-Gear on Vertical Dropouts',
      detail: 'Non-track frames lack horizontal track ends — requires an eccentric BB or ENO hub to tension the chain.',
    });
  }

  return issues;
}
