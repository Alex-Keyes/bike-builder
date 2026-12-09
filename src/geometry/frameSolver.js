// Single source of truth for frame geometry. Used by the app (via bikeGeometry.ts)
// and by the Node pipeline (build_frame_glb.mjs, fit_frame.mjs).
//
// Coordinates: millimetres, origin at the bottom bracket, +x toward the front
// wheel, +y up. Both axles sit at y = bbDrop.
//
// Input modes, in order of preference:
//   'stack-reach'  stackMm + reachMm from a geometry chart (most reliable)
//   'ett-fork'     effectiveTopTubeMm + forkAxleToCrownMm (charts without stack/reach)
//   'legacy'       topTubeLengthMm measured from the seat cluster + topTubeSlopeMm

const DEG = Math.PI / 180;
const LEGACY_LOWER_HEADSET_MM = 22;
const DEFAULT_LOWER_HEADSET_MM = 12;

export function solveFrame(g) {
  const drop = g.bbDropMm ?? 70;
  const cs = g.chainstayMm ?? 420;
  const sta = (g.seatTubeAngleDeg ?? 73.5) * DEG;
  const hta = (g.headTubeAngleDeg ?? 72.5) * DEG;
  const stLen = g.seatTubeLengthMm ?? 520;
  const htLen = g.headTubeLengthMm ?? 140;
  const rake = g.forkRakeMm ?? 45;
  const ac = g.forkAxleToCrownMm;

  const onSeatTube = (d) => ({ x: -d * Math.cos(sta), y: d * Math.sin(sta) });
  const downSteerer = (p, d) => ({ x: p.x + d * Math.cos(hta), y: p.y - d * Math.sin(hta) });

  const bb = { x: 0, y: 0 };
  const rearAxle = { x: -Math.sqrt(Math.max(10000, cs * cs - drop * drop)), y: drop };
  const seatTubeTop = onSeatTube(stLen);
  const seatCluster = onSeatTube(stLen - 22);
  const seatstayJoin = onSeatTube(stLen - (g.droppedSeatstays ? 72 : 24));
  const stepThroughMid = onSeatTube(165);

  let mode;
  let headTop;
  let lowerHeadset = DEFAULT_LOWER_HEADSET_MM;
  const forkLenAlong = ac ? Math.sqrt(Math.max(1, ac * ac - rake * rake)) : null;

  if (g.stackMm && g.reachMm) {
    mode = 'stack-reach';
    headTop = { x: g.reachMm, y: g.stackMm };
    if (forkLenAlong) {
      // Pick the lower-headset stack that makes the published fork length land the axle at y = drop.
      const hbY = g.stackMm - htLen * Math.sin(hta);
      const crownY = drop + forkLenAlong * Math.sin(hta) - rake * Math.cos(hta);
      lowerHeadset = Math.max(0, Math.min(30, (hbY - crownY) / Math.sin(hta)));
    }
  } else if (g.effectiveTopTubeMm && forkLenAlong) {
    mode = 'ett-fork';
    const crownY = drop + forkLenAlong * Math.sin(hta) - rake * Math.cos(hta);
    const stack = crownY + (lowerHeadset + htLen) * Math.sin(hta);
    headTop = { x: g.effectiveTopTubeMm - stack / Math.tan(sta), y: stack };
  } else {
    mode = 'legacy';
    lowerHeadset = LEGACY_LOWER_HEADSET_MM;
    headTop = {
      x: seatCluster.x + (g.topTubeLengthMm ?? 555),
      y: g.stepThrough ? seatCluster.y + 55 : seatCluster.y + (g.topTubeSlopeMm ?? 45),
    };
  }

  const headBottom = downSteerer(headTop, htLen);
  const forkCrown = downSteerer(headBottom, lowerHeadset);
  const along = (forkCrown.y - drop + rake * Math.cos(hta)) / Math.sin(hta);
  const frontAxle = {
    x: forkCrown.x + along * Math.cos(hta) + rake * Math.sin(hta),
    y: drop,
  };

  const wheelbaseMm = frontAxle.x - rearAxle.x;
  return {
    mode,
    nodes: {
      bb,
      rearAxle,
      frontAxle,
      seatTubeTop,
      seatCluster,
      seatstayJoin,
      stepThroughMid,
      headTop,
      headBottom,
      forkCrown,
    },
    seatTubeAngleRad: sta,
    headTubeAngleRad: hta,
    stackMm: headTop.y,
    reachMm: headTop.x,
    wheelbaseMm,
    // Positive when the solved wheelbase is longer than the published one.
    wheelbaseErrorMm: g.wheelbaseMm ? wheelbaseMm - g.wheelbaseMm : null,
  };
}

// Normalises the many spellings a crawled geometry row can arrive in.
export function normaliseChartRow(row) {
  const pick = (...keys) => {
    for (const k of keys) if (row[k] != null) return Number(row[k]);
    return undefined;
  };
  return {
    stackMm: pick('stackMm', 'stack'),
    reachMm: pick('reachMm', 'reach'),
    headTubeAngleDeg: pick('headTubeAngleDeg', 'head_tube_angle', 'head_tube_angle_deg'),
    seatTubeAngleDeg: pick('seatTubeAngleDeg', 'seat_tube_angle', 'seat_tube_angle_deg'),
    bbDropMm: pick('bbDropMm', 'bb_drop'),
    chainstayMm: pick('chainstayMm', 'chainstay_length', 'chainstay_mm'),
    wheelbaseMm: pick('wheelbaseMm', 'wheelbase'),
    effectiveTopTubeMm: pick('effectiveTopTubeMm', 'effective_top_tube_length', 'effective_top_tube_mm'),
    headTubeLengthMm: pick('headTubeLengthMm', 'head_tube_length', 'head_tube_length_mm'),
    seatTubeLengthMm: pick('seatTubeLengthMm', 'seat_tube_length', 'seat_tube_length_mm'),
    forkRakeMm: pick('forkRakeMm', 'fork_rake_offset', 'fork_rake_offset_mm'),
    forkAxleToCrownMm: pick('forkAxleToCrownMm', 'fork_length_axle_to_crown', 'fork_length_axle_to_crown_mm'),
  };
}
