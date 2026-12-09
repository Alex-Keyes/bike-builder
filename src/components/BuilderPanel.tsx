import React, { useState } from 'react';
import {
  ACCESSORIES,
  ARCHETYPE_LIST,
  BAR_TAPE_COLORS,
  BRAKES,
  BUILD_PRESETS,
  DRIVETRAINS,
  FORK_STYLES,
  FRAME_BAG_COLORS,
  FRAME_MATERIALS,
  FRAME_SWATCHES,
  HANDLEBARS,
  METAL_FINISHES,
  PAINT_FINISHES,
  PEDALS,
  RIM_PROFILES,
  SADDLES,
  SADDLE_COLORS,
  SEATPOSTS,
  SIDEWALLS,
  STEMS,
  TIRE_TREADS,
} from '../data/catalog';
import { BRANDED_FRAMES, getFrameSpec } from '../data/frames';
import type {
  AccessoryId,
  BikeArchetypeId,
  BikeConfig,
  BuildPreset,
  TabId,
} from '../types';
import { computeBuildEstimate, formatCurrency } from '../utils/pricing';
import { checkBuildCompatibility } from '../utils/compatibility';
import { BudgetPanel } from './BudgetPanel';

interface BuilderPanelProps {
  config: BikeConfig;
  activeTab: TabId;
  onSelectTab: (tab: TabId) => void;
  onChange: (patch: Partial<BikeConfig>) => void;
  onSelectFrameModel: (frameModelId: string) => void;
  onApplyPreset: (preset: BuildPreset) => void;
}

const TABS: { id: TabId; label: string }[] = [
  { id: 'frame', label: 'Frame' },
  { id: 'wheels', label: 'Wheels' },
  { id: 'cockpit', label: 'Cockpit' },
  { id: 'drive', label: 'Drive' },
  { id: 'extras', label: 'Extras' },
  { id: 'budget', label: 'Budget' },
];

export const BuilderPanel: React.FC<BuilderPanelProps> = ({
  config,
  activeTab,
  onSelectTab,
  onChange,
  onSelectFrameModel,
  onApplyPreset,
}) => {
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'specialized' | 'cannondale' | BikeArchetypeId>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [groupBy, setGroupBy] = useState<'brand' | 'type'>('brand');
  const arch = getFrameSpec(config.frameModelId, config.archetype);
  const filteredFrames = BRANDED_FRAMES.filter((f) => {
    const matchesCat =
      categoryFilter === 'all'
        ? true
        : categoryFilter === 'specialized'
          ? f.brand.toLowerCase() === 'specialized'
          : categoryFilter === 'cannondale'
            ? f.brand.toLowerCase() === 'cannondale'
            : f.archetype === categoryFilter;
    if (!matchesCat) return false;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      f.brand.toLowerCase().includes(q) ||
      f.model.toLowerCase().includes(q) ||
      f.era.toLowerCase().includes(q)
    );
  });

  const groupedFrames = filteredFrames.reduce<Record<string, typeof filteredFrames>>((acc, item) => {
    const key =
      groupBy === 'brand'
        ? item.brand
        : ARCHETYPE_LIST.find((a) => a.id === item.archetype)?.name ?? item.archetype;
    if (!acc[key]) acc[key] = [];
    acc[key].push(item);
    return acc;
  }, {});
  const est = computeBuildEstimate(config);
  const compatIssues = checkBuildCompatibility(config);
  const badCount = compatIssues.filter((i) => i.severity === 'bad').length;
  const warnCount = compatIssues.filter((i) => i.severity === 'warn').length;
  const delta = config.budgetTarget - est.totalCost;
  const budgetStatus = delta < 0 ? 'over' : est.totalCost / Math.max(1, config.budgetTarget) >= 0.88 ? 'warn' : 'ok';
  const activeExtrasCount = Object.values(config.accessories).filter(Boolean).length;

  const toggleAccessory = (id: AccessoryId) => {
    onChange({
      accessories: {
        ...config.accessories,
        [id]: !config.accessories[id],
      },
    });
  };

  return (
    <aside className="panel" aria-label="Bike Builder Controls">
      {/* Header */}
      <div className="head">
        <div className="hrow">
          <div>
            <h1>Bike Builder</h1>
            <p>All-types custom configurator &amp; live cost estimator</p>
          </div>
          <button
            type="button"
            className={`head-budget-pill ${budgetStatus}`}
            onClick={() => onSelectTab('budget')}
            title="Open Cost Estimator & Budget Panel"
          >
            <span className="pill-total">{formatCurrency(est.totalCost)}</span>
            <span className="pill-sub">
              {delta >= 0 ? `${formatCurrency(delta)} left` : `+${formatCurrency(Math.abs(delta))} over`}
            </span>
          </button>
        </div>

        {/* Compact Preset Strip */}
        <div className="preset-strip" aria-label="Quick build presets">
          {BUILD_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              className="preset-chip"
              aria-pressed={config.buildName === p.name}
              onClick={() => onApplyPreset(p)}
            >
              {p.name}
            </button>
          ))}
        </div>
      </div>

      {/* Tabs */}
      <div className="tabs" role="tablist" aria-label="Build sections">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            type="button"
            aria-selected={activeTab === t.id}
            onClick={() => onSelectTab(t.id)}
          >
            {t.label}
            {t.id === 'extras' && activeExtrasCount > 0 && (
              <span className="n">{activeExtrasCount}</span>
            )}
            {t.id === 'budget' && (
              <span className={`n ${budgetStatus === 'over' ? 'bad' : budgetStatus === 'warn' ? 'warn' : 'ok'}`}>
                {formatCurrency(est.totalCost)}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Scrollable Tab Content */}
      <div className="scroll" role="tabpanel">
        {activeTab === 'frame' && (
          <div className="scroll-inner">
            <div className="card">
              <div className="row between">
                <p className="lbl" style={{ margin: 0 }}>
                  Frame Browser ({filteredFrames.length})
                </p>
                <div className="seg" role="group" aria-label="Group frames by">
                  <button
                    type="button"
                    aria-pressed={groupBy === 'brand'}
                    onClick={() => setGroupBy('brand')}
                  >
                    By Brand
                  </button>
                  <button
                    type="button"
                    aria-pressed={groupBy === 'type'}
                    onClick={() => setGroupBy('type')}
                  >
                    By Type
                  </button>
                </div>
              </div>
              <input
                type="search"
                className="text-input"
                placeholder="Search brand, model, or era..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              <div className="preset-strip" style={{ marginTop: 0 }}>
                <button
                  type="button"
                  className="preset-chip"
                  aria-pressed={categoryFilter === 'all'}
                  onClick={() => setCategoryFilter('all')}
                >
                  All
                </button>
                <button
                  type="button"
                  className="preset-chip"
                  aria-pressed={categoryFilter === 'specialized'}
                  onClick={() => setCategoryFilter('specialized')}
                >
                  Specialized
                </button>
                <button
                  type="button"
                  className="preset-chip"
                  aria-pressed={categoryFilter === 'cannondale'}
                  onClick={() => setCategoryFilter('cannondale')}
                >
                  Cannondale
                </button>
                {ARCHETYPE_LIST.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    className="preset-chip"
                    aria-pressed={categoryFilter === cat.id}
                    onClick={() => setCategoryFilter(cat.id)}
                  >
                    {cat.shortName}
                  </button>
                ))}
              </div>
              <div className="clist">
                {Object.entries(groupedFrames).map(([groupName, items]) => (
                  <div key={groupName} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div
                      className="lbl"
                      style={{
                        marginTop: 6,
                        paddingBottom: 2,
                        borderBottom: '1px solid var(--line)',
                      }}
                    >
                      {groupName} ({items.length})
                    </div>
                    {items.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className="citem"
                        aria-pressed={config.frameModelId === item.id}
                        onClick={() => onSelectFrameModel(item.id)}
                      >
                        <b>
                          {item.brand} {item.model}
                        </b>
                        <span className="y">{item.era}</span>
                        <span className="s">{item.tagline}</span>
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            </div>

            {arch.trims && arch.trims.length > 0 && (
              <div className="card">
                <p className="lbl">Trim Preset</p>
                <div className="preset-strip">
                  {arch.trims.map((trim) => {
                    const isActive =
                      (trim.frameColor ? config.frameColor === trim.frameColor : true) &&
                      (config.priceOverrides.frame === trim.msrp ||
                        (!config.priceOverrides.frame && trim.msrp === arch.baseFramePrice));
                    return (
                      <button
                        key={trim.id}
                        type="button"
                        className="preset-chip"
                        aria-pressed={isActive}
                        onClick={() =>
                          onChange({
                            ...(trim.frameColor ? { frameColor: trim.frameColor } : {}),
                            ...(trim.secondaryColor ? { secondaryColor: trim.secondaryColor } : {}),
                            ...(trim.paintFinish ? { paintFinish: trim.paintFinish } : {}),
                            ...(trim.frameMaterial ? { frameMaterial: trim.frameMaterial } : {}),
                            ...(trim.rimProfile ? { rimProfile: trim.rimProfile } : {}),
                            ...(trim.drivetrain ? { drivetrain: trim.drivetrain } : {}),
                            ...(trim.brakes ? { brakes: trim.brakes } : {}),
                            ...(trim.handlebar ? { handlebar: trim.handlebar } : {}),
                            ...(trim.forkStyle ? { forkStyle: trim.forkStyle } : {}),
                            priceOverrides: {
                              ...config.priceOverrides,
                              frame: trim.msrp,
                            },
                          })
                        }
                      >
                        {trim.name} · ${trim.msrp.toLocaleString()}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="card">
              <p className="lbl">Frame Material</p>
              <div className="clist">
                {FRAME_MATERIALS.map((mat) => (
                  <button
                    key={mat.id}
                    type="button"
                    className="citem"
                    aria-pressed={config.frameMaterial === mat.id}
                    onClick={() => onChange({ frameMaterial: mat.id })}
                  >
                    <b>{mat.name}</b>
                    <span className="y">{mat.multiplier}×</span>
                    <span className="s">{mat.subtitle}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="card">
              <p className="lbl">Paint &amp; Finish</p>
              <div className="seg full-seg" role="group" aria-label="Paint finish">
                {PAINT_FINISHES.map((fin) => (
                  <button
                    key={fin.id}
                    type="button"
                    aria-pressed={config.paintFinish === fin.id}
                    onClick={() => onChange({ paintFinish: fin.id })}
                  >
                    {fin.name}
                  </button>
                ))}
              </div>

              {config.paintFinish !== 'raw' && (
                <>
                  <div className="sws">
                    {FRAME_SWATCHES.map((sw) => (
                      <button
                        key={sw.name}
                        type="button"
                        className="sw"
                        title={sw.name}
                        aria-label={sw.name}
                        aria-pressed={config.frameColor.toLowerCase() === sw.hex.toLowerCase()}
                        style={{
                          background:
                            config.paintFinish === 'fade'
                              ? `linear-gradient(135deg, ${sw.hex} 48%, ${sw.secondary} 52%)`
                              : sw.hex,
                        }}
                        onClick={() =>
                          onChange({ frameColor: sw.hex, secondaryColor: sw.secondary })
                        }
                      />
                    ))}
                  </div>
                  <div className="row between">
                    <label className="pick">
                      <input
                        type="color"
                        value={config.frameColor}
                        onChange={(e) => onChange({ frameColor: e.target.value })}
                      />
                      <span>Primary</span>
                    </label>
                    {config.paintFinish === 'fade' && (
                      <label className="pick">
                        <input
                          type="color"
                          value={config.secondaryColor}
                          onChange={(e) => onChange({ secondaryColor: e.target.value })}
                        />
                        <span>Fade Tail</span>
                      </label>
                    )}
                  </div>
                </>
              )}
            </div>

            <div className="card">
              <p className="lbl">Fork Style</p>
              <div className="clist">
                {FORK_STYLES.map((fork) => (
                  <button
                    key={fork.id}
                    type="button"
                    className="citem"
                    aria-pressed={config.forkStyle === fork.id}
                    onClick={() => onChange({ forkStyle: fork.id })}
                  >
                    <b>{fork.name}</b>
                    <span className="y">
                      ~${Math.round(fork.price * est.tierMultiplier)} · {fork.weightG}g
                    </span>
                    <span className="s">{fork.subtitle}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'wheels' && (
          <div className="scroll-inner">
            <div className="card">
              <p className="lbl">Wheelset &amp; Rim Profile ({arch.wheelLabel})</p>
              <div className="clist">
                {RIM_PROFILES.map((rim) => (
                  <button
                    key={rim.id}
                    type="button"
                    className="citem"
                    aria-pressed={config.rimProfile === rim.id}
                    onClick={() => onChange({ rimProfile: rim.id })}
                  >
                    <b>{rim.name}</b>
                    <span className="y">
                      ~${Math.round(rim.price * est.tierMultiplier)} · {rim.weightG}g
                    </span>
                    <span className="s">{rim.subtitle}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="card">
              <p className="lbl">Rim &amp; Hub Finish</p>
              <div className="seg full-seg">
                {METAL_FINISHES.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    aria-pressed={config.rimFinish === m.id}
                    onClick={() => onChange({ rimFinish: m.id })}
                  >
                    {m.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="card">
              <div className="sl">
                <label className="lbl" htmlFor="tire-width-slider" style={{ margin: 0 }}>
                  Tire Width
                </label>
                <output htmlFor="tire-width-slider">
                  {config.tireWidthMm} mm ({(config.tireWidthMm / 25.4).toFixed(2)}&quot;)
                </output>
              </div>
              <input
                id="tire-width-slider"
                type="range"
                min={arch.minTireMm}
                max={arch.maxTireMm}
                step={1}
                value={config.tireWidthMm}
                onChange={(e) => onChange({ tireWidthMm: Number(e.target.value) })}
              />
              <div className="row between small muted">
                <span>{arch.minTireMm}mm (Fast)</span>
                <span>{arch.maxTireMm}mm (Max Clearance)</span>
              </div>
            </div>

            <div className="card">
              <p className="lbl">Tire Sidewall</p>
              <div className="seg full-seg">
                {SIDEWALLS.map((sw) => (
                  <button
                    key={sw.id}
                    type="button"
                    aria-pressed={config.sidewall === sw.id}
                    onClick={() => onChange({ sidewall: sw.id })}
                  >
                    {sw.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="card">
              <p className="lbl">Tire Tread</p>
              <div className="clist">
                {TIRE_TREADS.map((tread) => (
                  <button
                    key={tread.id}
                    type="button"
                    className="citem"
                    aria-pressed={config.tireTread === tread.id}
                    onClick={() => onChange({ tireTread: tread.id })}
                  >
                    <b>{tread.name}</b>
                    <span className="y">~${Math.round(tread.price * est.tierMultiplier)}</span>
                    <span className="s">{tread.subtitle}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'cockpit' && (
          <div className="scroll-inner">
            <div className="card">
              <p className="lbl">Handlebars</p>
              <div className="clist">
                {HANDLEBARS.map((bar) => (
                  <button
                    key={bar.id}
                    type="button"
                    className="citem"
                    aria-pressed={config.handlebar === bar.id}
                    onClick={() => onChange({ handlebar: bar.id })}
                  >
                    <b>{bar.name}</b>
                    <span className="y">~${Math.round(bar.price * est.tierMultiplier)}</span>
                    <span className="s">{bar.subtitle}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="card">
              <p className="lbl">Bar Tape / Grips Color</p>
              <div className="sws">
                {BAR_TAPE_COLORS.map((c) => (
                  <button
                    key={c.name}
                    type="button"
                    className="sw"
                    title={c.name}
                    aria-label={c.name}
                    aria-pressed={config.barTapeColor.toLowerCase() === c.hex.toLowerCase()}
                    style={{ background: c.hex }}
                    onClick={() => onChange({ barTapeColor: c.hex })}
                  />
                ))}
              </div>
            </div>

            <div className="card">
              <p className="lbl">Stem Style</p>
              <div className="seg full-seg">
                {STEMS.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    aria-pressed={config.stemStyle === s.id}
                    onClick={() => onChange({ stemStyle: s.id })}
                  >
                    {s.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="card">
              <p className="lbl">Saddle</p>
              <div className="clist">
                {SADDLES.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className="citem"
                    aria-pressed={config.saddleStyle === s.id}
                    onClick={() => onChange({ saddleStyle: s.id })}
                  >
                    <b>{s.name}</b>
                    <span className="y">~${Math.round(s.price * est.tierMultiplier)}</span>
                    <span className="s">{s.subtitle}</span>
                  </button>
                ))}
              </div>
              <p className="lbl" style={{ marginTop: 6 }}>
                Saddle Color
              </p>
              <div className="sws">
                {SADDLE_COLORS.map((c) => (
                  <button
                    key={c.name}
                    type="button"
                    className="sw"
                    title={c.name}
                    aria-label={c.name}
                    aria-pressed={config.saddleColor.toLowerCase() === c.hex.toLowerCase()}
                    style={{ background: c.hex }}
                    onClick={() => onChange({ saddleColor: c.hex })}
                  />
                ))}
              </div>
            </div>

            <div className="card">
              <p className="lbl">Seatpost</p>
              <div className="seg full-seg">
                {SEATPOSTS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={config.seatpostStyle === p.id}
                    onClick={() => onChange({ seatpostStyle: p.id })}
                  >
                    {p.name.split(' ')[0]}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'drive' && (
          <div className="scroll-inner">
            <div className="card">
              <div className="row between">
                <p className="lbl" style={{ margin: 0 }}>
                  Compatibility Check
                </p>
                <span
                  className={`cap-cost-badge ${badCount > 0 ? 'over' : warnCount > 0 ? 'warn' : 'ok'}`}
                  style={{ cursor: 'default', fontSize: 11, padding: '3px 7px' }}
                >
                  {badCount > 0
                    ? `${badCount} conflict${badCount > 1 ? 's' : ''}`
                    : warnCount > 0
                      ? `${warnCount} note${warnCount > 1 ? 's' : ''}`
                      : 'All compatible'}
                </span>
              </div>
              <div className="clist">
                {compatIssues.map((issue) => (
                  <div
                    key={issue.id}
                    className="citem"
                    style={{
                      cursor: 'default',
                      borderColor:
                        issue.severity === 'bad'
                          ? 'var(--bad)'
                          : issue.severity === 'warn'
                            ? 'var(--warn)'
                            : 'var(--line)',
                    }}
                  >
                    <b>
                      {issue.severity === 'ok' ? '✓ ' : issue.severity === 'warn' ? '⚠ ' : '✕ '}
                      {issue.title}
                    </b>
                    <span className="s">{issue.detail}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="card">
              <p className="lbl">Drivetrain</p>
              <div className="clist">
                {DRIVETRAINS.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    className="citem"
                    aria-pressed={config.drivetrain === d.id}
                    onClick={() => onChange({ drivetrain: d.id })}
                  >
                    <b>{d.name}</b>
                    <span className="y">~${Math.round(d.price * est.tierMultiplier)}</span>
                    <span className="s">{d.subtitle}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="card">
              <p className="lbl">Crankset Finish</p>
              <div className="seg full-seg">
                {METAL_FINISHES.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    aria-pressed={config.crankFinish === m.id}
                    onClick={() => onChange({ crankFinish: m.id })}
                  >
                    {m.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="card">
              <p className="lbl">Brakes</p>
              <div className="clist">
                {BRAKES.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    className="citem"
                    aria-pressed={config.brakes === b.id}
                    onClick={() => onChange({ brakes: b.id })}
                  >
                    <b>{b.name}</b>
                    <span className="y">
                      {b.price === 0 ? '$0' : `~$${Math.round(b.price * est.tierMultiplier)}`}
                    </span>
                    <span className="s">{b.subtitle}</span>
                  </button>
                ))}
              </div>
              {config.brakes === 'brakeless' && config.drivetrain !== 'fixed' && (
                <div className="compat-warn">
                  Heads-up: Brakeless setups only safely pair with a <strong>Fixed-Gear</strong> drivetrain!
                </div>
              )}
            </div>

            <div className="card">
              <p className="lbl">Pedals</p>
              <div className="clist">
                {PEDALS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="citem"
                    aria-pressed={config.pedals === p.id}
                    onClick={() => onChange({ pedals: p.id })}
                  >
                    <b>{p.name}</b>
                    <span className="y">~${Math.round(p.price * est.tierMultiplier)}</span>
                    <span className="s">{p.subtitle}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'extras' && (
          <div className="scroll-inner">
            <div className="card">
              <p className="lbl">Racks, Fenders, Bags &amp; Lights</p>
              <p className="small muted">Toggle accessories to see them mounted directly onto your frame geometry.</p>
              <div className="clist">
                {ACCESSORIES.map((acc) => {
                  const active = Boolean(config.accessories[acc.id]);
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      className="citem"
                      aria-pressed={active}
                      onClick={() => toggleAccessory(acc.id)}
                    >
                      <b>
                        {active ? '✓ ' : '+ '}
                        {acc.name}
                      </b>
                      <span className="y">~${Math.round(acc.price * est.tierMultiplier)}</span>
                      <span className="s">{acc.subtitle}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {config.accessories.fenders && (
              <div className="card">
                <p className="lbl">Fender Finish</p>
                <div className="seg full-seg">
                  <button
                    type="button"
                    aria-pressed={config.fenderFinish === 'silver'}
                    onClick={() => onChange({ fenderFinish: 'silver' })}
                  >
                    Fluted Silver
                  </button>
                  <button
                    type="button"
                    aria-pressed={config.fenderFinish === 'black'}
                    onClick={() => onChange({ fenderFinish: 'black' })}
                  >
                    Matte Black
                  </button>
                </div>
              </div>
            )}

            {config.accessories['frame-bag'] && (
              <div className="card">
                <p className="lbl">Frame Bag Fabric</p>
                <div className="sws">
                  {FRAME_BAG_COLORS.map((c) => (
                    <button
                      key={c.name}
                      type="button"
                      className="sw"
                      title={c.name}
                      aria-label={c.name}
                      aria-pressed={config.frameBagColor.toLowerCase() === c.hex.toLowerCase()}
                      style={{ background: c.hex }}
                      onClick={() => onChange({ frameBagColor: c.hex })}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'budget' && (
          <BudgetPanel
            config={config}
            onChange={onChange}
            onApplyPreset={onApplyPreset}
            onJumpTab={onSelectTab}
          />
        )}
      </div>
    </aside>
  );
};
