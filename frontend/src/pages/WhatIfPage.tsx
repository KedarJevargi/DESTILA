import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, RotateCcw, Search, Sparkles, Zap } from "lucide-react";
import { api, fmtINR, fmtNum, fmtPct, monthLabel } from "../api/client";
import type { WhatIfOptionsResponse, WhatIfRequest, WhatIfResponse } from "../types";

interface Props {
  asOfDate: string;
  month: string;
  horizon: string;
  includeCancelled: boolean;
  reconcileStock: boolean;
  useMl: boolean;
  initialPreset: Partial<WhatIfRequest> | null;
  onClearPreset: () => void;
}

export function WhatIfPage({
  asOfDate,
  month,
  horizon,
  includeCancelled,
  reconcileStock,
  useMl,
  initialPreset,
  onClearPreset,
}: Props) {
  const [options, setOptions] = useState<WhatIfOptionsResponse | null>(null);
  const [markArrived, setMarkArrived] = useState<string[]>([]);
  const [approvePos, setApprovePos] = useState<string[]>([]);
  const [approveBoms, setApproveBoms] = useState<string[]>([]);
  const [expediteDays, setExpediteDays] = useState<Record<string, number>>({});
  const [deferLines, setDeferLines] = useState<Record<string, string>>({});
  const [extraStock, setExtraStock] = useState<{ so_id: string; rm_code: string; qty: number }[]>([]);
  const [result, setResult] = useState<WhatIfResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);

  const [pickerSearch, setPickerSearch] = useState<string>("");
  const [pickOpenPo, setPickOpenPo] = useState<string>("");
  const [pickDraftPo, setPickDraftPo] = useState<string>("");
  const [pickBom, setPickBom] = useState<string>("");
  const [pickDeferLine, setPickDeferLine] = useState<string>("");
  const [deferDate, setDeferDate] = useState<string>("2027-01-15");

  useEffect(() => {
    api.whatIfOptions(asOfDate, month).then((res) => {
      setOptions(res);
      if (res.open_po_lines[0]) setPickOpenPo(res.open_po_lines[0].po_line_id || res.open_po_lines[0].po_id);
      if (res.draft_pos[0]) setPickDraftPo(res.draft_pos[0].po_id);
      if (res.pending_boms[0]) setPickBom(res.pending_boms[0].fg_code);
      if (res.defer_candidates[0]) setPickDeferLine(res.defer_candidates[0].plan_line_id);
    });
  }, [asOfDate, month]);

  const filteredOptions = useMemo(() => {
    if (!options) return null;
    const q = pickerSearch.trim().toLowerCase();
    if (!q) return options;
    return {
      open_po_lines: options.open_po_lines.filter(
        (o) =>
          o.po_id.toLowerCase().includes(q) ||
          (o.po_line_id || "").toLowerCase().includes(q) ||
          o.so_id.toLowerCase().includes(q) ||
          o.rm_code.toLowerCase().includes(q) ||
          o.vendor_name.toLowerCase().includes(q)
      ),
      draft_pos: options.draft_pos.filter(
        (d) =>
          d.po_id.toLowerCase().includes(q) ||
          d.so_id.toLowerCase().includes(q) ||
          d.rm_code.toLowerCase().includes(q) ||
          d.vendor_name.toLowerCase().includes(q)
      ),
      pending_boms: options.pending_boms.filter(
        (b) => b.fg_code.toLowerCase().includes(q) || b.fg_name.toLowerCase().includes(q)
      ),
      defer_candidates: options.defer_candidates.filter(
        (c) =>
          c.plan_line_id.toLowerCase().includes(q) ||
          c.so_id.toLowerCase().includes(q) ||
          c.fg_code.toLowerCase().includes(q)
      ),
    };
  }, [options, pickerSearch]);

  useEffect(() => {
    if (!filteredOptions) return;
    if (filteredOptions.open_po_lines.length > 0 && !filteredOptions.open_po_lines.some((o) => (o.po_line_id || o.po_id) === pickOpenPo)) {
      setPickOpenPo(filteredOptions.open_po_lines[0].po_line_id || filteredOptions.open_po_lines[0].po_id);
    }
    if (filteredOptions.draft_pos.length > 0 && !filteredOptions.draft_pos.some((d) => d.po_id === pickDraftPo)) {
      setPickDraftPo(filteredOptions.draft_pos[0].po_id);
    }
    if (filteredOptions.pending_boms.length > 0 && !filteredOptions.pending_boms.some((b) => b.fg_code === pickBom)) {
      setPickBom(filteredOptions.pending_boms[0].fg_code);
    }
    if (filteredOptions.defer_candidates.length > 0 && !filteredOptions.defer_candidates.some((c) => c.plan_line_id === pickDeferLine)) {
      setPickDeferLine(filteredOptions.defer_candidates[0].plan_line_id);
    }
  }, [filteredOptions, pickOpenPo, pickDraftPo, pickBom, pickDeferLine]);

  useEffect(() => {
    if (!initialPreset) return;
    setMarkArrived(initialPreset.mark_po_arrived || []);
    setApprovePos(initialPreset.approve_po_ids || []);
    setApproveBoms(initialPreset.approve_bom_fgs || []);
    setExpediteDays(initialPreset.expedite_po_days || {});
    setDeferLines(initialPreset.defer_plan_lines || {});
    setExtraStock(initialPreset.extra_stock || []);
    onClearPreset();
  }, [initialPreset, onClearPreset]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .simulateWhatIf({
        as_of_date: asOfDate,
        month,
        horizon,
        include_cancelled: includeCancelled,
        reconcile_missing_snapshots: reconcileStock,
        use_ml: useMl,
        mark_po_arrived: markArrived,
        expedite_po_days: expediteDays,
        approve_po_ids: approvePos,
        approve_bom_fgs: approveBoms,
        defer_plan_lines: deferLines,
        extra_stock: extraStock,
      })
      .then((res) => {
        if (!cancelled) setResult(res);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [asOfDate, month, horizon, includeCancelled, reconcileStock, useMl, markArrived, expediteDays, approvePos, approveBoms, deferLines, extraStock]);

  const resetAll = () => {
    setMarkArrived([]);
    setApprovePos([]);
    setApproveBoms([]);
    setExpediteDays({});
    setDeferLines({});
    setExtraStock([]);
  };

  const applyPlaybook = (kind: "top3" | "drafts" | "iqc" | "boms") => {
    if (!options) return;
    if (kind === "top3") {
      const ids = options.open_po_lines.slice(0, 3).map((o) => o.po_line_id || o.po_id);
      setMarkArrived((prev) => Array.from(new Set([...prev, ...ids])));
    } else if (kind === "drafts") {
      const ids = options.draft_pos.map((d) => d.po_id);
      setApprovePos((prev) => Array.from(new Set([...prev, ...ids])));
    } else if (kind === "iqc") {
      const ids = options.open_po_lines
        .filter((o) => o.stage.toLowerCase().includes("iqc"))
        .map((o) => o.po_line_id || o.po_id);
      setMarkArrived((prev) => Array.from(new Set([...prev, ...ids])));
    } else if (kind === "boms") {
      const ids = options.pending_boms.map((b) => b.fg_code);
      setApproveBoms((prev) => Array.from(new Set([...prev, ...ids])));
    }
  };

  const hasChanges =
    markArrived.length > 0 ||
    approvePos.length > 0 ||
    approveBoms.length > 0 ||
    Object.keys(expediteDays).length > 0 ||
    Object.keys(deferLines).length > 0 ||
    extraStock.length > 0;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="card" style={{ padding: "14px 18px" }}>
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 20 }}>
              What-If Scenario Workbench · {monthLabel(month)} (as of {asOfDate})
            </h2>
            <div style={{ fontSize: 13, color: "var(--muted)" }}>
              Non-destructive simulation: test playbooks, clearing POs, approving drafts/BOMs, expediting suppliers, or deferring builds.
            </div>
          </div>
          {hasChanges && (
            <button type="button" className="btn" onClick={resetAll}>
              <RotateCcw size={14} /> Reset Scenario
            </button>
          )}
        </div>
      </div>

      <div className="grid g2" style={{ alignItems: "start" }}>
        <div className="card" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div className="card-title" style={{ margin: 0 }}>
            1-Click Playbooks &amp; Interventions
          </div>

          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button type="button" className="pill-btn" onClick={() => applyPlaybook("top3")} disabled={!options?.open_po_lines.length}>
              <Zap size={12} style={{ verticalAlign: "text-bottom", marginRight: 4 }} />
              Clear Top 3 Critical POs
            </button>
            <button type="button" className="pill-btn" onClick={() => applyPlaybook("drafts")} disabled={!options?.draft_pos.length}>
              Approve All Draft POs ({options?.draft_pos.length || 0})
            </button>
            <button type="button" className="pill-btn" onClick={() => applyPlaybook("iqc")} disabled={!options?.open_po_lines.length}>
              Clear All IQC Holds
            </button>
            {options && options.pending_boms.length > 0 && (
              <button type="button" className="pill-btn" onClick={() => applyPlaybook("boms")}>
                Approve All Pending BOMs ({options.pending_boms.length})
              </button>
            )}
          </div>

          <div style={{ position: "relative" }}>
            <Search size={13} style={{ position: "absolute", left: 10, top: 9, color: "var(--muted)" }} />
            <input
              type="text"
              className="ctrl-input"
              style={{ width: "100%", paddingLeft: 28 }}
              placeholder="Filter dropdowns by PO, SO, RM, FG, or supplier..."
              value={pickerSearch}
              onChange={(e) => setPickerSearch(e.target.value)}
            />
          </div>

          <div>
            <div style={{ fontWeight: 600, marginBottom: 5 }}>1. Mark Open PO / IQC Line Arrived &amp; QC Passed</div>
            <div style={{ display: "flex", gap: 8 }}>
              <select className="ctrl-select" style={{ flex: 1 }} value={pickOpenPo} onChange={(e) => setPickOpenPo(e.target.value)}>
                {(filteredOptions?.open_po_lines || []).map((o) => {
                  const id = o.po_line_id || o.po_id;
                  return (
                    <option key={id} value={id}>
                      {id} · {o.so_id} · {o.rm_code} ({o.vendor_name})
                    </option>
                  );
                })}
              </select>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={!pickOpenPo}
                onClick={() => pickOpenPo && !markArrived.includes(pickOpenPo) && setMarkArrived([...markArrived, pickOpenPo])}
              >
                Arrive Now
              </button>
              <button
                type="button"
                className="btn btn-sm"
                disabled={!pickOpenPo}
                onClick={() => {
                  const poId = pickOpenPo.split("-").slice(0, 2).join("-");
                  setExpediteDays({ ...expediteDays, [poId]: 10 });
                }}
              >
                +10d Faster
              </button>
            </div>
          </div>

          <div>
            <div style={{ fontWeight: 600, marginBottom: 5 }}>2. Approve Draft PO Today</div>
            <div style={{ display: "flex", gap: 8 }}>
              <select className="ctrl-select" style={{ flex: 1 }} value={pickDraftPo} onChange={(e) => setPickDraftPo(e.target.value)}>
                {filteredOptions?.draft_pos.length ? (
                  filteredOptions.draft_pos.map((d) => (
                    <option key={d.po_id} value={d.po_id}>
                      {d.po_id} · {d.so_id} · {d.rm_code} ({d.vendor_name}, waiting {d.age_days}d)
                    </option>
                  ))
                ) : (
                  <option value="">No matching draft POs</option>
                )}
              </select>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={!pickDraftPo || !filteredOptions?.draft_pos.length}
                onClick={() => pickDraftPo && !approvePos.includes(pickDraftPo) && setApprovePos([...approvePos, pickDraftPo])}
              >
                Approve
              </button>
            </div>
          </div>

          <div>
            <div style={{ fontWeight: 600, marginBottom: 5 }}>3. Approve Pending BOM (NPD Gate)</div>
            <div style={{ display: "flex", gap: 8 }}>
              <select className="ctrl-select" style={{ flex: 1 }} value={pickBom} onChange={(e) => setPickBom(e.target.value)}>
                {filteredOptions?.pending_boms.length ? (
                  filteredOptions.pending_boms.map((b) => (
                    <option key={b.fg_code} value={b.fg_code}>
                      {b.fg_code} · {b.fg_name}
                    </option>
                  ))
                ) : (
                  <option value="">No matching pending BOMs</option>
                )}
              </select>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={!pickBom || !filteredOptions?.pending_boms.length}
                onClick={() => pickBom && !approveBoms.includes(pickBom) && setApproveBoms([...approveBoms, pickBom])}
              >
                Approve BOM
              </button>
            </div>
          </div>

          <div>
            <div style={{ fontWeight: 600, marginBottom: 5 }}>4. Reschedule / Defer a Plan Line (Test Gaming Guard)</div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <select className="ctrl-select" style={{ flex: 1, minWidth: 200 }} value={pickDeferLine} onChange={(e) => setPickDeferLine(e.target.value)}>
                {(filteredOptions?.defer_candidates || []).map((c) => (
                  <option key={c.plan_line_id} value={c.plan_line_id}>
                    {c.plan_line_id} ({c.build_date}) · {c.so_id} {c.fg_code} · {fmtNum(c.at_risk_qty)}u at risk
                  </option>
                ))}
              </select>
              <input type="date" className="ctrl-input mono" value={deferDate} onChange={(e) => setDeferDate(e.target.value)} />
              <button
                type="button"
                className="btn btn-sm"
                disabled={!pickDeferLine}
                onClick={() => pickDeferLine && setDeferLines({ ...deferLines, [pickDeferLine]: deferDate })}
              >
                Move Date
              </button>
            </div>
          </div>

          {hasChanges && (
            <div style={{ borderTop: "1px solid var(--hair)", paddingTop: 10 }}>
              <div className="ctrl-label" style={{ marginBottom: 6 }}>
                Active Overrides
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {markArrived.map((id) => (
                  <button
                    key={id}
                    type="button"
                    className="badge badge-ok clickable"
                    style={{ border: 0 }}
                    onClick={() => setMarkArrived(markArrived.filter((x) => x !== id))}
                  >
                    Arrived: {id} ×
                  </button>
                ))}
                {approvePos.map((id) => (
                  <button
                    key={id}
                    type="button"
                    className="badge badge-brand clickable"
                    style={{ border: 0 }}
                    onClick={() => setApprovePos(approvePos.filter((x) => x !== id))}
                  >
                    Approved PO: {id} ×
                  </button>
                ))}
                {approveBoms.map((id) => (
                  <button
                    key={id}
                    type="button"
                    className="badge badge-brand clickable"
                    style={{ border: 0 }}
                    onClick={() => setApproveBoms(approveBoms.filter((x) => x !== id))}
                  >
                    Approved BOM: {id} ×
                  </button>
                ))}
                {Object.entries(expediteDays).map(([po, d]) => (
                  <button
                    key={po}
                    type="button"
                    className="badge badge-warn clickable"
                    style={{ border: 0 }}
                    onClick={() => {
                      const next = { ...expediteDays };
                      delete next[po];
                      setExpediteDays(next);
                    }}
                  >
                    Expedite {po} (-{d}d) ×
                  </button>
                ))}
                {Object.entries(deferLines).map(([pid, dt]) => (
                  <button
                    key={pid}
                    type="button"
                    className="badge badge-danger clickable"
                    style={{ border: 0 }}
                    onClick={() => {
                      const next = { ...deferLines };
                      delete next[pid];
                      setDeferLines(next);
                    }}
                  >
                    Defer {pid} → {dt} ×
                  </button>
                ))}
                {extraStock.map((ex, i) => (
                  <button
                    key={`${ex.so_id}-${ex.rm_code}-${i}`}
                    type="button"
                    className="badge badge-ok clickable"
                    style={{ border: 0 }}
                    onClick={() => setExtraStock(extraStock.filter((_, idx) => idx !== i))}
                  >
                    +{fmtNum(ex.qty)} {ex.rm_code} ({ex.so_id}) ×
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {loading && !result && <div className="card">Simulating...</div>}
          {result && (
            <>
              {result.deferral_warnings.map((w) => (
                <div key={w} className="callout-brand" style={{ marginBottom: 0 }}>
                  <AlertTriangle size={15} style={{ verticalAlign: "text-bottom", marginRight: 6 }} />
                  <b>{w}</b>
                </div>
              ))}

              <div className="grid g3">
                <div className="card">
                  <div className="card-title">Scenario Readiness</div>
                  <div className="kpi-val num">{fmtPct(result.scenario.readiness_units_pct)}</div>
                  <div className="kpi-sub num">
                    Baseline: {fmtPct(result.baseline.readiness_units_pct)}{" "}
                    <b style={{ color: result.delta_readiness_units_pct >= 0 ? "var(--ok)" : "var(--danger)" }}>
                      ({result.delta_readiness_units_pct >= 0 ? "+" : ""}
                      {result.delta_readiness_units_pct.toFixed(2)} pp)
                    </b>
                  </div>
                </div>

                <div className="card">
                  <div className="card-title">Units Unlocked</div>
                  <div className="kpi-val num" style={{ color: result.delta_units >= 0 ? "var(--ok)" : "var(--danger)" }}>
                    {result.delta_units >= 0 ? "+" : ""}
                    {fmtNum(result.delta_units, 1)}u
                  </div>
                  <div className="kpi-sub num">
                    {fmtNum(result.baseline.expected_buildable_qty, 0)} → {fmtNum(result.scenario.expected_buildable_qty, 0)}
                  </div>
                </div>

                <div className="card">
                  <div className="card-title">Value Unlocked</div>
                  <div className="kpi-val num" style={{ color: result.delta_value_inr >= 0 ? "var(--ok)" : "var(--danger)" }}>
                    {result.delta_value_inr >= 0 ? "+" : ""}
                    {fmtINR(result.delta_value_inr)}
                  </div>
                    <div className="kpi-sub num">
                      New VaR: {fmtINR(result.scenario.value_at_risk)}
                    </div>
                  </div>
                </div>

              {result.daily_deltas && result.daily_deltas.length > 0 && (() => {
                const maxVal = Math.max(1, ...result.daily_deltas.map((d) => Math.max(d.baseline_planned, d.scenario_planned, d.scenario_expected)));
                const w = Math.max(460, result.daily_deltas.length * 26);
                const h = 150;
                const padL = 34;
                const padB = 22;
                const ch = h - padB - 10;
                const bw = (w - padL - 10) / result.daily_deltas.length;
                return (
                  <div className="card">
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                      <div className="card-title" style={{ margin: 0 }}>Before vs After Daily Impact Chart</div>
                      <div style={{ display: "flex", gap: 10, fontSize: 11.5, color: "var(--muted)" }}>
                        <span><span style={{ display: "inline-block", width: 8, height: 8, background: "#c9c4bc", marginRight: 4 }} />Baseline</span>
                        <span><span style={{ display: "inline-block", width: 8, height: 8, background: "var(--ok)", marginRight: 4 }} />Scenario Lift</span>
                      </div>
                    </div>
                    <div style={{ overflowX: "auto" }}>
                      <svg viewBox={`0 0 ${w} ${h}`} style={{ width: "100%", height: "auto", minWidth: 380 }}>
                        <line x1={padL} y1={10} x2={padL} y2={h - padB} stroke="var(--hair)" />
                        <line x1={padL} y1={h - padB} x2={w - 8} y2={h - padB} stroke="var(--hair)" />
                        <text x={padL - 4} y={16} textAnchor="end" fontSize="9.5" fill="var(--muted)">{fmtNum(maxVal)}</text>
                        <text x={padL - 4} y={h - padB} textAnchor="end" fontSize="9.5" fill="var(--muted)">0</text>
                        {result.daily_deltas.map((d, i) => {
                          const x = padL + i * bw + bw * 0.14;
                          const barW = Math.max(6, bw * 0.72);
                          const baseH = (d.baseline_expected / maxVal) * ch;
                          const scenH = (d.scenario_expected / maxVal) * ch;
                          const liftH = Math.max(0, scenH - baseH);
                          return (
                            <g key={d.build_date}>
                              <title>{`${d.build_date}: Baseline ${fmtNum(d.baseline_expected, 1)}u → Scenario ${fmtNum(d.scenario_expected, 1)}u (Δ ${d.delta_expected >= 0 ? "+" : ""}${fmtNum(d.delta_expected, 1)}u)`}</title>
                              <rect x={x} y={h - padB - baseH} width={barW} height={baseH} fill="#c9c4bc" rx={2} />
                              {liftH > 0.5 && (
                                <rect x={x} y={h - padB - scenH} width={barW} height={liftH} fill="var(--ok)" rx={2} />
                              )}
                              {d.delta_expected < -0.5 && (
                                <rect x={x} y={h - padB - scenH} width={barW} height={3} fill="var(--danger)" />
                              )}
                              {(i % 2 === 0 || result.daily_deltas.length <= 12) && (
                                <text x={x + barW / 2} y={h - 7} textAnchor="middle" fontSize="8.5" fill="var(--muted)">
                                  {d.build_date.slice(8)}
                                </text>
                              )}
                            </g>
                          );
                        })}
                      </svg>
                    </div>
                  </div>
                );
              })()}

              {result.newly_exposed_bottlenecks.length > 0 && (
                <div className="card">
                  <div className="card-title">
                    <Sparkles size={13} style={{ verticalAlign: "text-bottom", marginRight: 4 }} />
                    Secondary Bottlenecks Exposed After Clearing First Blocker
                  </div>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Order / FG</th>
                        <th>Cleared</th>
                        <th>New Bottleneck</th>
                        <th>Stage</th>
                        <th className="text-right">Remaining Risk</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.newly_exposed_bottlenecks.map((sb, i) => (
                        <tr key={`${sb.so_id}-${sb.fg_code}-${i}`}>
                          <td className="mono">
                            {sb.so_id} · {sb.fg_code}
                          </td>
                          <td className="mono" style={{ color: "var(--muted)" }}>
                            {sb.previous_bottleneck}
                          </td>
                          <td className="mono" style={{ fontWeight: 700, color: "var(--brand-h)" }}>
                            {sb.new_bottleneck}
                          </td>
                          <td>{sb.new_stage}</td>
                          <td className="text-right num">{fmtNum(sb.remaining_at_risk_units, 1)}u</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="card">
                <div className="card-title">Order-Level Scenario Impact ({result.order_deltas.length} changed)</div>
                {result.order_deltas.length === 0 ? (
                  <div style={{ color: "var(--muted)", fontSize: 13 }}>
                    Add an intervention on the left to inspect order-by-order uplift.
                  </div>
                ) : (
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Order</th>
                        <th>Customer</th>
                        <th className="text-right">Baseline</th>
                        <th className="text-right">Scenario</th>
                        <th className="text-right">Delta Units</th>
                        <th className="text-right">Delta Value</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.order_deltas.map((od) => (
                        <tr key={od.so_id}>
                          <td className="mono" style={{ fontWeight: 600 }}>
                            {od.so_id}
                          </td>
                          <td>{od.customer_name}</td>
                          <td className="text-right num">{fmtNum(od.baseline_expected, 1)}u</td>
                          <td className="text-right num">{fmtNum(od.scenario_expected, 1)}u</td>
                          <td className="text-right num" style={{ color: "var(--ok)", fontWeight: 700 }}>
                            +{fmtNum(od.delta_units, 1)}u
                          </td>
                          <td className="text-right num" style={{ color: "var(--ok)", fontWeight: 700 }}>
                            +{fmtINR(od.delta_value_inr)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
