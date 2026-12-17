import { AlertTriangle, ArrowRight, PlayCircle } from "lucide-react";
import { fmtINR, fmtNum, fmtPct, monthLabel } from "../api/client";
import { DailySpreadChart } from "../components/DailySpreadChart";
import type { ChaseAction, MonthScoreResponse } from "../types";

interface Props {
  score: MonthScoreResponse | null;
  loading: boolean;
  onDrillDay: (buildDate: string) => void;
  onDrillOrder: (soId: string) => void;
  onOpenChase: () => void;
  onOpenDataHealth: () => void;
  onSimulateAction: (action: ChaseAction) => void;
}

export function MonthCommandPage({
  score,
  loading,
  onDrillDay,
  onDrillOrder,
  onOpenChase,
  onOpenDataHealth,
  onSimulateAction,
}: Props) {
  if (loading && !score) {
    return <div className="card">Calculating point-in-time Plan Readiness...</div>;
  }
  if (!score) return null;

  const builtPct = score.planned_qty > 0 ? (score.actual_built_qty / score.planned_qty) * 100 : 0;
  const stockPct = score.planned_qty > 0 ? (score.confirmed_stock_qty / score.planned_qty) * 100 : 0;
  const supPct = score.planned_qty > 0 ? (score.expected_supply_qty / score.planned_qty) * 100 : 0;
  const riskPct = score.planned_qty > 0 ? (score.at_risk_qty / score.planned_qty) * 100 : 0;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="hero-banner">
        <div style={{ maxWidth: 820 }}>
          <div style={{ fontSize: 12, textTransform: "uppercase", letterSpacing: "0.08em", color: "var(--tan)", fontWeight: 700 }}>
            {monthLabel(score.month)} · As of {score.as_of_date} ·{" "}
            {score.horizon === "within_month" ? "Within-Month Completion" : "On-Planned-Date Adherence"}
          </div>
          <h1>
            {fmtPct(score.readiness_units_pct)} of {monthLabel(score.month)} plan expected to build ({fmtINR(score.expected_value)} of{" "}
            {fmtINR(score.planned_value)})
          </h1>
          <p>
            <b>{fmtNum(score.actual_built_qty + score.confirmed_stock_qty)}</b> units are already built or kit-ready in stores;{" "}
            <b>{fmtNum(score.expected_supply_qty)}</b> more expected via PO/IQC;{" "}
            <b style={{ color: "#f6b593" }}>{fmtNum(score.at_risk_qty)} units ({fmtINR(score.value_at_risk)})</b> remain at risk.
          </p>
        </div>

        <div style={{ textAlign: "right" }}>
          <div style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: "0.08em", color: "#a8a6a2" }}>
            Plan Readiness Score
          </div>
          <div className="hero-score-big num">{fmtPct(score.readiness_units_pct)}</div>
          <div style={{ fontSize: 12.5, color: "#cfcdc9", marginTop: 4 }} className="num">
            Value-weighted: {fmtPct(score.readiness_value_pct)}
          </div>
        </div>
      </div>

      {(score.cancelled_excluded_qty > 0 || score.unpriced_lines_count > 0 || score.ledger_reconciled_lines_count > 0) && (
        <div className="callout-warn" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <AlertTriangle size={16} />
            <span>
              <b>Data Integrity Guardrails Active:</b>{" "}
              {score.cancelled_excluded_qty > 0 && (
                <span>Excluded {fmtNum(score.cancelled_excluded_qty)} cancelled units (SO-113). </span>
              )}
              {score.unpriced_lines_count > 0 && (
                <span>{score.unpriced_lines_count} plan lines have no SO unit price (SO-128 / CH-60-BB). </span>
              )}
              {score.ledger_reconciled_lines_count > 0 && (
                <span>
                  {score.ledger_reconciled_lines_count} plan lines use QC-ledger stock for RMs missing from{" "}
                  <span className="mono">inventory_snapshots</span>.
                </span>
              )}
            </span>
          </div>
          <button type="button" className="btn btn-sm" onClick={onOpenDataHealth}>
            Inspect Data Health <ArrowRight size={13} />
          </button>
        </div>
      )}

      <div className="grid g4">
        <div className="card">
          <div className="card-title">1. Plan Readiness (Units)</div>
          <div className="kpi-val num">{fmtPct(score.readiness_units_pct)}</div>
          <div className="kpi-sub num">
            {fmtNum(score.expected_buildable_qty)} / {fmtNum(score.planned_qty)} units
          </div>
          <div className="stack-bar" title="Built | Stores Ready | Expected Supply | Blocked">
            <div style={{ width: `${builtPct}%`, background: "#2b5e2b" }} />
            <div style={{ width: `${stockPct}%`, background: "var(--ok)" }} />
            <div style={{ width: `${supPct}%`, background: "#D49B2A" }} />
            <div style={{ width: `${riskPct}%`, background: "var(--brand)" }} />
          </div>
        </div>

        <div className="card">
          <div className="card-title">2. Value at Risk</div>
          <div className="kpi-val num" style={{ color: "var(--brand-h)" }}>
            {fmtINR(score.value_at_risk)}
          </div>
          <div className="kpi-sub num">
            Out of {fmtINR(score.planned_value)} planned ({fmtPct(100 - score.readiness_value_pct)} at risk)
          </div>
          {score.after_due_date_planned_value > 0 && (
            <div className="kpi-sub" style={{ color: "var(--warn)" }}>
              {fmtINR(score.after_due_date_planned_value)} scheduled past customer due date
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-title">3. Supply Breakdown</div>
          <div className="kpi-val num">{fmtNum(score.actual_built_qty + score.confirmed_stock_qty)}u</div>
          <div className="kpi-sub num">
            Built: <b>{fmtNum(score.actual_built_qty)}</b> · In stores: <b>{fmtNum(score.confirmed_stock_qty)}</b>
          </div>
          <div className="kpi-sub num">
            Expected PO/IQC lift: <b>+{fmtNum(score.expected_supply_qty)}u</b>
          </div>
        </div>

        <div className="card">
          <div className="card-title">4. Snapshot Anchor</div>
          <div className="kpi-val num" style={{ fontSize: 22 }}>
            {score.snapshot_anchor_date || "Ledger Only"}
          </div>
          <div className="kpi-sub">
            Rolled forward to <span className="mono">{score.as_of_date}</span>
          </div>
          <div className="kpi-sub">
            Mode: <span className="badge badge-neutral">{score.reconcile_missing_snapshots ? "Reconciled" : "Strict Snapshot"}</span>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-title">Daily Plan Spread &amp; Readiness (Click Any Day to Drill Down)</div>
        <DailySpreadChart days={score.days} onSelectDay={onDrillDay} />
      </div>

      <div className="grid g2">
        <div className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
            <div className="card-title" style={{ margin: 0 }}>
              What To Chase First (Top 5 Leverage Actions)
            </div>
            <button type="button" className="btn btn-sm" onClick={onOpenChase}>
              Full Chase List <ArrowRight size={13} />
            </button>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {score.top_chase_actions.map((a, idx) => (
              <div
                key={a.action_id}
                style={{
                  border: "1px solid var(--hair)",
                  borderRadius: 10,
                  padding: "10px 12px",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 12,
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <span className="mono" style={{ fontWeight: 700, color: "var(--brand-h)" }}>
                      #{idx + 1}
                    </span>
                    <span style={{ fontWeight: 600 }}>{a.title}</span>
                    <span className={`badge ${a.severity === "Critical" ? "badge-danger" : "badge-warn"}`}>
                      {a.severity}
                    </span>
                  </div>
                  <div style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 3 }}>
                    Owner: <b>{a.owner_name}</b> ({a.owner_role}) · Need by <span className="mono">{a.earliest_build_date}</span>
                    {a.co_blockers_count > 0 && ` · +${a.co_blockers_count} co-blocker(s)`}
                  </div>
                </div>
                <div style={{ textAlign: "right", flexShrink: 0 }}>
                  <div className="num" style={{ fontWeight: 700, color: "var(--ok)" }}>
                    {a.standalone_unlock_value_inr > 0
                      ? `+${fmtINR(a.standalone_unlock_value_inr)}`
                      : `Exposes ${fmtINR(a.exposed_value_inr)}`}
                  </div>
                  <div style={{ marginTop: 4 }}>
                    <button type="button" className="btn btn-sm" onClick={() => onSimulateAction(a)}>
                      <PlayCircle size={12} /> What-If
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="card">
          <div className="card-title">Where Risk Sits by Bottleneck Stage &amp; Top Orders</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 14 }}>
            {score.stage_breakdown.map((sb) => (
              <div
                key={sb.stage}
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr auto auto",
                  gap: 12,
                  alignItems: "center",
                  padding: "6px 0",
                  borderBottom: "1px solid var(--s3)",
                }}
              >
                <div>
                  <span style={{ fontWeight: 600 }}>{sb.stage}</span>{" "}
                  <span style={{ fontSize: 12, color: "var(--muted)" }}>({sb.lines_count} lines)</span>
                </div>
                <div className="num" style={{ color: "var(--muted)", fontSize: 13 }}>
                  {fmtNum(sb.at_risk_units)}u short
                </div>
                <div className="num" style={{ fontWeight: 700, color: "var(--brand-h)" }}>
                  {fmtINR(sb.value_at_risk)}
                </div>
              </div>
            ))}
          </div>

          <div className="card-title" style={{ marginTop: 14 }}>
            Top At-Risk Sales Orders (Click to Drill Down)
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Customer</th>
                  <th className="text-right">Score</th>
                  <th className="text-right">Value at Risk</th>
                </tr>
              </thead>
              <tbody>
                {score.orders.slice(0, 6).map((o) => (
                  <tr key={o.so_id} className="clickable" onClick={() => onDrillOrder(o.so_id)}>
                    <td className="mono" style={{ fontWeight: 600 }}>
                      {o.so_id}
                    </td>
                    <td>{o.customer_name}</td>
                    <td className="text-right num">
                      <span
                        className={`badge ${
                          o.readiness_units_pct >= 80
                            ? "badge-ok"
                            : o.readiness_units_pct >= 45
                              ? "badge-warn"
                              : "badge-danger"
                        }`}
                      >
                        {fmtPct(o.readiness_units_pct)}
                      </span>
                    </td>
                    <td className="text-right num" style={{ fontWeight: 600 }}>
                      {fmtINR(o.value_at_risk)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
