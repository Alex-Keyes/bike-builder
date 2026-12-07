import React, { useMemo } from 'react';
import { SIDEWALLS } from '../data/catalog';
import { getFrameSpec } from '../data/frames';
import framePaths from '../data/framePaths.json';
import { computeBikeGeometry, type Point } from '../geometry/bikeGeometry';
import type { BikeConfig, TabId } from '../types';

interface BikeStageProps {
  config: BikeConfig;
  showGrid: boolean;
  isSpinning: boolean;
  svgRef: React.RefObject<SVGSVGElement | null>;
  onSelectPart: (tab: TabId) => void;
}

function adjustHex(hex: string, amount: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return hex;
  const num = parseInt(clean, 16);
  const r = Math.min(255, Math.max(0, ((num >> 16) & 0xff) + amount));
  const g = Math.min(255, Math.max(0, ((num >> 8) & 0xff) + amount));
  const b = Math.min(255, Math.max(0, (num & 0xff) + amount));
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

function lerpPoint(a: Point, b: Point, t: number): Point {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

function angleDeg(a: Point, b: Point): number {
  return (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
}

function describeArc(cx: number, cy: number, r: number, startDeg: number, endDeg: number): string {
  const rad = Math.PI / 180;
  const x1 = cx + r * Math.cos(startDeg * rad);
  const y1 = cy + r * Math.sin(startDeg * rad);
  const x2 = cx + r * Math.cos(endDeg * rad);
  const y2 = cy + r * Math.sin(endDeg * rad);
  const largeArc = Math.abs(endDeg - startDeg) > 180 ? 1 : 0;
  const sweep = endDeg > startDeg ? 1 : 0;
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r.toFixed(1)} ${r.toFixed(1)} 0 ${largeArc} ${sweep} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}

function buildGearPath(cx: number, cy: number, outerR: number, teeth: number): string {
  const innerR = outerR - 6.5;
  const step = (Math.PI * 2) / teeth;
  let d = '';
  for (let i = 0; i < teeth; i++) {
    const a0 = i * step;
    const a1 = a0 + step * 0.35;
    const a2 = a0 + step * 0.55;
    const a3 = a0 + step * 0.9;
    const p0x = cx + innerR * Math.cos(a0);
    const p0y = cy + innerR * Math.sin(a0);
    const p1x = cx + outerR * Math.cos(a1);
    const p1y = cy + outerR * Math.sin(a1);
    const p2x = cx + outerR * Math.cos(a2);
    const p2y = cy + outerR * Math.sin(a2);
    const p3x = cx + innerR * Math.cos(a3);
    const p3y = cy + innerR * Math.sin(a3);
    d +=
      (i === 0 ? `M ${p0x.toFixed(1)} ${p0y.toFixed(1)}` : ` L ${p0x.toFixed(1)} ${p0y.toFixed(1)}`) +
      ` L ${p1x.toFixed(1)} ${p1y.toFixed(1)} L ${p2x.toFixed(1)} ${p2y.toFixed(1)} L ${p3x.toFixed(1)} ${p3y.toFixed(1)}`;
  }
  return `${d} Z`;
}

export const BikeStage: React.FC<BikeStageProps> = ({
  config,
  showGrid,
  isSpinning,
  svgRef,
  onSelectPart,
}) => {
  const geo = useMemo(() => computeBikeGeometry(config), [config]);
  const arch = getFrameSpec(config.frameModelId, config.archetype);

  const metalPalette = useMemo(() => {
    const map = {
      silver: { base: '#cfd6dc', hi: '#f2f5f7', lo: '#7d8790', spoke: '#c5ccd2' },
      black: { base: '#25292d', hi: '#4e555c', lo: '#121517', spoke: '#586068' },
      bronze: { base: '#9e7a54', hi: '#cfa97c', lo: '#5e452b', spoke: '#8c7760' },
    };
    return {
      rim: map[config.rimFinish],
      crank: map[config.crankFinish],
      post:
        config.seatpostStyle === 'silver'
          ? map.silver
          : config.seatpostStyle === 'black'
            ? map.black
            : { base: '#24282c', hi: '#545b62', lo: '#121517', spoke: '#545b62' },
      stem: config.stemStyle === 'quill' ? map.silver : config.rimFinish === 'silver' ? map.silver : map.black,
    };
  }, [config.rimFinish, config.crankFinish, config.seatpostStyle, config.stemStyle]);

  const sidewallHex = SIDEWALLS.find((s) => s.id === config.sidewall)?.hex ?? '#c89e69';

  const framePaint = useMemo(() => {
    if (config.paintFinish === 'raw') {
      const isTi = config.frameMaterial === 'titanium';
      return {
        primary: isTi ? '#9fa6ab' : '#858d93',
        light: isTi ? '#d5dce0' : '#bcc4ca',
        dark: isTi ? '#5e656b' : '#4a5258',
        secondary: isTi ? '#7e868c' : '#687076',
        highlightOpacity: 0.42,
      };
    }
    const base = config.frameColor;
    const isMatte = config.paintFinish === 'matte';
    const isMetallic = config.paintFinish === 'metallic';
    return {
      primary: base,
      light: adjustHex(base, isMetallic ? 68 : isMatte ? 22 : 46),
      dark: adjustHex(base, isMetallic ? -54 : -38),
      secondary: config.secondaryColor,
      highlightOpacity: isMatte ? 0.1 : isMetallic ? 0.45 : 0.3,
    };
  }, [config.frameColor, config.secondaryColor, config.paintFinish, config.frameMaterial]);

  // Dynamic viewBox centered neatly around the bike
  const minX = geo.rearAxle.x - geo.wheelOuterR - 125;
  const maxX = geo.frontAxle.x + geo.wheelOuterR + 135;
  const vbWidth = maxX - minX;
  const vbHeight = 1130;
  const vbY = -75;

  const spokeCount =
    config.rimProfile === 'deep-carbon' ? 20 : config.rimProfile === 'touring-hd' ? 32 : 24;

  const chainringRadius =
    config.drivetrain === 'fixed'
      ? 98
      : config.drivetrain === '2x'
        ? 92
        : config.drivetrain === 'single-speed'
          ? 84
          : 78;
  const chainringTeeth =
    config.drivetrain === 'fixed' ? 44 : config.drivetrain === '2x' ? 42 : 36;
  const rearCogRadius =
    config.drivetrain === '1x' ? 56 : config.drivetrain === '2x' ? 44 : 26;

  const isMultiSpeed = config.drivetrain === '1x' || config.drivetrain === '2x';
  const showMachinedBrakeTrack = config.brakes === 'rim-caliper' || config.brakes === 'canti-v';

  // Helper to render one wheel
  const renderWheel = (center: Point, isRear: boolean) => {
    const { wheelOuterR, rimOuterR, rimInnerR, tireWidth } = geo;
    const sidewallR = rimOuterR + tireWidth * 0.44;
    const hubR = config.rimProfile === 'track-deep' ? 28 : 22;
    const rotorR = 80;

    // Spokes
    const spokes: React.ReactNode[] = [];
    for (let i = 0; i < spokeCount; i++) {
      const a = (i / spokeCount) * Math.PI * 2;
      const tangentOffset = (i % 2 === 0 ? 1 : -1) * 0.34;
      const x1 = center.x + (hubR - 4) * Math.cos(a + tangentOffset);
      const y1 = center.y + (hubR - 4) * Math.sin(a + tangentOffset);
      const x2 = center.x + (rimInnerR + 2) * Math.cos(a);
      const y2 = center.y + (rimInnerR + 2) * Math.sin(a);
      spokes.push(
        <line
          key={i}
          x1={x1}
          y1={y1}
          x2={x2}
          y2={y2}
          stroke={metalPalette.rim.spoke}
          strokeWidth={2.2}
          strokeOpacity={0.78}
        />,
      );
    }

    // Tire tread knobs
    const knobCount = config.tireTread === 'knobby' ? 56 : config.tireTread === 'gravel' ? 84 : 0;
    const knobLen = config.tireTread === 'knobby' ? 8.5 : 4.2;

    return (
      <g
        className="svg-interactive"
        onClick={() => onSelectPart('wheels')}
        style={{ cursor: 'pointer' }}
      >
        {/* Ground contact shadow */}
        <ellipse
          cx={center.x}
          cy={geo.groundY + 6}
          rx={wheelOuterR * 0.56}
          ry={14}
          fill="rgba(0,0,0,0.34)"
          filter="url(#softBlur)"
        />

        {/* Rotating wheel group */}
        <g
          className={isSpinning ? 'spin-wheel' : undefined}
          style={{ transformOrigin: `${center.x}px ${center.y}px` }}
        >
          {/* Knobby/gravel tread bumps */}
          {knobCount > 0 && (
            <circle
              cx={center.x}
              cy={center.y}
              r={wheelOuterR + knobLen * 0.35}
              fill="none"
              stroke="#191c1e"
              strokeWidth={knobLen}
              strokeDasharray={
                config.tireTread === 'knobby'
                  ? `${((2 * Math.PI * wheelOuterR) / knobCount) * 0.52} ${((2 * Math.PI * wheelOuterR) / knobCount) * 0.48}`
                  : `${((2 * Math.PI * wheelOuterR) / knobCount) * 0.4} ${((2 * Math.PI * wheelOuterR) / knobCount) * 0.6}`
              }
            />
          )}

          {/* Outer Tire Tread */}
          <circle
            cx={center.x}
            cy={center.y}
            r={rimOuterR + tireWidth * 0.5}
            fill="none"
            stroke="#1e2224"
            strokeWidth={tireWidth}
          />

          {/* Subtle Tire Casing Highlight */}
          <circle
            cx={center.x}
            cy={center.y}
            r={wheelOuterR - 5}
            fill="none"
            stroke="rgba(255,255,255,0.08)"
            strokeWidth={3}
          />

          {/* Tire Sidewall Band */}
          {config.sidewall !== 'black' && (
            <circle
              cx={center.x}
              cy={center.y}
              r={sidewallR}
              fill="none"
              stroke={sidewallHex}
              strokeWidth={tireWidth * 0.48}
              strokeOpacity={0.94}
            />
          )}

          {/* Spokes */}
          <g>{spokes}</g>

          {/* Rim Body */}
          <circle
            cx={center.x}
            cy={center.y}
            r={(rimOuterR + rimInnerR) / 2}
            fill="none"
            stroke={metalPalette.rim.base}
            strokeWidth={rimOuterR - rimInnerR}
          />
          {/* Rim Inner Specular Edge */}
          <circle
            cx={center.x}
            cy={center.y}
            r={rimInnerR + 2}
            fill="none"
            stroke={metalPalette.rim.hi}
            strokeWidth={2.5}
            strokeOpacity={0.55}
          />
          {/* Machined Silver Braking Track for Rim/Canti Brakes */}
          {showMachinedBrakeTrack && (
            <circle
              cx={center.x}
              cy={center.y}
              r={rimOuterR - 5}
              fill="none"
              stroke="#dce2e7"
              strokeWidth={7.5}
              strokeOpacity={0.85}
            />
          )}

          {/* Deep Carbon subtle decal ticks */}
          {config.rimProfile === 'deep-carbon' && (
            <>
              <path
                d={describeArc(center.x, center.y, (rimOuterR + rimInnerR) / 2, -26, 26)}
                fill="none"
                stroke="rgba(255,255,255,0.2)"
                strokeWidth={8}
                strokeLinecap="round"
              />
              <path
                d={describeArc(center.x, center.y, (rimOuterR + rimInnerR) / 2, 154, 206)}
                fill="none"
                stroke="rgba(255,255,255,0.2)"
                strokeWidth={8}
                strokeLinecap="round"
              />
            </>
          )}

          {/* Valve Stem */}
          <line
            x1={center.x}
            y1={center.y + rimInnerR}
            x2={center.x}
            y2={center.y + rimInnerR - 26}
            stroke="#c9a84c"
            strokeWidth={4.5}
            strokeLinecap="round"
          />

          {/* Disc Brake Rotor */}
          {config.brakes === 'disc' && (
            <g>
              <circle
                cx={center.x}
                cy={center.y}
                r={rotorR}
                fill="none"
                stroke="#b7c0c7"
                strokeWidth={13}
                strokeDasharray="18 7"
              />
              <circle
                cx={center.x}
                cy={center.y}
                r={rotorR - 2}
                fill="none"
                stroke="#d6dde2"
                strokeWidth={3.5}
              />
              {[0, 60, 120, 180, 240, 300].map((deg) => {
                const rRad = (deg * Math.PI) / 180;
                return (
                  <line
                    key={deg}
                    x1={center.x + 22 * Math.cos(rRad)}
                    y1={center.y + 22 * Math.sin(rRad)}
                    x2={center.x + (rotorR - 8) * Math.cos(rRad)}
                    y2={center.y + (rotorR - 8) * Math.sin(rRad)}
                    stroke="#8e98a1"
                    strokeWidth={6}
                  />
                );
              })}
            </g>
          )}

          {/* Rear Cassette / Single Cog */}
          {isRear && (
            <g>
              {isMultiSpeed ? (
                <>
                  <path
                    d={buildGearPath(center.x, center.y, rearCogRadius, 28)}
                    fill="#3a4046"
                    stroke="#6b747c"
                    strokeWidth={1.5}
                  />
                  <circle cx={center.x} cy={center.y} r={rearCogRadius * 0.78} fill="#7e8790" stroke="#2d3236" strokeWidth={2} />
                  <circle cx={center.x} cy={center.y} r={rearCogRadius * 0.58} fill="#adb5bd" stroke="#3c4248" strokeWidth={2} />
                  <circle cx={center.x} cy={center.y} r={rearCogRadius * 0.38} fill="#cfd6dc" stroke="#454c52" strokeWidth={2} />
                </>
              ) : (
                <path
                  d={buildGearPath(center.x, center.y, 29, 16)}
                  fill="#aeb7bf"
                  stroke="#535c63"
                  strokeWidth={2}
                />
              )}
            </g>
          )}

          {/* Hub Body */}
          <circle
            cx={center.x}
            cy={center.y}
            r={hubR}
            fill={metalPalette.rim.base}
            stroke={metalPalette.rim.lo}
            strokeWidth={3}
          />
          <circle cx={center.x} cy={center.y} r={10} fill="#181c1f" />
          <circle cx={center.x} cy={center.y} r={5} fill={metalPalette.rim.hi} />
        </g>
      </g>
    );
  };

  // Frame tube stroke fill
  const frameStroke =
    config.paintFinish === 'fade' ? 'url(#frameFadeGrad)' : 'url(#framePaintGrad)';

  // Fork rendering
  const renderFork = () => {
    const { forkCrown, frontAxle, headBottom, tubeThickness, headTubeAngleRad } = geo;
    const forkFill =
      config.forkStyle === 'carbon-blade'
        ? '#262b2f'
        : config.paintFinish === 'fade'
          ? config.frameColor
          : framePaint.primary;
    const forkHighlight =
      config.forkStyle === 'carbon-blade' ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.3)';

    if (config.forkStyle === 'suspension') {
      const upperEnd = lerpPoint(forkCrown, frontAxle, 0.42);
      const lowerStart = lerpPoint(forkCrown, frontAxle, 0.38);
      return (
        <g
          className="svg-interactive"
          onClick={() => onSelectPart('frame')}
          style={{ cursor: 'pointer' }}
        >
          {/* Crown */}
          <line
            x1={headBottom.x}
            y1={headBottom.y}
            x2={forkCrown.x}
            y2={forkCrown.y}
            stroke="#c5cdd4"
            strokeWidth={32}
            strokeLinecap="round"
          />
          {/* Chrome / gold stanchion */}
          <line
            x1={forkCrown.x}
            y1={forkCrown.y}
            x2={upperEnd.x}
            y2={upperEnd.y}
            stroke="#d4b36a"
            strokeWidth={22}
            strokeLinecap="round"
          />
          {/* Dust boot / seal */}
          <line
            x1={lerpPoint(forkCrown, frontAxle, 0.33).x}
            y1={lerpPoint(forkCrown, frontAxle, 0.33).y}
            x2={lerpPoint(forkCrown, frontAxle, 0.44).x}
            y2={lerpPoint(forkCrown, frontAxle, 0.44).y}
            stroke="#1e2225"
            strokeWidth={29}
            strokeLinecap="butt"
          />
          {/* Chunky lower slider */}
          <line
            x1={lowerStart.x}
            y1={lowerStart.y}
            x2={frontAxle.x}
            y2={frontAxle.y}
            stroke={framePaint.primary}
            strokeWidth={30}
            strokeLinecap="round"
          />
          <line
            x1={lowerStart.x}
            y1={lowerStart.y}
            x2={frontAxle.x}
            y2={frontAxle.y}
            stroke="rgba(255,255,255,0.26)"
            strokeWidth={6}
            strokeLinecap="round"
          />
        </g>
      );
    }

    const isCurved = config.forkStyle === 'lugged' || config.forkStyle === 'rigid-steel';
    const midStraight = lerpPoint(forkCrown, frontAxle, 0.65);
    const ctrlPt: Point = isCurved
      ? {
          x: midStraight.x - 16 * Math.sin(headTubeAngleRad),
          y: midStraight.y + 12 * Math.cos(headTubeAngleRad),
        }
      : lerpPoint(forkCrown, frontAxle, 0.5);

    const pathD = `M ${forkCrown.x} ${forkCrown.y} Q ${ctrlPt.x} ${ctrlPt.y} ${frontAxle.x} ${frontAxle.y}`;
    const width =
      config.forkStyle === 'carbon-blade'
        ? Math.max(28, tubeThickness.fork + 6)
        : config.forkStyle === 'cargo-fork'
          ? 25
          : tubeThickness.fork;

    return (
      <g
        className="svg-interactive"
        onClick={() => onSelectPart('frame')}
        style={{ cursor: 'pointer' }}
      >
        {/* Lugged chrome crown */}
        {config.forkStyle === 'lugged' && (
          <line
            x1={headBottom.x}
            y1={headBottom.y}
            x2={forkCrown.x}
            y2={forkCrown.y}
            stroke="#d8dfe5"
            strokeWidth={30}
            strokeLinecap="round"
          />
        )}
        {/* Shadow underside */}
        <path
          d={pathD}
          fill="none"
          stroke={adjustHex(forkFill, -32)}
          strokeWidth={width + 3}
          strokeLinecap="round"
        />
        {/* Main blade */}
        <path d={pathD} fill="none" stroke={forkFill} strokeWidth={width - 2} strokeLinecap="round" />
        {/* Specular highlight */}
        <path
          d={pathD}
          fill="none"
          stroke={forkHighlight}
          strokeWidth={4.5}
          strokeLinecap="round"
        />
        {/* Triple-pack cargo braze-ons */}
        {config.forkStyle === 'cargo-fork' &&
          [0.34, 0.5, 0.66].map((t) => {
            const p = lerpPoint(forkCrown, frontAxle, t);
            return (
              <circle
                key={t}
                cx={p.x + 8}
                cy={p.y - 3}
                r={5.5}
                fill="#d4dce2"
                stroke="#222629"
                strokeWidth={2}
              />
            );
          })}
      </g>
    );
  };

  // Frame rendering
  const renderFrame = () => {
    const {
      rearAxle,
      bb,
      seatCluster,
      seatTubeTop,
      seatstayJoin,
      headBottom,
      headTop,
      tubeThickness,
      stepThrough,
      stepThroughMid,
    } = geo;

    const dtAngle = angleDeg(headBottom, bb);
    const dtMid = lerpPoint(headBottom, bb, 0.46);
    const htAngle = angleDeg(headTop, headBottom);
    const htMid = lerpPoint(headTop, headBottom, 0.5);

    const drawTube = (a: Point, b: Point, w: number, key: string) => (
      <g key={key}>
        <line
          x1={a.x}
          y1={a.y}
          x2={b.x}
          y2={b.y}
          stroke={framePaint.dark}
          strokeWidth={w + 2.5}
          strokeLinecap="round"
        />
        <line
          x1={a.x}
          y1={a.y}
          x2={b.x}
          y2={b.y}
          stroke={frameStroke}
          strokeWidth={w - 1.5}
          strokeLinecap="round"
        />
        <line
          x1={a.x}
          y1={a.y}
          x2={b.x}
          y2={b.y}
          stroke="#ffffff"
          strokeOpacity={framePaint.highlightOpacity}
          strokeWidth={Math.max(2.5, w * 0.18)}
          strokeLinecap="round"
        />
      </g>
    );

    const stepControl1: Point = {
      x: lerpPoint(headTop, stepThroughMid, 0.55).x,
      y: lerpPoint(headTop, stepThroughMid, 0.55).y + 42,
    };

    const ttEnd: Point = { x: headTop.x + 8, y: headTop.y + 18 };
    const ttAngle = angleDeg(seatCluster, ttEnd);
    const ttMid = lerpPoint(seatCluster, ttEnd, 0.56);
    const tripleTriangleTarget = lerpPoint(seatCluster, ttEnd, 0.16);

    const tracedFrame = (
      framePaths as Record<
        string,
        {
          width: number;
          height: number;
          path: string;
          anchors?: {
            rearDropout: Point;
            frontDropout: Point;
            bb: Point;
            seatTubeTop: Point;
            headTubeTop: Point;
          };
        }
      >
    )[arch.id];
    if (tracedFrame) {
      let s: number;
      let tx: number;
      let ty: number;
      let tracedDtMid = dtMid;
      let tracedDtAngle = dtAngle;
      let tracedTtMid = ttMid;
      let tracedTtAngle = ttAngle;

      if (tracedFrame.anchors) {
        const {
          rearDropout,
          frontDropout,
          bb: tBb,
          seatTubeTop: tStTop,
          headTubeTop: tHtTop,
        } = tracedFrame.anchors;
        const tracedSpan = Math.hypot(frontDropout.x - rearDropout.x, frontDropout.y - rearDropout.y);
        const geoSpan = Math.hypot(geo.frontAxle.x - rearAxle.x, geo.frontAxle.y - rearAxle.y);
        s = tracedSpan > 0 ? geoSpan / tracedSpan : 1;
        tx = rearAxle.x - rearDropout.x * s;
        ty = rearAxle.y - rearDropout.y * s;

        const worldBb: Point = { x: tx + tBb.x * s, y: ty + tBb.y * s };
        const worldStTop: Point = { x: tx + tStTop.x * s, y: ty + tStTop.y * s };
        const worldHtTop: Point = { x: tx + tHtTop.x * s, y: ty + tHtTop.y * s };
        const worldHtBot: Point = {
          x: worldHtTop.x + (headBottom.x - headTop.x) * 0.85,
          y: worldHtTop.y + (headBottom.y - headTop.y) * 0.85,
        };
        tracedDtMid = lerpPoint(worldBb, worldHtBot, 0.52);
        tracedDtAngle = angleDeg(worldHtBot, worldBb);
        const ttRaw = lerpPoint(worldStTop, worldHtTop, 0.58);
        tracedTtMid = { x: ttRaw.x, y: ttRaw.y + 18 };
        tracedTtAngle = angleDeg(worldStTop, worldHtTop);
      } else {
        const targetW = geo.frontAxle.x - rearAxle.x + 65;
        const targetH = rearAxle.y - headTop.y + 45;
        s = Math.min(targetW / tracedFrame.width, targetH / tracedFrame.height);
        tx = rearAxle.x - 32;
        ty = rearAxle.y - tracedFrame.height * s + 18;
      }

      return (
        <g
          className="svg-interactive"
          onClick={() => onSelectPart('frame')}
          style={{ cursor: 'pointer' }}
        >
          <g transform={`translate(${tx.toFixed(1)}, ${ty.toFixed(1)}) scale(${s.toFixed(4)})`}>
            <path
              d={tracedFrame.path}
              fill={frameStroke}
              fillRule="evenodd"
              stroke={framePaint.dark}
              strokeWidth={4}
              strokeLinejoin="round"
            />
          </g>
          <text
            x={tracedDtMid.x}
            y={tracedDtMid.y + 7}
            textAnchor="middle"
            fill={arch.decalColor}
            fillOpacity={0.94}
            fontFamily="'Barlow Condensed', sans-serif"
            fontWeight={800}
            fontSize={geo.aeroProfile ? 30 : 24}
            letterSpacing={arch.downTubeText.length <= 4 ? 7 : 4.5}
            transform={`rotate(${tracedDtAngle + 180} ${tracedDtMid.x} ${tracedDtMid.y})`}
            style={{ pointerEvents: 'none', userSelect: 'none' }}
          >
            {arch.downTubeText}
          </text>
          {!stepThrough && (
            <text
              x={tracedTtMid.x}
              y={tracedTtMid.y + 4}
              textAnchor="middle"
              fill={arch.decalColor}
              fillOpacity={0.85}
              fontFamily="'IBM Plex Mono', monospace"
              fontWeight={600}
              fontSize={12}
              letterSpacing={2.5}
              transform={`rotate(${tracedTtAngle} ${tracedTtMid.x} ${tracedTtMid.y})`}
              style={{ pointerEvents: 'none', userSelect: 'none' }}
            >
              {arch.topTubeText}
            </text>
          )}
        </g>
      );
    }

    return (
      <g
        className="svg-interactive"
        onClick={() => onSelectPart('frame')}
        style={{ cursor: 'pointer' }}
      >
        {/* Rear Stays */}
        {drawTube(rearAxle, bb, tubeThickness.stays + 3, 'chainstay')}
        {drawTube(
          rearAxle,
          geo.tripleTriangle ? tripleTriangleTarget : seatstayJoin,
          tubeThickness.stays,
          'seatstay',
        )}

        {/* Seat Tube */}
        {drawTube(bb, seatTubeTop, tubeThickness.main + 2, 'seattube')}

        {/* Down Tube */}
        {drawTube(bb, headBottom, tubeThickness.downTube, 'downtube')}

        {/* Top Tube (Standard or Step-Through Mixte curve) */}
        {stepThrough ? (
          <g>
            <path
              d={`M ${headTop.x + 8} ${headTop.y + 26} Q ${stepControl1.x} ${stepControl1.y} ${stepThroughMid.x} ${stepThroughMid.y}`}
              fill="none"
              stroke={framePaint.dark}
              strokeWidth={tubeThickness.main + 1}
              strokeLinecap="round"
            />
            <path
              d={`M ${headTop.x + 8} ${headTop.y + 26} Q ${stepControl1.x} ${stepControl1.y} ${stepThroughMid.x} ${stepThroughMid.y}`}
              fill="none"
              stroke={frameStroke}
              strokeWidth={tubeThickness.main - 3}
              strokeLinecap="round"
            />
            <path
              d={`M ${headTop.x + 8} ${headTop.y + 26} Q ${stepControl1.x} ${stepControl1.y} ${stepThroughMid.x} ${stepThroughMid.y}`}
              fill="none"
              stroke="#ffffff"
              strokeOpacity={framePaint.highlightOpacity}
              strokeWidth={4}
              strokeLinecap="round"
            />
          </g>
        ) : (
          drawTube(seatCluster, ttEnd, tubeThickness.main, 'toptube')
        )}

        {/* Head Tube */}
        {drawTube(headTop, headBottom, tubeThickness.downTube + 4, 'headtube')}

        {/* Headset Cups */}
        <line
          x1={headTop.x - 16 * Math.sin(geo.headTubeAngleRad)}
          y1={headTop.y + 16 * Math.cos(geo.headTubeAngleRad)}
          x2={headTop.x + 16 * Math.sin(geo.headTubeAngleRad)}
          y2={headTop.y - 16 * Math.cos(geo.headTubeAngleRad)}
          stroke={metalPalette.stem.base}
          strokeWidth={11}
          strokeLinecap="round"
        />
        <line
          x1={headBottom.x - 17 * Math.sin(geo.headTubeAngleRad)}
          y1={headBottom.y + 17 * Math.cos(geo.headTubeAngleRad)}
          x2={headBottom.x + 17 * Math.sin(geo.headTubeAngleRad)}
          y2={headBottom.y - 17 * Math.cos(geo.headTubeAngleRad)}
          stroke={metalPalette.stem.base}
          strokeWidth={11}
          strokeLinecap="round"
        />

        {/* Headbadge */}
        <rect
          x={htMid.x + 8}
          y={htMid.y - 12}
          width={9}
          height={24}
          rx={4}
          fill="#e2b45a"
          transform={`rotate(${htAngle - 90} ${htMid.x + 12} ${htMid.y})`}
        />

        {/* Seatpost Clamp Collar */}
        <circle cx={seatTubeTop.x} cy={seatTubeTop.y} r={tubeThickness.main * 0.62} fill={metalPalette.post.lo} />

        {/* Rear Dropout Plate */}
        <circle cx={rearAxle.x} cy={rearAxle.y} r={16} fill={framePaint.dark} />
        <circle cx={rearAxle.x} cy={rearAxle.y} r={8} fill={metalPalette.rim.hi} />

        {/* Bottom Bracket Shell */}
        <circle cx={bb.x} cy={bb.y} r={25} fill={framePaint.dark} />
        <circle cx={bb.x} cy={bb.y} r={20} fill={metalPalette.crank.base} />

        {/* Down Tube Brand Decal */}
        <text
          x={dtMid.x}
          y={dtMid.y + 8}
          textAnchor="middle"
          fill={arch.decalColor}
          fillOpacity={0.92}
          fontFamily="'Barlow Condensed', sans-serif"
          fontWeight={700}
          fontSize={geo.aeroProfile ? 30 : 24}
          letterSpacing={arch.downTubeText.length <= 4 ? 7 : 4.5}
          transform={`rotate(${dtAngle + 180} ${dtMid.x} ${dtMid.y})`}
          style={{ pointerEvents: 'none', userSelect: 'none' }}
        >
          {arch.downTubeText}
        </text>

        {/* Top Tube Model Decal */}
        {!stepThrough && (
          <text
            x={ttMid.x}
            y={ttMid.y + 4.5}
            textAnchor="middle"
            fill={arch.decalColor}
            fillOpacity={0.82}
            fontFamily="'IBM Plex Mono', monospace"
            fontWeight={600}
            fontSize={13}
            letterSpacing={2.5}
            transform={`rotate(${ttAngle} ${ttMid.x} ${ttMid.y})`}
            style={{ pointerEvents: 'none', userSelect: 'none' }}
          >
            {arch.topTubeText}
          </text>
        )}
      </g>
    );
  };

  // Drivetrain + Chain + Pedals
  const renderDrivetrain = () => {
    const { bb, rearAxle } = geo;
    const crankLen = 152;
    const crankAngle = 0.42; // slight forward-down heroic studio pose!
    const pedalPos: Point = {
      x: bb.x + crankLen * Math.cos(crankAngle),
      y: bb.y + crankLen * Math.sin(crankAngle),
    };

    // Rear derailleur geometry (when 1x or 2x)
    const rdUpperPulley: Point = { x: rearAxle.x + 16, y: rearAxle.y + rearCogRadius + 24 };
    const rdLowerPulley: Point = {
      x: rearAxle.x + (config.drivetrain === '1x' ? 46 : 36),
      y: rearAxle.y + rearCogRadius + (config.drivetrain === '1x' ? 88 : 74),
    };

    // Upper chain tangent
    const upperStart: Point = { x: rearAxle.x, y: rearAxle.y - rearCogRadius + 4 };
    const upperEnd: Point = { x: bb.x, y: bb.y - chainringRadius + 5 };

    // Lower chain path
    const lowerStart: Point = { x: bb.x, y: bb.y + chainringRadius - 5 };
    const lowerRear: Point = { x: rearAxle.x, y: rearAxle.y + rearCogRadius - 4 };

    return (
      <g
        className="svg-interactive"
        onClick={() => onSelectPart('drive')}
        style={{ cursor: 'pointer' }}
      >
        {/* Chain */}
        <line
          x1={upperStart.x}
          y1={upperStart.y}
          x2={upperEnd.x}
          y2={upperEnd.y}
          stroke="#464d54"
          strokeWidth={7.5}
          strokeDasharray="9 5"
          strokeLinecap="round"
        />
        <line
          x1={upperStart.x}
          y1={upperStart.y}
          x2={upperEnd.x}
          y2={upperEnd.y}
          stroke="#adb6be"
          strokeWidth={3}
          strokeDasharray="6 8"
        />

        {isMultiSpeed ? (
          <>
            {/* Lower chain to RD lower pulley, then S-curve to upper pulley */}
            <path
              d={`M ${lowerStart.x} ${lowerStart.y} L ${rdLowerPulley.x} ${rdLowerPulley.y + 13} L ${rdUpperPulley.x} ${rdUpperPulley.y} L ${rearAxle.x - 10} ${rearAxle.y + rearCogRadius - 4}`}
              fill="none"
              stroke="#464d54"
              strokeWidth={7}
              strokeDasharray="9 5"
              strokeLinejoin="round"
            />
            {/* Rear Derailleur Body & Cage */}
            <line
              x1={rearAxle.x}
              y1={rearAxle.y}
              x2={rdUpperPulley.x}
              y2={rdUpperPulley.y}
              stroke="#2a2f34"
              strokeWidth={14}
              strokeLinecap="round"
            />
            <line
              x1={rdUpperPulley.x}
              y1={rdUpperPulley.y}
              x2={rdLowerPulley.x}
              y2={rdLowerPulley.y}
              stroke="#3a4148"
              strokeWidth={13}
              strokeLinecap="round"
            />
            <circle cx={rdUpperPulley.x} cy={rdUpperPulley.y} r={14} fill="#1f2326" stroke="#7a848d" strokeWidth={2.5} />
            <circle cx={rdLowerPulley.x} cy={rdLowerPulley.y} r={15} fill="#1f2326" stroke="#7a848d" strokeWidth={2.5} />
          </>
        ) : (
          <line
            x1={lowerStart.x}
            y1={lowerStart.y}
            x2={lowerRear.x}
            y2={lowerRear.y}
            stroke="#464d54"
            strokeWidth={7.5}
            strokeDasharray="9 5"
            strokeLinecap="round"
          />
        )}

        {/* Front Derailleur for 2x */}
        {config.drivetrain === '2x' && (
          <rect
            x={bb.x - 42}
            y={bb.y - chainringRadius - 22}
            width={24}
            height={42}
            rx={6}
            fill={metalPalette.crank.base}
            stroke={metalPalette.crank.lo}
            strokeWidth={2.5}
            transform={`rotate(-16 ${bb.x - 30} ${bb.y - chainringRadius})`}
          />
        )}

        {/* Rotating Crankset Group */}
        <g
          className={isSpinning ? 'spin-crank' : undefined}
          style={{ transformOrigin: `${bb.x}px ${bb.y}px` }}
        >
          {/* Inner chainring for 2x */}
          {config.drivetrain === '2x' && (
            <path
              d={buildGearPath(bb.x, bb.y, chainringRadius * 0.72, 30)}
              fill="#353b41"
              stroke="#58616a"
              strokeWidth={2}
            />
          )}

          {/* Outer Chainring */}
          <path
            d={buildGearPath(bb.x, bb.y, chainringRadius, chainringTeeth)}
            fill={metalPalette.crank.lo}
            stroke={metalPalette.crank.hi}
            strokeWidth={2}
          />
          <circle
            cx={bb.x}
            cy={bb.y}
            r={chainringRadius - 17}
            fill="none"
            stroke={metalPalette.crank.base}
            strokeWidth={12}
          />
          {/* Cutout spider spokes */}
          {[0, 72, 144, 216, 288].map((deg) => {
            const rad = ((deg + 18) * Math.PI) / 180;
            return (
              <line
                key={deg}
                x1={bb.x}
                y1={bb.y}
                x2={bb.x + (chainringRadius - 16) * Math.cos(rad)}
                y2={bb.y + (chainringRadius - 16) * Math.sin(rad)}
                stroke={metalPalette.crank.base}
                strokeWidth={12}
                strokeLinecap="round"
              />
            );
          })}

          {/* Crank Arm */}
          <line
            x1={bb.x}
            y1={bb.y}
            x2={pedalPos.x}
            y2={pedalPos.y}
            stroke={metalPalette.crank.lo}
            strokeWidth={26}
            strokeLinecap="round"
          />
          <line
            x1={bb.x}
            y1={bb.y}
            x2={pedalPos.x}
            y2={pedalPos.y}
            stroke={metalPalette.crank.base}
            strokeWidth={20}
            strokeLinecap="round"
          />
          <line
            x1={bb.x}
            y1={bb.y}
            x2={pedalPos.x}
            y2={pedalPos.y}
            stroke={metalPalette.crank.hi}
            strokeWidth={4}
            strokeLinecap="round"
          />
          <circle cx={bb.x} cy={bb.y} r={14} fill="#181c1f" stroke={metalPalette.crank.hi} strokeWidth={2.5} />

          {/* Pedal */}
          <g>
            {config.pedals === 'platform' && (
              <>
                <rect
                  x={pedalPos.x - 36}
                  y={pedalPos.y - 9}
                  width={72}
                  height={18}
                  rx={5}
                  fill="#23282c"
                  stroke="#7b858e"
                  strokeWidth={2.5}
                />
                {[-24, -10, 10, 24].map((dx) => (
                  <line
                    key={dx}
                    x1={pedalPos.x + dx}
                    y1={pedalPos.y - 12}
                    x2={pedalPos.x + dx}
                    y2={pedalPos.y + 12}
                    stroke="#cfd6dc"
                    strokeWidth={3}
                  />
                ))}
              </>
            )}
            {config.pedals === 'clipless' && (
              <rect
                x={pedalPos.x - 24}
                y={pedalPos.y - 8}
                width={48}
                height={16}
                rx={7}
                fill="#1d2124"
                stroke="#9aa4ad"
                strokeWidth={2.5}
              />
            )}
            {config.pedals === 'track-cage' && (
              <>
                <rect
                  x={pedalPos.x - 30}
                  y={pedalPos.y - 8}
                  width={60}
                  height={16}
                  rx={4}
                  fill="#cfd6dc"
                  stroke="#5b646c"
                  strokeWidth={2}
                />
                <path
                  d={`M ${pedalPos.x + 26} ${pedalPos.y - 6} Q ${pedalPos.x + 62} ${pedalPos.y - 26} ${pedalPos.x + 12} ${pedalPos.y - 34} L ${pedalPos.x - 14} ${pedalPos.y - 8}`}
                  fill="none"
                  stroke="#d9dfe4"
                  strokeWidth={4.5}
                  strokeLinecap="round"
                />
                <line
                  x1={pedalPos.x + 4}
                  y1={pedalPos.y - 28}
                  x2={pedalPos.x + 4}
                  y2={pedalPos.y + 8}
                  stroke="#8b4d24"
                  strokeWidth={6}
                />
              </>
            )}
          </g>
        </g>
      </g>
    );
  };

  // Brakes rendering
  const renderBrakes = () => {
    if (config.brakes === 'brakeless') return null;
    const { frontAxle, rearAxle, forkCrown, seatstayJoin } = geo;

    if (config.brakes === 'disc') {
      return (
        <g onClick={() => onSelectPart('drive')} style={{ cursor: 'pointer' }}>
          {/* Front Caliper */}
          <rect
            x={frontAxle.x - 68}
            y={frontAxle.y - 42}
            width={34}
            height={22}
            rx={6}
            fill="#282d32"
            stroke="#8e98a1"
            strokeWidth={2.5}
            transform={`rotate(-28 ${frontAxle.x - 50} ${frontAxle.y - 30})`}
          />
          {/* Rear Caliper */}
          <rect
            x={rearAxle.x + 30}
            y={rearAxle.y - 54}
            width={34}
            height={22}
            rx={6}
            fill="#282d32"
            stroke="#8e98a1"
            strokeWidth={2.5}
            transform={`rotate(24 ${rearAxle.x + 46} ${rearAxle.y - 42})`}
          />
        </g>
      );
    }

    const frontBrakePt = lerpPoint(forkCrown, frontAxle, 0.16);
    const rearBrakePt = lerpPoint(seatstayJoin, rearAxle, 0.2);

    if (config.brakes === 'rim-caliper') {
      return (
        <g onClick={() => onSelectPart('drive')} style={{ cursor: 'pointer' }}>
          <path
            d={`M ${frontBrakePt.x - 6} ${frontBrakePt.y - 12} L ${frontBrakePt.x + 22} ${frontBrakePt.y + 18}`}
            stroke="#d4dbe0"
            strokeWidth={11}
            strokeLinecap="round"
          />
          <rect x={frontBrakePt.x + 12} y={frontBrakePt.y + 14} width={16} height={9} rx={2} fill="#1f2326" />
          <path
            d={`M ${rearBrakePt.x} ${rearBrakePt.y - 10} L ${rearBrakePt.x - 18} ${rearBrakePt.y + 20}`}
            stroke="#d4dbe0"
            strokeWidth={11}
            strokeLinecap="round"
          />
          <rect x={rearBrakePt.x - 26} y={rearBrakePt.y + 16} width={16} height={9} rx={2} fill="#1f2326" />
        </g>
      );
    }

    // Cantilever / V-Brakes
    const frontCanti = lerpPoint(forkCrown, frontAxle, 0.25);
    const rearCanti = lerpPoint(seatstayJoin, rearAxle, 0.26);
    return (
      <g onClick={() => onSelectPart('drive')} style={{ cursor: 'pointer' }}>
        <line x1={frontCanti.x} y1={frontCanti.y} x2={frontCanti.x + 14} y2={frontCanti.y - 34} stroke="#cfd6dc" strokeWidth={9} strokeLinecap="round" />
        <circle cx={frontCanti.x} cy={frontCanti.y} r={6} fill="#3c4349" />
        <line x1={rearCanti.x} y1={rearCanti.y} x2={rearCanti.x - 12} y2={rearCanti.y - 34} stroke="#cfd6dc" strokeWidth={9} strokeLinecap="round" />
        <circle cx={rearCanti.x} cy={rearCanti.y} r={6} fill="#3c4349" />
      </g>
    );
  };

  const tracedFrame = (
    framePaths as Record<
      string,
      {
        width: number;
        height: number;
        path: string;
        anchors?: {
          rearDropout: Point;
          frontDropout: Point;
          bb: Point;
          seatTubeTop: Point;
          headTubeTop: Point;
        };
      }
    >
  )[arch.id];

  const tracedTransform = useMemo(() => {
    if (!tracedFrame?.anchors) return null;
    const { rearDropout, frontDropout, seatTubeTop: st, headTubeTop: ht } = tracedFrame.anchors;
    const dx = frontDropout.x - rearDropout.x;
    const dy = frontDropout.y - rearDropout.y;
    const span = Math.hypot(dx, dy);
    const geoSpan = Math.hypot(geo.frontAxle.x - geo.rearAxle.x, geo.frontAxle.y - geo.rearAxle.y);
    const s = span > 0 ? geoSpan / span : 1;
    const tx = geo.rearAxle.x - rearDropout.x * s;
    const ty = geo.rearAxle.y - rearDropout.y * s;
    return {
      s,
      tx,
      ty,
      seatTubeTop: { x: tx + st.x * s, y: ty + st.y * s },
      headTop: { x: tx + ht.x * s, y: ty + ht.y * s },
    };
  }, [tracedFrame, geo.rearAxle, geo.frontAxle]);

  // Cockpit (Stem + Handlebars + Grips/Tape + Brake Levers/Hoods)
  const renderCockpit = () => {
    const dx = tracedTransform ? tracedTransform.headTop.x - geo.headTop.x : 0;
    const dy = tracedTransform ? tracedTransform.headTop.y - geo.headTop.y : 0;
    const headTop = { x: geo.headTop.x + dx, y: geo.headTop.y + dy };
    const steererTop = { x: geo.steererTop.x + dx, y: geo.steererTop.y + dy };
    const stemClamp = { x: geo.stemClamp.x + dx, y: geo.stemClamp.y + dy };
    const tape = config.barTapeColor;
    const barMetal = metalPalette.stem.base;

    return (
      <g
        className="svg-interactive"
        onClick={() => onSelectPart('cockpit')}
        style={{ cursor: 'pointer' }}
      >
        {/* Steerer / Quill Shaft */}
        <line
          x1={headTop.x}
          y1={headTop.y}
          x2={steererTop.x}
          y2={steererTop.y}
          stroke={metalPalette.stem.lo}
          strokeWidth={config.stemStyle === 'quill' ? 22 : 28}
          strokeLinecap="round"
        />
        <line
          x1={headTop.x}
          y1={headTop.y}
          x2={steererTop.x}
          y2={steererTop.y}
          stroke={metalPalette.stem.base}
          strokeWidth={config.stemStyle === 'quill' ? 16 : 22}
          strokeLinecap="round"
        />

        {/* Stem Extension */}
        <line
          x1={steererTop.x}
          y1={steererTop.y}
          x2={stemClamp.x}
          y2={stemClamp.y}
          stroke={metalPalette.stem.lo}
          strokeWidth={24}
          strokeLinecap="round"
        />
        <line
          x1={steererTop.x}
          y1={steererTop.y}
          x2={stemClamp.x}
          y2={stemClamp.y}
          stroke={metalPalette.stem.base}
          strokeWidth={18}
          strokeLinecap="round"
        />

        {/* Handlebar Styles */}
        {(config.handlebar === 'drop' || config.handlebar === 'gravel-drop') && (() => {
          const reach = config.handlebar === 'gravel-drop' ? 86 : 94;
          const drop = config.handlebar === 'gravel-drop' ? 112 : 126;
          const hookEndX = stemClamp.x + 14;
          const hookEndY = stemClamp.y + drop;
          const dBar = `M ${stemClamp.x} ${stemClamp.y} L ${stemClamp.x + reach * 0.72} ${stemClamp.y + 4} C ${stemClamp.x + reach + 24} ${stemClamp.y + 10}, ${stemClamp.x + reach + 20} ${stemClamp.y + drop}, ${hookEndX} ${hookEndY}`;
          const hoodX = stemClamp.x + reach * 0.85;
          const hoodY = stemClamp.y + 4;
          return (
            <g>
              {/* Flared shadow cue for gravel drops */}
              {config.handlebar === 'gravel-drop' && (
                <path
                  d={`M ${stemClamp.x + 6} ${stemClamp.y + 8} L ${stemClamp.x + reach * 0.74} ${stemClamp.y + 14} C ${stemClamp.x + reach + 32} ${stemClamp.y + 24}, ${stemClamp.x + reach + 26} ${stemClamp.y + drop + 12}, ${hookEndX + 12} ${hookEndY + 12}`}
                  fill="none"
                  stroke={adjustHex(tape, -26)}
                  strokeWidth={18}
                  strokeLinecap="round"
                  opacity={0.75}
                />
              )}
              <path d={dBar} fill="none" stroke={tape} strokeWidth={22} strokeLinecap="round" />
              <path d={dBar} fill="none" stroke="rgba(255,255,255,0.14)" strokeWidth={4} strokeLinecap="round" />
              {/* Brake/Shift Hood + Lever */}
              {config.brakes !== 'brakeless' && (
                <>
                  <path
                    d={`M ${hoodX - 6} ${hoodY - 6} L ${hoodX + 26} ${hoodY - 26} L ${hoodX + 40} ${hoodY - 8} L ${hoodX + 24} ${hoodY + 18} Z`}
                    fill="#1f2326"
                    stroke="#4e555c"
                    strokeWidth={2}
                  />
                  <path
                    d={`M ${hoodX + 34} ${hoodY + 2} Q ${hoodX + 44} ${hoodY + 48} ${hoodX + 24} ${hoodY + 86}`}
                    fill="none"
                    stroke="#c2cad0"
                    strokeWidth={8}
                    strokeLinecap="round"
                  />
                </>
              )}
            </g>
          );
        })()}

        {config.handlebar === 'flat' && (
          <g>
            <line
              x1={stemClamp.x - 16}
              y1={stemClamp.y - 2}
              x2={stemClamp.x + 34}
              y2={stemClamp.y - 6}
              stroke={barMetal}
              strokeWidth={18}
              strokeLinecap="round"
            />
            <line
              x1={stemClamp.x - 36}
              y1={stemClamp.y + 4}
              x2={stemClamp.x + 6}
              y2={stemClamp.y - 2}
              stroke={tape}
              strokeWidth={24}
              strokeLinecap="round"
            />
            {config.brakes !== 'brakeless' && (
              <path
                d={`M ${stemClamp.x + 12} ${stemClamp.y + 6} L ${stemClamp.x + 48} ${stemClamp.y + 24}`}
                stroke="#222629"
                strokeWidth={7}
                strokeLinecap="round"
              />
            )}
          </g>
        )}

        {config.handlebar === 'riser' && (
          <g>
            <path
              d={`M ${stemClamp.x} ${stemClamp.y} C ${stemClamp.x - 10} ${stemClamp.y - 44}, ${stemClamp.x - 28} ${stemClamp.y - 48}, ${stemClamp.x - 52} ${stemClamp.y - 44}`}
              fill="none"
              stroke={barMetal}
              strokeWidth={18}
              strokeLinecap="round"
            />
            <line
              x1={stemClamp.x - 24}
              y1={stemClamp.y - 46}
              x2={stemClamp.x - 74}
              y2={stemClamp.y - 38}
              stroke={tape}
              strokeWidth={24}
              strokeLinecap="round"
            />
            {config.brakes !== 'brakeless' && (
              <path
                d={`M ${stemClamp.x - 16} ${stemClamp.y - 36} L ${stemClamp.x + 24} ${stemClamp.y - 18}`}
                stroke="#23282c"
                strokeWidth={7}
                strokeLinecap="round"
              />
            )}
          </g>
        )}

        {config.handlebar === 'bullhorn' && (
          <g>
            <path
              d={`M ${stemClamp.x} ${stemClamp.y} L ${stemClamp.x + 92} ${stemClamp.y + 8} Q ${stemClamp.x + 128} ${stemClamp.y + 6} ${stemClamp.x + 144} ${stemClamp.y - 32}`}
              fill="none"
              stroke={tape}
              strokeWidth={21}
              strokeLinecap="round"
            />
            <path
              d={`M ${stemClamp.x} ${stemClamp.y} L ${stemClamp.x + 92} ${stemClamp.y + 8} Q ${stemClamp.x + 128} ${stemClamp.y + 6} ${stemClamp.x + 144} ${stemClamp.y - 32}`}
              fill="none"
              stroke="rgba(255,255,255,0.16)"
              strokeWidth={4}
              strokeLinecap="round"
            />
            {config.brakes !== 'brakeless' && (
              <path
                d={`M ${stemClamp.x + 140} ${stemClamp.y - 24} L ${stemClamp.x + 162} ${stemClamp.y + 10}`}
                stroke="#d0d7dd"
                strokeWidth={7}
                strokeLinecap="round"
              />
            )}
          </g>
        )}

        {config.handlebar === 'alt-bar' && (
          <g>
            {/* Swept-back touring/mustache bar */}
            <path
              d={`M ${stemClamp.x} ${stemClamp.y} Q ${stemClamp.x + 16} ${stemClamp.y - 26} ${stemClamp.x - 18} ${stemClamp.y - 32} C ${stemClamp.x - 68} ${stemClamp.y - 36}, ${stemClamp.x - 118} ${stemClamp.y - 14}, ${stemClamp.x - 142} ${stemClamp.y - 2}`}
              fill="none"
              stroke={barMetal}
              strokeWidth={18}
              strokeLinecap="round"
            />
            <path
              d={`M ${stemClamp.x - 62} ${stemClamp.y - 28} C ${stemClamp.x - 95} ${stemClamp.y - 20}, ${stemClamp.x - 122} ${stemClamp.y - 10}, ${stemClamp.x - 146} ${stemClamp.y}`}
              fill="none"
              stroke={tape}
              strokeWidth={24}
              strokeLinecap="round"
            />
            {config.brakes !== 'brakeless' && (
              <path
                d={`M ${stemClamp.x - 62} ${stemClamp.y - 18} L ${stemClamp.x - 102} ${stemClamp.y + 14}`}
                stroke="#c7cfd6"
                strokeWidth={7}
                strokeLinecap="round"
              />
            )}
          </g>
        )}

        {/* Stem Clamp Cap */}
        <circle cx={stemClamp.x} cy={stemClamp.y} r={14} fill={metalPalette.stem.lo} stroke={metalPalette.stem.hi} strokeWidth={2.5} />
      </g>
    );
  };

  // Seatpost & Saddle
  const renderSaddle = () => {
    const dx = tracedTransform ? tracedTransform.seatTubeTop.x - geo.seatTubeTop.x : 0;
    const dy = tracedTransform ? tracedTransform.seatTubeTop.y - geo.seatTubeTop.y : 0;
    const seatTubeTop = { x: geo.seatTubeTop.x + dx, y: geo.seatTubeTop.y + dy };
    const saddleCenter = { x: geo.saddleCenter.x + dx, y: geo.saddleCenter.y + dy };
    const sc = config.saddleColor;

    return (
      <g
        className="svg-interactive"
        onClick={() => onSelectPart('cockpit')}
        style={{ cursor: 'pointer' }}
      >
        {/* Seatpost */}
        <line
          x1={seatTubeTop.x}
          y1={seatTubeTop.y}
          x2={saddleCenter.x + 8}
          y2={saddleCenter.y + 16}
          stroke={metalPalette.post.lo}
          strokeWidth={22}
          strokeLinecap="round"
        />
        <line
          x1={seatTubeTop.x}
          y1={seatTubeTop.y}
          x2={saddleCenter.x + 8}
          y2={saddleCenter.y + 16}
          stroke={metalPalette.post.base}
          strokeWidth={16}
          strokeLinecap="round"
        />

        {/* Dropper Stanchion */}
        {config.seatpostStyle === 'dropper' && (
          <>
            <line
              x1={lerpPoint(seatTubeTop, saddleCenter, 0.48).x}
              y1={lerpPoint(seatTubeTop, saddleCenter, 0.48).y}
              x2={saddleCenter.x + 8}
              y2={saddleCenter.y + 16}
              stroke="#c9a558"
              strokeWidth={13}
              strokeLinecap="round"
            />
            <circle
              cx={lerpPoint(seatTubeTop, saddleCenter, 0.48).x}
              cy={lerpPoint(seatTubeTop, saddleCenter, 0.48).y}
              r={14}
              fill="#191d20"
            />
          </>
        )}

        {/* Saddle Rails */}
        <path
          d={`M ${saddleCenter.x - 42} ${saddleCenter.y + 20} L ${saddleCenter.x + 56} ${saddleCenter.y + 16}`}
          stroke="#aab4bc"
          strokeWidth={5.5}
          strokeLinecap="round"
        />

        {/* Saddle Comfort Springs */}
        {config.saddleStyle === 'comfort' && (
          <g stroke="#cfd6dc" strokeWidth={4.5} fill="none">
            <path
              d={`M ${saddleCenter.x - 56} ${saddleCenter.y + 2} c -10 6 10 10 0 16 c -10 6 10 10 0 14`}
            />
          </g>
        )}

        {/* Saddle Shell */}
        {config.saddleStyle === 'race' && (
          <path
            d={`M ${saddleCenter.x - 86} ${saddleCenter.y - 4} Q ${saddleCenter.x - 20} ${saddleCenter.y + 8} ${saddleCenter.x + 92} ${saddleCenter.y - 2} Q ${saddleCenter.x + 104} ${saddleCenter.y + 8} ${saddleCenter.x + 76} ${saddleCenter.y + 14} L ${saddleCenter.x - 68} ${saddleCenter.y + 16} Q ${saddleCenter.x - 94} ${saddleCenter.y + 10} ${saddleCenter.x - 86} ${saddleCenter.y - 4} Z`}
            fill={sc}
            stroke={adjustHex(sc, -28)}
            strokeWidth={2.5}
          />
        )}

        {config.saddleStyle === 'cutout' && (
          <path
            d={`M ${saddleCenter.x - 82} ${saddleCenter.y - 8} Q ${saddleCenter.x - 16} ${saddleCenter.y + 6} ${saddleCenter.x + 80} ${saddleCenter.y - 2} Q ${saddleCenter.x + 92} ${saddleCenter.y + 8} ${saddleCenter.x + 64} ${saddleCenter.y + 15} L ${saddleCenter.x - 66} ${saddleCenter.y + 17} Q ${saddleCenter.x - 92} ${saddleCenter.y + 6} ${saddleCenter.x - 82} ${saddleCenter.y - 8} Z`}
            fill={sc}
            stroke={adjustHex(sc, -28)}
            strokeWidth={2.5}
          />
        )}

        {config.saddleStyle === 'leather' && (
          <g>
            <path
              d={`M ${saddleCenter.x - 92} ${saddleCenter.y - 10} Q ${saddleCenter.x - 12} ${saddleCenter.y + 10} ${saddleCenter.x + 88} ${saddleCenter.y - 4} Q ${saddleCenter.x + 98} ${saddleCenter.y + 8} ${saddleCenter.x + 74} ${saddleCenter.y + 16} Q ${saddleCenter.x} ${saddleCenter.y + 24} ${saddleCenter.x - 74} ${saddleCenter.y + 22} Q ${saddleCenter.x - 100} ${saddleCenter.y + 12} ${saddleCenter.x - 92} ${saddleCenter.y - 10} Z`}
              fill={sc}
              stroke={adjustHex(sc, -30)}
              strokeWidth={2.5}
            />
            {/* Copper Brooks rivets */}
            {[-78, -66, -54].map((dx) => (
              <circle
                key={dx}
                cx={saddleCenter.x + dx}
                cy={saddleCenter.y + 6}
                r={3.5}
                fill="#d69454"
              />
            ))}
          </g>
        )}

        {config.saddleStyle === 'comfort' && (
          <path
            d={`M ${saddleCenter.x - 96} ${saddleCenter.y - 14} Q ${saddleCenter.x - 10} ${saddleCenter.y + 4} ${saddleCenter.x + 82} ${saddleCenter.y - 4} Q ${saddleCenter.x + 94} ${saddleCenter.y + 10} ${saddleCenter.x + 68} ${saddleCenter.y + 18} L ${saddleCenter.x - 78} ${saddleCenter.y + 24} Q ${saddleCenter.x - 106} ${saddleCenter.y + 14} ${saddleCenter.x - 96} ${saddleCenter.y - 14} Z`}
            fill={sc}
            stroke={adjustHex(sc, -30)}
            strokeWidth={2.5}
          />
        )}
      </g>
    );
  };

  // Accessories!
  const renderAccessoriesBack = () => {
    const { rearAxle, frontAxle, wheelOuterR, seatstayJoin, forkCrown, bb, seatCluster, headTop, headBottom, stepThrough, stepThroughMid } = geo;
    const fenderR = wheelOuterR + 15;
    const fenderColor = config.fenderFinish === 'silver' ? '#cfd6dc' : '#25292d';
    const fenderStrokeHi = config.fenderFinish === 'silver' ? '#eef2f5' : '#4a5259';

    return (
      <g
        className="svg-interactive"
        onClick={() => onSelectPart('extras')}
        style={{ cursor: 'pointer' }}
      >
        {/* Full Fenders */}
        {config.accessories.fenders && (
          <g>
            {/* Rear Fender Arc + Stays */}
            <path
              d={describeArc(rearAxle.x, rearAxle.y, fenderR, 152, 318)}
              fill="none"
              stroke={config.fenderFinish === 'silver' ? '#7b858d' : '#121517'}
              strokeWidth={16.5}
              strokeLinecap="round"
            />
            <path
              d={describeArc(rearAxle.x, rearAxle.y, fenderR, 152, 318)}
              fill="none"
              stroke={fenderColor}
              strokeWidth={13}
              strokeLinecap="round"
            />
            <path
              d={describeArc(rearAxle.x, rearAxle.y, fenderR + 2, 154, 316)}
              fill="none"
              stroke={fenderStrokeHi}
              strokeWidth={3}
            />
            <line
              x1={rearAxle.x}
              y1={rearAxle.y}
              x2={rearAxle.x + fenderR * Math.cos((178 * Math.PI) / 180)}
              y2={rearAxle.y + fenderR * Math.sin((178 * Math.PI) / 180)}
              stroke="#97a1a8"
              strokeWidth={3.5}
            />
            <line
              x1={rearAxle.x}
              y1={rearAxle.y}
              x2={rearAxle.x + fenderR * Math.cos((225 * Math.PI) / 180)}
              y2={rearAxle.y + fenderR * Math.sin((225 * Math.PI) / 180)}
              stroke="#97a1a8"
              strokeWidth={3.5}
            />

            {/* Front Fender Arc + Stays */}
            <path
              d={describeArc(frontAxle.x, frontAxle.y, fenderR, 130, 272)}
              fill="none"
              stroke={config.fenderFinish === 'silver' ? '#7b858d' : '#121517'}
              strokeWidth={16.5}
              strokeLinecap="round"
            />
            <path
              d={describeArc(frontAxle.x, frontAxle.y, fenderR, 130, 272)}
              fill="none"
              stroke={fenderColor}
              strokeWidth={13}
              strokeLinecap="round"
            />
            <path
              d={describeArc(frontAxle.x, frontAxle.y, fenderR + 2, 132, 270)}
              fill="none"
              stroke={fenderStrokeHi}
              strokeWidth={3}
            />
            <line
              x1={frontAxle.x}
              y1={frontAxle.y}
              x2={frontAxle.x + fenderR * Math.cos((152 * Math.PI) / 180)}
              y2={frontAxle.y + fenderR * Math.sin((152 * Math.PI) / 180)}
              stroke="#97a1a8"
              strokeWidth={3.5}
            />
          </g>
        )}

        {/* Rear Touring Rack */}
        {config.accessories['rear-rack'] && (() => {
          const deckY = rearAxle.y - wheelOuterR - 46;
          const deckBackX = rearAxle.x - 195;
          const deckFrontX = rearAxle.x + 125;
          const stayAnchor = lerpPoint(seatstayJoin, rearAxle, 0.14);
          return (
            <g stroke="#2a2f34" strokeWidth={8.5} strokeLinecap="round" fill="none">
              <line x1={deckBackX} y1={deckY} x2={deckFrontX} y2={deckY} />
              <line x1={deckBackX + 20} y1={deckY + 22} x2={deckFrontX - 24} y2={deckY + 22} strokeWidth={6} />
              <line x1={rearAxle.x} y1={rearAxle.y} x2={deckBackX + 26} y2={deckY} strokeWidth={7} />
              <line x1={rearAxle.x} y1={rearAxle.y} x2={deckFrontX - 38} y2={deckY} strokeWidth={7} />
              <line x1={stayAnchor.x} y1={stayAnchor.y} x2={deckFrontX - 18} y2={deckY + 6} strokeWidth={6} />
            </g>
          );
        })()}

        {/* Front Porteur Rack */}
        {(config.accessories['front-rack'] || config.accessories.basket) && (() => {
          const deckY = frontAxle.y - wheelOuterR - 46;
          const deckBackX = frontAxle.x - 90;
          const deckFrontX = frontAxle.x + 165;
          const rackColor = config.rimFinish === 'silver' ? '#cfd6dc' : '#2a2f34';
          return (
            <g>
              {config.accessories['front-rack'] && (
                <g stroke={rackColor} strokeWidth={8} strokeLinecap="round" fill="none">
                  <line x1={deckBackX} y1={deckY} x2={deckFrontX} y2={deckY} />
                  <line x1={deckBackX} y1={deckY} x2={deckBackX} y2={deckY - 40} />
                  <line x1={frontAxle.x} y1={frontAxle.y} x2={deckFrontX - 28} y2={deckY} strokeWidth={6.5} />
                  <line x1={frontAxle.x} y1={frontAxle.y} x2={deckBackX + 24} y2={deckY} strokeWidth={6.5} />
                  <line x1={forkCrown.x} y1={forkCrown.y} x2={deckBackX + 18} y2={deckY} strokeWidth={6} />
                </g>
              )}

              {/* Wald Wire Front Basket */}
              {config.accessories.basket && (() => {
                const bx1 = frontAxle.x - 66;
                const bx2 = frontAxle.x + 156;
                const byBot = deckY - (config.accessories['front-rack'] ? 8 : 26);
                const byTop = byBot - 118;
                const wireColor = config.rimFinish === 'silver' ? '#95a0a8' : '#3a4148';
                return (
                  <g>
                    {!config.accessories['front-rack'] && (
                      <line
                        x1={frontAxle.x}
                        y1={frontAxle.y}
                        x2={frontAxle.x + 36}
                        y2={byBot}
                        stroke={wireColor}
                        strokeWidth={7}
                      />
                    )}
                    {/* Basket Outline */}
                    <polygon
                      points={`${bx1},${byBot} ${bx2},${byBot} ${bx2 + 18},${byTop} ${bx1 - 12},${byTop}`}
                      fill="rgba(255,255,255,0.05)"
                      stroke={wireColor}
                      strokeWidth={6}
                      strokeLinejoin="round"
                    />
                    {/* Horizontal & Vertical Wire Mesh */}
                    {[0.33, 0.66].map((t) => (
                      <line
                        key={`h${t}`}
                        x1={bx1 - 12 * t}
                        y1={byBot - (byBot - byTop) * t}
                        x2={bx2 + 18 * t}
                        y2={byBot - (byBot - byTop) * t}
                        stroke={wireColor}
                        strokeWidth={3.2}
                      />
                    ))}
                    {[0.2, 0.4, 0.6, 0.8].map((t) => (
                      <line
                        key={`v${t}`}
                        x1={bx1 + (bx2 - bx1) * t}
                        y1={byBot}
                        x2={bx1 - 12 + (bx2 - bx1 + 30) * t}
                        y2={byTop}
                        stroke={wireColor}
                        strokeWidth={3}
                      />
                    ))}
                  </g>
                );
              })()}
            </g>
          );
        })()}

        {/* Waterproof Frame Bag */}
        {config.accessories['frame-bag'] && (() => {
          const bagColor = config.frameBagColor;
          const p1 = lerpPoint(seatCluster, { x: headTop.x + 8, y: headTop.y + 18 }, 0.06);
          const p2 = lerpPoint(seatCluster, { x: headTop.x + 8, y: headTop.y + 18 }, 0.92);
          const p3 = lerpPoint(headBottom, bb, 0.24);
          const p4 = lerpPoint(seatCluster, bb, 0.48);

          if (stepThrough) {
            // Compact handlebar/frame wedge bag near lower triangle
            const s1 = lerpPoint(stepThroughMid, headTop, 0.2);
            const s2 = lerpPoint(stepThroughMid, headTop, 0.65);
            const s3 = lerpPoint(headBottom, bb, 0.52);
            const s4 = lerpPoint(stepThroughMid, bb, 0.45);
            return (
              <g>
                <polygon
                  points={`${s1.x},${s1.y + 18} ${s2.x},${s2.y + 22} ${s3.x},${s3.y - 14} ${s4.x + 14},${s4.y}`}
                  fill={bagColor}
                  stroke={adjustHex(bagColor, -28)}
                  strokeWidth={4}
                  strokeLinejoin="round"
                />
              </g>
            );
          }

          return (
            <g>
              <polygon
                points={`${p1.x + 6},${p1.y + 16} ${p2.x - 10},${p2.y + 16} ${p3.x - 14},${p3.y - 12} ${p4.x + 18},${p4.y}`}
                fill={bagColor}
                stroke={adjustHex(bagColor, -30)}
                strokeWidth={4}
                strokeLinejoin="round"
              />
              {/* Waterproof Zipper Line */}
              <line
                x1={p1.x + 28}
                y1={p1.y + 42}
                x2={p2.x - 30}
                y2={p2.y + 40}
                stroke="#171a1c"
                strokeWidth={5.5}
                strokeLinecap="round"
              />
              {/* Top-tube Velcro Straps */}
              {[0.22, 0.5, 0.78].map((t) => {
                const sp = lerpPoint(p1, p2, t);
                return (
                  <rect
                    key={t}
                    x={sp.x - 9}
                    y={sp.y - 12}
                    width={18}
                    height={32}
                    rx={3}
                    fill="#181b1e"
                  />
                );
              })}
            </g>
          );
        })()}

        {/* Bottle Cages & Bottles */}
        {config.accessories['bottle-cages'] && (() => {
          const dtAnchor = lerpPoint(bb, headBottom, 0.42);
          const dtAng = angleDeg(bb, headBottom);
          const stAnchor = lerpPoint(bb, seatCluster, 0.4);
          const stAng = angleDeg(bb, seatCluster);
          return (
            <g>
              {/* Down Tube Bottle (skip interior if frame-bag covers it; place under DT if frame-bag!) */}
              <g
                transform={`translate(${dtAnchor.x}, ${dtAnchor.y}) rotate(${dtAng}) translate(0, ${
                  config.accessories['frame-bag'] ? 34 : -34
                })`}
              >
                <rect x={-52} y={-20} width={104} height={42} rx={14} fill="#dfe5e2" stroke="#8a9691" strokeWidth={2.5} />
                <rect x={44} y={-13} width={18} height={28} rx={4} fill="#25292d" />
                <rect x={60} y={-6} width={10} height={14} rx={3} fill="#ff8a4c" />
                {/* Stainless cage wireframe */}
                <path d="M -56 22 L 42 22 L 42 -16 L 12 -16 L -12 8 L -56 8 Z" fill="none" stroke="#aeb7bf" strokeWidth={4.5} strokeLinejoin="round" />
              </g>

              {/* Seat Tube Bottle (if no step-through overlap and no frame bag) */}
              {!config.accessories['frame-bag'] && !stepThrough && (
                <g transform={`translate(${stAnchor.x}, ${stAnchor.y}) rotate(${stAng}) translate(0, 34)`}>
                  <rect x={-48} y={-20} width={96} height={40} rx={13} fill="#2c3330" stroke="#626d68" strokeWidth={2.5} />
                  <rect x={40} y={-12} width={17} height={24} rx={4} fill="#cfd6dc" />
                  <path d="M -52 -20 L 38 -20 L 38 14 L 8 14 L -12 -6 L -52 -6 Z" fill="none" stroke="#aeb7bf" strokeWidth={4.5} strokeLinejoin="round" />
                </g>
              )}
            </g>
          );
        })()}

        {/* Dynamo Headlight & Tail Light */}
        {config.accessories.lights && (() => {
          const headX = config.accessories['front-rack'] ? frontAxle.x + 168 : forkCrown.x + 36;
          const headY = config.accessories['front-rack']
            ? frontAxle.y - wheelOuterR - 46
            : forkCrown.y - 10;
          const tailX = config.accessories['rear-rack']
            ? rearAxle.x - 202
            : geo.seatTubeTop.x - 28;
          const tailY = config.accessories['rear-rack']
            ? rearAxle.y - wheelOuterR - 44
            : geo.seatTubeTop.y - 36;
          return (
            <g>
              {/* Soft Headlight Cone */}
              <polygon
                points={`${headX + 16},${headY - 8} ${headX + 210},${headY - 58} ${headX + 210},${headY + 72} ${headX + 16},${headY + 10}`}
                fill="url(#headlightBeam)"
                style={{ pointerEvents: 'none' }}
              />
              {/* Bullet Dynamo Lamp */}
              <ellipse cx={headX} cy={headY} rx={20} ry={13} fill="#cfd6dc" stroke="#5b646c" strokeWidth={2.5} />
              <ellipse cx={headX + 16} cy={headY} rx={5} ry={11} fill="#fff7d6" />
              {/* Ruby Tail Light */}
              <rect x={tailX - 10} y={tailY - 12} width={16} height={24} rx={6} fill="#e03a2d" stroke="#222629" strokeWidth={2.5} />
              <circle cx={tailX - 6} cy={tailY} r={18} fill="rgba(224,58,45,0.28)" style={{ pointerEvents: 'none' }} />
            </g>
          );
        })()}
      </g>
    );
  };

  // Studio Millimeter Grid & Geometry Callouts
  const renderGridOverlay = () => {
    if (!showGrid) return null;
    const gridLines: React.ReactNode[] = [];
    const startX = Math.floor(minX / 100) * 100;
    const endX = Math.ceil(maxX / 100) * 100;

    for (let x = startX; x <= endX; x += 50) {
      const isMajor = x % 100 === 0;
      gridLines.push(
        <line
          key={`vx-${x}`}
          x1={x}
          y1={vbY}
          x2={x}
          y2={geo.groundY + 60}
          stroke="var(--grid-line)"
          strokeWidth={isMajor ? 1.8 : 0.9}
          strokeOpacity={isMajor ? 0.55 : 0.25}
        />,
      );
    }
    for (let y = geo.groundY; y >= vbY; y -= 50) {
      const mmFromGround = geo.groundY - y;
      const isMajor = mmFromGround % 100 === 0;
      gridLines.push(
        <line
          key={`hy-${y}`}
          x1={startX}
          y1={y}
          x2={endX}
          y2={y}
          stroke="var(--grid-line)"
          strokeWidth={isMajor ? 1.8 : 0.9}
          strokeOpacity={isMajor ? 0.55 : 0.25}
        />,
      );
      if (isMajor && mmFromGround > 0 && mmFromGround % 200 === 0) {
        gridLines.push(
          <text
            key={`hl-${y}`}
            x={minX + 18}
            y={y - 6}
            fill="var(--muted)"
            fontFamily="'IBM Plex Mono', monospace"
            fontSize={22}
          >
            {mmFromGround}mm
          </text>,
        );
      }
    }

    const wbY = geo.groundY + 42;
    return (
      <g style={{ pointerEvents: 'none' }}>
        {gridLines}
        {/* Wheelbase Dimension Bar */}
        <line x1={geo.rearAxle.x} y1={geo.rearAxle.y} x2={geo.rearAxle.x} y2={wbY + 12} stroke="var(--accent)" strokeWidth={2} strokeDasharray="8 6" />
        <line x1={geo.frontAxle.x} y1={geo.frontAxle.y} x2={geo.frontAxle.x} y2={wbY + 12} stroke="var(--accent)" strokeWidth={2} strokeDasharray="8 6" />
        <line x1={geo.rearAxle.x} y1={wbY} x2={geo.frontAxle.x} y2={wbY} stroke="var(--accent)" strokeWidth={2.5} />
        <rect
          x={(geo.rearAxle.x + geo.frontAxle.x) / 2 - 110}
          y={wbY - 17}
          width={220}
          height={32}
          rx={8}
          fill="var(--solid)"
          stroke="var(--accent)"
          strokeWidth={2}
        />
        <text
          x={(geo.rearAxle.x + geo.frontAxle.x) / 2}
          y={wbY + 6}
          textAnchor="middle"
          fill="var(--accent)"
          fontFamily="'IBM Plex Mono', monospace"
          fontWeight={600}
          fontSize={22}
        >
          WB {geo.wheelbaseMm}mm
        </text>

        {/* Stack & Reach guides from BB to HeadTop */}
        <line x1={geo.bb.x} y1={geo.bb.y} x2={geo.bb.x} y2={geo.headTop.y} stroke="var(--info)" strokeWidth={2} strokeDasharray="6 6" />
        <line x1={geo.bb.x} y1={geo.headTop.y} x2={geo.headTop.x} y2={geo.headTop.y} stroke="var(--info)" strokeWidth={2} strokeDasharray="6 6" />
        <text
          x={geo.bb.x + 10}
          y={(geo.bb.y + geo.headTop.y) / 2}
          fill="var(--info)"
          fontFamily="'IBM Plex Mono', monospace"
          fontSize={20}
        >
          STACK {geo.stackMm}
        </text>
        <text
          x={(geo.bb.x + geo.headTop.x) / 2}
          y={geo.headTop.y - 12}
          textAnchor="middle"
          fill="var(--info)"
          fontFamily="'IBM Plex Mono', monospace"
          fontSize={20}
        >
          REACH {geo.reachMm}
        </text>
      </g>
    );
  };

  return (
    <svg
      ref={svgRef}
      className="bike-svg"
      viewBox={`${minX} ${vbY} ${vbWidth} ${vbHeight}`}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={`Interactive SVG illustration of ${config.buildName || arch.name}`}
    >
      <defs>
        <linearGradient id="framePaintGrad" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor={framePaint.light} />
          <stop offset="52%" stopColor={framePaint.primary} />
          <stop offset="100%" stopColor={framePaint.dark} />
        </linearGradient>
        <linearGradient id="frameFadeGrad" x1="100%" y1="0%" x2="0%" y2="0%">
          <stop offset="0%" stopColor={framePaint.primary} />
          <stop offset="46%" stopColor={framePaint.primary} />
          <stop offset="68%" stopColor={framePaint.secondary} />
          <stop offset="100%" stopColor={framePaint.secondary} />
        </linearGradient>
        <linearGradient id="headlightBeam" x1="0%" y1="50%" x2="100%" y2="50%">
          <stop offset="0%" stopColor="#fff3b8" stopOpacity="0.48" />
          <stop offset="100%" stopColor="#fff3b8" stopOpacity="0" />
        </linearGradient>
        <filter id="softBlur" x="-30%" y="-60%" width="160%" height="220%">
          <feGaussianBlur stdDeviation="8" />
        </filter>
      </defs>

      {/* Millimeter Studio Grid */}
      {renderGridOverlay()}

      {/* Studio Floor Baseline */}
      <line
        x1={minX + 40}
        y1={geo.groundY + 2}
        x2={maxX - 40}
        y2={geo.groundY + 2}
        stroke="var(--line)"
        strokeWidth={2.5}
      />

      {/* Layer 1: Wheels */}
      {renderWheel(geo.rearAxle, true)}
      {renderWheel(geo.frontAxle, false)}

      {/* Layer 2: Accessories behind/around wheels & frame */}
      {renderAccessoriesBack()}

      {/* Layer 3: Brakes */}
      {renderBrakes()}

      {/* Layer 4: Saddle & Seatpost */}
      {renderSaddle()}

      {/* Layer 5: Fork & Main Frame */}
      {renderFork()}
      {renderFrame()}

      {/* Layer 6: Cockpit */}
      {renderCockpit()}

      {/* Layer 7: Drivetrain & Chain (foreground drive side) */}
      {renderDrivetrain()}
    </svg>
  );
};
