import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Grid3x3,
  Maximize2,
  Minimize2,
  Moon,
  Play,
  Square,
  Sun,
} from 'lucide-react';
import { BikeStage } from './components/BikeStage';
import { BuilderPanel } from './components/BuilderPanel';
import { DEFAULT_CONFIG } from './data/catalog';
import { getFrameSpec } from './data/frames';
import { computeBikeGeometry } from './geometry/bikeGeometry';
import type { BikeConfig, BuildPreset, TabId } from './types';
import { computeBuildEstimate, formatCurrency, formatWeight } from './utils/pricing';

const STORAGE_KEY = 'bike-builder-config-v1';

function loadInitialConfig(): BikeConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_CONFIG;
    const parsed = JSON.parse(raw) as Partial<BikeConfig>;
    return {
      ...DEFAULT_CONFIG,
      ...parsed,
      accessories: {
        ...DEFAULT_CONFIG.accessories,
        ...(parsed.accessories ?? {}),
      },
      priceOverrides: parsed.priceOverrides ?? {},
      ownedParts: parsed.ownedParts ?? {},
    };
  } catch {
    return DEFAULT_CONFIG;
  }
}

export const App: React.FC = () => {
  const [config, setConfig] = useState<BikeConfig>(loadInitialConfig);
  const [activeTab, setActiveTab] = useState<TabId>('frame');
  const [showGrid, setShowGrid] = useState(false);
  const [isSpinning, setIsSpinning] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });
  const [toast, setToast] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    } catch {
      // ignore storage quota errors
    }
  }, [config]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('bb-theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2200);
  };

  const handleChange = (patch: Partial<BikeConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }));
  };

  const handleSelectFrameModel = (frameModelId: string) => {
    const spec = getFrameSpec(frameModelId);
    const archId = spec.archetype;
    setConfig((prev) => ({
      ...prev,
      buildName: `${spec.brand} ${spec.model}`,
      archetype: archId,
      frameModelId: spec.id,
      frameMaterial: spec.defaultMaterial,
      frameColor: spec.defaultColor,
      secondaryColor: spec.defaultSecondary,
      paintFinish: spec.defaultFinish,
      forkStyle: spec.recommendedFork,
      rimProfile: spec.recommendedRim,
      rimFinish: archId === 'road' || archId === 'gravel' ? 'black' : archId === 'touring' ? 'bronze' : 'silver',
      tireWidthMm: spec.defaultTireMm,
      tireTread: spec.recommendedTread,
      sidewall: spec.recommendedSidewall,
      handlebar: spec.recommendedBar,
      stemStyle: spec.recommendedStem,
      saddleStyle: spec.recommendedSaddle,
      seatpostStyle: archId === 'road' || archId === 'gravel' ? 'black' : 'silver',
      drivetrain: spec.recommendedDrive,
      crankFinish: archId === 'road' || archId === 'gravel' ? 'black' : 'silver',
      brakes: spec.recommendedBrakes,
      pedals:
        archId === 'track'
          ? 'track-cage'
          : archId === 'road' || archId === 'gravel'
            ? 'clipless'
            : 'platform',
      accessories:
        archId === 'xbike'
          ? { 'front-rack': true, basket: true, 'rear-rack': false, fenders: true, 'frame-bag': false, 'bottle-cages': true, lights: false }
          : archId === 'touring'
            ? { 'front-rack': true, basket: false, 'rear-rack': true, fenders: true, 'frame-bag': true, 'bottle-cages': true, lights: true }
            : archId === 'city'
              ? { 'front-rack': false, basket: true, 'rear-rack': true, fenders: true, 'frame-bag': false, 'bottle-cages': false, lights: true }
              : archId === 'gravel'
                ? { 'front-rack': false, basket: false, 'rear-rack': false, fenders: false, 'frame-bag': true, 'bottle-cages': true, lights: false }
                : { 'front-rack': false, basket: false, 'rear-rack': false, fenders: false, 'frame-bag': false, 'bottle-cages': archId === 'road', lights: false },
      priceOverrides: {},
    }));
  };

  const handleApplyPreset = (preset: BuildPreset) => {
    setConfig((prev) => ({
      ...DEFAULT_CONFIG,
      ...prev,
      ...preset.config,
      accessories: {
        ...DEFAULT_CONFIG.accessories,
        ...(preset.config.accessories ?? {}),
      },
      priceOverrides: preset.config.priceOverrides ?? {},
      ownedParts: preset.config.ownedParts ?? {},
    }));
    showToast(`Loaded preset: ${preset.name}`);
  };

  const handleSnapshot = () => {
    const svgEl = svgRef.current;
    if (!svgEl) return;

    const clone = svgEl.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    const serialized = new XMLSerializer().serializeToString(clone);
    const svgBlob = new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);

    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 1600;
      canvas.height = 1000;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = theme === 'dark' ? '#171c1a' : '#e6e8e4';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const pngUrl = canvas.toDataURL('image/png');
        const a = document.createElement('a');
        a.href = pngUrl;
        a.download = `${(config.buildName || 'bike-build').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`;
        a.click();
        showToast('Saved 2D PNG studio snapshot!');
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  const arch = getFrameSpec(config.frameModelId, config.archetype);
  const geo = useMemo(() => computeBikeGeometry(config), [config]);
  const est = useMemo(() => computeBuildEstimate(config), [config]);
  const weight = formatWeight(est.totalWeightG);
  const delta = config.budgetTarget - est.totalCost;
  const budgetClass = delta < 0 ? 'over' : est.totalCost / Math.max(1, config.budgetTarget) >= 0.88 ? 'warn' : 'ok';

  return (
    <div className={`app-shell ${isFullscreen ? 'full' : ''}`}>
      {/* Interactive 2D SVG Studio Stage */}
      <main id="stage" aria-label="Interactive 2D bike studio stage">
        <div className="stage-canvas-wrap">
          <BikeStage
            config={config}
            showGrid={showGrid}
            isSpinning={isSpinning}
            svgRef={svgRef}
            onSelectPart={(tab) => {
              if (isFullscreen) setIsFullscreen(false);
              setActiveTab(tab);
            }}
          />
        </div>

        {/* Floating Build Caption */}
        <div className="cap" aria-live="polite">
          <div className="cap-title-row">
            <b>{config.buildName || arch.name}</b>
            <button
              type="button"
              className={`cap-cost-badge ${budgetClass}`}
              onClick={() => {
                if (isFullscreen) setIsFullscreen(false);
                setActiveTab('budget');
              }}
            >
              {formatCurrency(est.totalCost)}
            </button>
          </div>
          <div className="cap-meta">
            <span>{arch.wheelLabel}</span>
            <span>·</span>
            <span>{config.tireWidthMm}mm {config.sidewall}</span>
            <span>·</span>
            <span>WB {geo.wheelbaseMm}mm</span>
            <span>·</span>
            <span>{weight.kg} ({weight.lbs})</span>
          </div>
          <div className="cap-hint">Click any bike part to jump to its configurator</div>
        </div>

        {/* Toast Notification */}
        {toast && <div className="toast">{toast}</div>}

        {/* Floating Studio HUD */}
        <div className="hud">
          <div className="hudbox">
            <button
              type="button"
              className="btn icon-btn"
              aria-pressed={isSpinning}
              onClick={() => setIsSpinning((s) => !s)}
              title="Pedal & spin drivetrain"
            >
              {isSpinning ? <Square size={14} /> : <Play size={14} />}
              <span>Spin</span>
            </button>
            <button
              type="button"
              className="btn icon-btn"
              aria-pressed={showGrid}
              onClick={() => setShowGrid((g) => !g)}
              title="Toggle millimeter geometry grid & stack/reach"
            >
              <Grid3x3 size={14} />
              <span>Grid</span>
            </button>
            <button
              type="button"
              className="btn icon-only"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              title={theme === 'dark' ? 'Switch to light studio' : 'Switch to dark studio'}
              aria-label="Toggle light or dark theme"
            >
              {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
            </button>
            <button
              type="button"
              className="btn icon-only"
              onClick={handleSnapshot}
              title="Download PNG snapshot"
              aria-label="Download PNG snapshot"
            >
              <Camera size={15} />
            </button>
            <button
              type="button"
              className="btn icon-only"
              aria-pressed={isFullscreen}
              onClick={() => setIsFullscreen((f) => !f)}
              title={isFullscreen ? 'Show builder panel' : 'Full-screen studio view'}
              aria-label="Toggle full-screen view"
            >
              {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            </button>
          </div>
        </div>
      </main>

      {/* Right Side Builder & Cost Estimator Panel */}
      <BuilderPanel
        config={config}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onChange={handleChange}
        onSelectFrameModel={handleSelectFrameModel}
        onApplyPreset={handleApplyPreset}
      />
    </div>
  );
};
export default App;
