import {
  ACCESSORIES,
  BRAKES,
  BUILD_TIERS,
  DRIVETRAINS,
  FORK_STYLES,
  FRAME_MATERIALS,
  HANDLEBARS,
  PEDALS,
  RIM_PROFILES,
  SADDLES,
  SEATPOSTS,
  STEMS,
  TIRE_TREADS,
} from '../data/catalog';
import { getFrameSpec } from '../data/frames';
import type { AccessoryId, BikeConfig, CostLineId, CostLineItem } from '../types';

function roundPrice(val: number): number {
  if (val <= 0) return 0;
  return Math.round(val / 5) * 5;
}

export function computeBuildEstimate(config: BikeConfig): {
  lines: CostLineItem[];
  totalCost: number;
  ownedSavings: number;
  totalWeightG: number;
  tierMultiplier: number;
} {
  const arch = getFrameSpec(config.frameModelId, config.archetype);
  const material = FRAME_MATERIALS.find((m) => m.id === config.frameMaterial) ?? FRAME_MATERIALS[0];
  const fork = FORK_STYLES.find((f) => f.id === config.forkStyle) ?? FORK_STYLES[0];
  const rim = RIM_PROFILES.find((r) => r.id === config.rimProfile) ?? RIM_PROFILES[0];
  const tire = TIRE_TREADS.find((t) => t.id === config.tireTread) ?? TIRE_TREADS[0];
  const bar = HANDLEBARS.find((h) => h.id === config.handlebar) ?? HANDLEBARS[0];
  const stem = STEMS.find((s) => s.id === config.stemStyle) ?? STEMS[0];
  const saddle = SADDLES.find((s) => s.id === config.saddleStyle) ?? SADDLES[0];
  const seatpost = SEATPOSTS.find((s) => s.id === config.seatpostStyle) ?? SEATPOSTS[0];
  const drive = DRIVETRAINS.find((d) => d.id === config.drivetrain) ?? DRIVETRAINS[0];
  const brake = BRAKES.find((b) => b.id === config.brakes) ?? BRAKES[0];
  const pedal = PEDALS.find((p) => p.id === config.pedals) ?? PEDALS[0];
  const tier = BUILD_TIERS.find((t) => t.id === config.tier) ?? BUILD_TIERS[2];

  const m = tier.multiplier;

  const paintUpcharge = config.paintFinish === 'fade' ? 140 : config.paintFinish === 'metallic' ? 75 : 0;
  const rawFramePrice = arch.baseFramePrice * (material.multiplier ?? 1) + paintUpcharge;
  const rawFrameWeight = Math.max(820, arch.baseFrameWeightG + material.weightG);

  const tireWidthWeightBonus = Math.round((config.tireWidthMm - 28) * 14);
  const rawTireWeight = Math.max(440, tire.weightG + tireWidthWeightBonus);
  const rawTirePrice = tire.price + (config.sidewall === 'tanwall' || config.sidewall === 'whitewall' ? 15 : 0);

  const rawLines: Array<{
    id: CostLineId;
    category: string;
    label: string;
    tab: CostLineItem['tab'];
    basePrice: number;
    weightG: number;
  }> = [
    {
      id: 'frame',
      category: 'Frame',
      label: `${arch.brand} ${arch.model} · ${material.name.split(' ')[1] ?? material.name}`,
      tab: 'frame',
      basePrice: rawFramePrice,
      weightG: rawFrameWeight,
    },
    {
      id: 'fork',
      category: 'Fork',
      label: fork.name,
      tab: 'frame',
      basePrice: fork.price,
      weightG: fork.weightG,
    },
    {
      id: 'wheels',
      category: 'Wheelset',
      label: `${rim.name} (${arch.wheelLabel.split(' ')[0]})`,
      tab: 'wheels',
      basePrice: rim.price,
      weightG: rim.weightG,
    },
    {
      id: 'tires',
      category: 'Tires & Tubes',
      label: `${config.tireWidthMm}mm ${tire.name.split(' ').slice(-1)[0]} (${config.sidewall})`,
      tab: 'wheels',
      basePrice: rawTirePrice,
      weightG: rawTireWeight,
    },
    {
      id: 'cockpit',
      category: 'Cockpit',
      label: `${bar.name} + ${stem.name}`,
      tab: 'cockpit',
      basePrice: bar.price + stem.price + 30, // + tape/grips
      weightG: bar.weightG + 190,
    },
    {
      id: 'saddle',
      category: 'Saddle & Post',
      label: `${saddle.name} + ${seatpost.name.split(' ')[0]} Post`,
      tab: 'cockpit',
      basePrice: saddle.price + seatpost.price,
      weightG: saddle.weightG + seatpost.weightG,
    },
    {
      id: 'drivetrain',
      category: 'Drivetrain',
      label: drive.name,
      tab: 'drive',
      basePrice: drive.price,
      weightG: drive.weightG,
    },
    {
      id: 'brakes',
      category: 'Brakes',
      label: brake.name,
      tab: 'drive',
      basePrice: brake.price,
      weightG: brake.weightG,
    },
    {
      id: 'pedals',
      category: 'Pedals',
      label: pedal.name,
      tab: 'drive',
      basePrice: pedal.price,
      weightG: pedal.weightG,
    },
  ];

  // Add selected accessories
  for (const acc of ACCESSORIES) {
    if (config.accessories[acc.id as AccessoryId]) {
      rawLines.push({
        id: acc.id,
        category: 'Extra',
        label: acc.name,
        tab: 'extras',
        basePrice: acc.price,
        weightG: acc.weightG,
      });
    }
  }

  let totalCost = 0;
  let ownedSavings = 0;
  let totalWeightG = 260; // headset + cables + hardware

  const lines: CostLineItem[] = rawLines.map((item) => {
    const estimatedPrice = roundPrice(item.basePrice * m);
    const isOwned = Boolean(config.ownedParts[item.id]);
    const override = config.priceOverrides[item.id];
    const isOverridden = override !== undefined && !Number.isNaN(override);
    const baseEffective = isOverridden ? Math.max(0, Math.round(override)) : estimatedPrice;
    const effectivePrice = isOwned ? 0 : baseEffective;

    totalCost += effectivePrice;
    if (isOwned) {
      ownedSavings += baseEffective;
    }
    totalWeightG += item.weightG;

    return {
      id: item.id,
      category: item.category,
      label: item.label,
      tab: item.tab,
      estimatedPrice,
      effectivePrice,
      weightG: item.weightG,
      isOwned,
      isOverridden,
    };
  });

  return {
    lines,
    totalCost,
    ownedSavings,
    totalWeightG,
    tierMultiplier: m,
  };
}

export function formatCurrency(amount: number): string {
  return `$${Math.round(amount).toLocaleString('en-US')}`;
}

export function formatWeight(grams: number): { kg: string; lbs: string } {
  const kg = grams / 1000;
  const lbs = kg * 2.20462;
  return {
    kg: `${kg.toFixed(1)} kg`,
    lbs: `${lbs.toFixed(1)} lb`,
  };
}

export function buildSpecMarkdown(config: BikeConfig): string {
  const arch = getFrameSpec(config.frameModelId, config.archetype);
  const tier = BUILD_TIERS.find((t) => t.id === config.tier) ?? BUILD_TIERS[2];
  const est = computeBuildEstimate(config);
  const wt = formatWeight(est.totalWeightG);
  const delta = config.budgetTarget - est.totalCost;
  const status =
    delta >= 0
      ? `Under budget by ${formatCurrency(delta)}`
      : `Over budget by ${formatCurrency(Math.abs(delta))}`;

  const rows = est.lines
    .map((l) => {
      const priceStr = l.isOwned
        ? '$0 (Owned)'
        : l.isOverridden
          ? `${formatCurrency(l.effectivePrice)} (custom)`
          : formatCurrency(l.effectivePrice);
      return `- **${l.category}**: ${l.label} — ${priceStr}`;
    })
    .join('\n');

  return [
    `# ${config.buildName || arch.name}`,
    `**Archetype:** ${arch.name} (${arch.wheelLabel}) | **Tier:** ${tier.name} | **Est. Weight:** ${wt.kg} (${wt.lbs})`,
    `**Total Build Cost:** ${formatCurrency(est.totalCost)} / Target ${formatCurrency(config.budgetTarget)} (${status})`,
    est.ownedSavings > 0 ? `**Parts-Bin Savings:** ${formatCurrency(est.ownedSavings)} already owned` : '',
    '',
    '## Component Breakdown',
    rows,
  ]
    .filter(Boolean)
    .join('\n');
}
