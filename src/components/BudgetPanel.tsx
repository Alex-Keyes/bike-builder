import React, { useState } from 'react';
import { Check, Copy, Download, RotateCcw } from 'lucide-react';
import { BUILD_PRESETS, BUILD_TIERS } from '../data/catalog';
import type { BikeConfig, BuildPreset, BuildTierId, CostLineId, TabId } from '../types';
import { buildSpecMarkdown, computeBuildEstimate, formatCurrency, formatWeight } from '../utils/pricing';

interface BudgetPanelProps {
  config: BikeConfig;
  onChange: (patch: Partial<BikeConfig>) => void;
  onApplyPreset: (preset: BuildPreset) => void;
  onJumpTab: (tab: TabId) => void;
}

const BUDGET_QUICK_TARGETS = [600, 1200, 1800, 2500, 3500];

export const BudgetPanel: React.FC<BudgetPanelProps> = ({
  config,
  onChange,
  onApplyPreset,
  onJumpTab,
}) => {
  const [copied, setCopied] = useState(false);
  const estimate = computeBuildEstimate(config);
  const weight = formatWeight(estimate.totalWeightG);

  const ratio = config.budgetTarget > 0 ? estimate.totalCost / config.budgetTarget : 1;
  const clampedPct = Math.min(100, Math.max(0, ratio * 100));
  const delta = config.budgetTarget - estimate.totalCost;
  const budgetState = delta < 0 ? 'over' : ratio >= 0.88 ? 'warn' : 'ok';

  const handlePriceOverride = (id: CostLineId, raw: string) => {
    const next = { ...config.priceOverrides };
    if (raw.trim() === '') {
      delete next[id];
    } else {
      const parsed = Number(raw);
      if (!Number.isNaN(parsed) && parsed >= 0) {
        next[id] = Math.round(parsed);
      }
    }
    onChange({ priceOverrides: next });
  };

  const handleClearOverride = (id: CostLineId) => {
    const next = { ...config.priceOverrides };
    delete next[id];
    onChange({ priceOverrides: next });
  };

  const handleToggleOwned = (id: CostLineId) => {
    const next = { ...config.ownedParts };
    next[id] = !next[id];
    onChange({ ownedParts: next });
  };

  const handleCopySpec = async () => {
    const text = buildSpecMarkdown(config);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      buildName: config.buildName,
      totalCostUsd: estimate.totalCost,
      budgetTargetUsd: config.budgetTarget,
      estimatedWeightKg: Number((estimate.totalWeightG / 1000).toFixed(2)),
      breakdown: estimate.lines,
      config,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(config.buildName || 'bike-build').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const activeTier = BUILD_TIERS.find((t) => t.id === config.tier) ?? BUILD_TIERS[2];
  const hasAnyOverride =
    Object.keys(config.priceOverrides).length > 0 ||
    Object.values(config.ownedParts).some(Boolean);

  return (
    <div className="scroll-inner">
      {/* Budget Summary Hero Card */}
      <div className="card budget-hero">
        <div className="row between">
          <div>
            <p className="lbl">Estimated Build Total</p>
            <div className="big-price">{formatCurrency(estimate.totalCost)}</div>
          </div>
          <div className="right-align">
            <p className="lbl">Est. Weight</p>
            <div className="mono-metric">{weight.kg}</div>
            <div className="small muted">{weight.lbs}</div>
          </div>
        </div>

        {/* Budget Progress Bar */}
        <div className="budget-meter">
          <div className="row between small">
            <span className={`status-text ${budgetState}`}>
              {delta >= 0
                ? `${formatCurrency(delta)} under target`
                : `${formatCurrency(Math.abs(delta))} over target`}
            </span>
            <span className="mono muted">{Math.round(ratio * 100)}% of {formatCurrency(config.budgetTarget)}</span>
          </div>
          <div className="meter-track" role="progressbar" aria-valuenow={Math.round(clampedPct)} aria-valuemin={0} aria-valuemax={100}>
            <div className={`meter-fill ${budgetState}`} style={{ width: `${clampedPct}%` }} />
          </div>
          {estimate.ownedSavings > 0 && (
            <div className="small savings-note">
              Parts-bin savings: <strong>{formatCurrency(estimate.ownedSavings)}</strong> already owned
            </div>
          )}
        </div>

        {/* Budget Target Control */}
        <div>
          <label className="lbl" htmlFor="budget-target-input">
            Budget Target (USD)
          </label>
          <div className="row">
            <div className="currency-input-wrap" style={{ flex: '1 1 120px' }}>
              <span>$</span>
              <input
                id="budget-target-input"
                type="number"
                min={100}
                max={25000}
                step={50}
                value={config.budgetTarget}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (!Number.isNaN(v) && v >= 0) onChange({ budgetTarget: v });
                }}
              />
            </div>
            <div className="row" style={{ gap: 4 }}>
              {BUDGET_QUICK_TARGETS.map((amt) => (
                <button
                  key={amt}
                  type="button"
                  className="btn xs"
                  aria-pressed={config.budgetTarget === amt}
                  onClick={() => onChange({ budgetTarget: amt })}
                >
                  ${amt >= 1000 ? `${(amt / 1000).toFixed(amt % 1000 === 0 ? 0 : 1)}k` : amt}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Condition / Tier Selector */}
      <div className="card">
        <p className="lbl">Parts Condition / Build Tier</p>
        <div className="seg full-seg" role="group" aria-label="Build tier">
          {BUILD_TIERS.map((tier) => (
            <button
              key={tier.id}
              type="button"
              aria-pressed={config.tier === tier.id}
              onClick={() => onChange({ tier: tier.id as BuildTierId })}
            >
              {tier.shortName}
            </button>
          ))}
        </div>
        <p className="small muted">{activeTier.note}</p>
      </div>

      {/* Itemized Build Sheet */}
      <div className="card">
        <div className="row between">
          <p className="lbl" style={{ margin: 0 }}>
            Itemized Parts & Pricing ({estimate.lines.length})
          </p>
          {hasAnyOverride && (
            <button
              type="button"
              className="link-btn"
              onClick={() => onChange({ priceOverrides: {}, ownedParts: {} })}
            >
              <RotateCcw size={12} /> Reset all
            </button>
          )}
        </div>
        <p className="small muted">
          Click any price to enter your real quote, or toggle <strong>Own</strong> to mark parts-bin items $0.
        </p>

        <div className="cost-list">
          {estimate.lines.map((line) => (
            <div key={line.id} className={`cost-row ${line.isOwned ? 'owned' : ''}`}>
              <div className="cost-info">
                <button
                  type="button"
                  className="cost-cat-btn"
                  onClick={() => onJumpTab(line.tab)}
                  title={`Edit ${line.category}`}
                >
                  {line.category}
                </button>
                <div className="cost-label">{line.label}</div>
              </div>

              <div className="cost-controls">
                <button
                  type="button"
                  className={`own-pill ${line.isOwned ? 'active' : ''}`}
                  aria-pressed={line.isOwned}
                  onClick={() => handleToggleOwned(line.id)}
                  title="Mark as already owned ($0)"
                >
                  {line.isOwned ? 'Owned $0' : 'Own'}
                </button>

                <div className="price-edit-wrap">
                  <span className="dollar">$</span>
                  <input
                    type="number"
                    min={0}
                    max={15000}
                    step={5}
                    aria-label={`${line.category} price`}
                    disabled={line.isOwned}
                    value={line.isOwned ? 0 : line.effectivePrice}
                    onChange={(e) => handlePriceOverride(line.id, e.target.value)}
                  />
                  {line.isOverridden && !line.isOwned && (
                    <button
                      type="button"
                      className="reset-price-btn"
                      title={`Reset to est. ${formatCurrency(line.estimatedPrice)}`}
                      onClick={() => handleClearOverride(line.id)}
                    >
                      ×
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Build Name & Export */}
      <div className="card">
        <label className="lbl" htmlFor="build-name-input">
          Build Name & Export
        </label>
        <input
          id="build-name-input"
          className="text-input"
          type="text"
          value={config.buildName}
          placeholder="My Custom Bike Build"
          onChange={(e) => onChange({ buildName: e.target.value })}
        />
        <div className="grid2">
          <button type="button" className="btn primary icon-btn" onClick={handleCopySpec}>
            {copied ? <Check size={15} /> : <Copy size={15} />}
            {copied ? 'Copied Spec!' : 'Copy Spec & Budget'}
          </button>
          <button type="button" className="btn icon-btn" onClick={handleDownloadJson}>
            <Download size={15} />
            Export JSON
          </button>
        </div>
      </div>

      {/* Quick Presets */}
      <div className="card">
        <p className="lbl">Quick Build Presets</p>
        <div className="clist">
          {BUILD_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="citem"
              aria-pressed={config.buildName === preset.name}
              onClick={() => onApplyPreset(preset)}
            >
              <b>{preset.name}</b>
              <span className="y">{preset.priceBadge}</span>
              <span className="s">{preset.tagline}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
