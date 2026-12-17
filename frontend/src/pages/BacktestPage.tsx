import { useEffect, useState } from "react";
import { api, fmtNum, fmtPct } from "../api/client";
import type { BacktestResponse } from "../types";

export function BacktestPage() {
  const [preset, setPreset] = useState<"nov" | "dec">("nov");
  const [data, setData] = useState<BacktestResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const params =
      preset === "nov"
        ? { as_of_date: "2026-11-01", month: "2026-11" }
        : { as_of_date: "2026-12-01", month: "2026-12", actual_cutoff_date: "2026-12-14" };
    api
      .backtest(params)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [preset]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="card" style={{ padding: "14px 18px", display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 20 }}>Point-in-Time Back-test &amp; Model Calibration</h2>
          <div style={{ fontSize: 13, color: "var(--muted)" }}>
            Strict zero-leakage replay using ONLY POs, approvals, receipts, QC, and snapshots dated before the cut-off.
          </div>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" className={`pill-btn ${preset === "nov" ? "brand-active" : ""}`} onClick={() => setPreset("nov")}>
            1 Nov 2026 → Full November
          </button>
          <button type="button" className={`pill-btn ${preset === "dec" ? "brand-active" : ""}`} onClick={() => setPreset("dec")}>
            1 Dec 2026 → Dec 1–14 Mid-Month
          </button>
        </div>
      </div>

      {loading && !data && <div className="card">Running zero-leakage historical replay...</div>}

      {data && (
        <>
          <div className="grid g4">
            <div className="card">
              <div className="card-title">Stock-Only Floor ({data.as_of_date})</div>
              <div className="kpi-val num">{fmtPct(data.stock_only_pct)}</div>
              <div className="kpi-sub num">{fmtNum(data.stock_only_qty)} / {fmtNum(data.planned_qty)} units</div>
            </div>

            <div className="card">
              <div className="card-title">v1 Naive (Promised Date)</div>
              <div className="kpi-val num" style={{ color: "var(--warn)" }}>{fmtPct(data.v1_naive_pct)}</div>
              <div className="kpi-sub num">Order MAE: {data.v1_order_mae_units}u ({data.v1_order_mae_pct}pp)</div>
            </div>

            <div className="card" style={{ boxShadow: "0 0 0 2px var(--brand), var(--card)" }}>
              <div className="card-title">v2 Calibrated Prediction</div>
              <div className="kpi-val num" style={{ color: "var(--brand-h)" }}>{fmtPct(data.v2_calibrated_pct)}</div>
              <div className="kpi-sub num">
                {fmtNum(data.v2_calibrated_pred_qty)}u · MAE: {data.v2_order_mae_units}u ({data.v2_order_mae_pct}pp)
              </div>
            </div>

            <div className="card" style={{ background: "var(--ok-soft)" }}>
              <div className="card-title">Actual Built (Matched to Plan)</div>
              <div className="kpi-val num" style={{ color: "var(--ok)" }}>
                {preset === "nov" ? fmtPct(data.actual_matched_pct) : fmtPct(data.window_actual_matched_pct)}
              </div>
              <div className="kpi-sub num">
                {preset === "nov"
                  ? `${fmtNum(data.actual_matched_qty)}u matched (${fmtPct(data.actual_raw_pct)} incl. ${fmtNum(data.actual_spillover_qty)}u Oct spillover)`
                  : `Dec 1–14 window (${fmtNum(data.window_planned_qty)}u planned); raw incl. Nov spillover = ${fmtNum(data.actual_raw_month_total_qty)}u`}
              </div>
            </div>
          </div>

          <div className="grid g2">
            <div className="card">
              <div className="card-title">Calibration Waterfall: Why v2 Beat v1</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {[
                  { label: "1. Stock-only floor (no incoming POs)", pct: data.stock_only_pct, color: "#7a9e7a" },
                  { label: "2. v1 Naive (trusted promised_date; missed approval & age hazard)", pct: data.v1_naive_pct, color: "#d49b2a" },
                  { label: "3. v2 Calibrated (empirical vendor/lane CDF + age decay + yield + coupling)", pct: data.v2_calibrated_pct, color: "var(--brand)" },
                  {
                    label: preset === "nov" ? "4. Actual Built (matched to Nov plan)" : "4. Actual Built so far (Dec 1–14 matched to Dec 1–14 plan)",
                    pct: preset === "nov" ? data.actual_matched_pct : data.window_actual_matched_pct,
                    color: "var(--ok)",
                  },
                  { label: "5. Ex-post physical supply ceiling (all QC passed in window)", pct: data.ex_post_supply_ceiling_pct, color: "#444" },
                ].map((bar) => (
                  <div key={bar.label}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginBottom: 4 }}>
                      <span>{bar.label}</span>
                      <b className="num">{fmtPct(bar.pct)}</b>
                    </div>
                    <div style={{ height: 10, borderRadius: 999, background: "var(--s2)", overflow: "hidden" }}>
                      <div style={{ width: `${Math.min(100, bar.pct)}%`, height: "100%", background: bar.color }} />
                    </div>
                  </div>
                ))}
              </div>
              <div style={{ marginTop: 14, fontSize: 13, color: "var(--muted)" }}>
                Exact-day schedule adherence: model predicted <b>{fmtPct(data.v2_exact_day_pred_pct)}</b> vs actual{" "}
                <b>{fmtPct(data.actual_exact_day_pct)}</b> (shop floor runs burst catch-up up to 1,490u/day once kits clear QC).
              </div>
            </div>

            <div className="card">
              <div className="card-title">
                Unplanned / Spillover Builds in {data.month} ({data.spillover_items.length} order-FGs, {fmtNum(data.actual_spillover_qty)}u)
              </div>
              <div style={{ fontSize: 13, color: "var(--muted)", marginBottom: 8 }}>
                Units built during {data.month} for prior-month orders not on {data.month}&apos;s plan—separated so raw totals don&apos;t flatter plan accuracy.
              </div>
              <div className="table-wrap" style={{ maxHeight: 230, overflowY: "auto" }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Order</th>
                      <th>Customer</th>
                      <th>FG</th>
                      <th className="text-right">Built Qty</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.spillover_items.map((sp) => (
                      <tr key={`${sp.so_id}-${sp.fg_code}`}>
                        <td className="mono">{sp.so_id}</td>
                        <td>{sp.customer_name}</td>
                        <td className="mono">{sp.fg_code}</td>
                        <td className="text-right num">{fmtNum(sp.built_qty)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-title">
              Order &amp; Product Residual Attribution ({data.comparisons.length} planned order-FGs, sorted by |error|)
            </div>
            <div className="table-wrap" style={{ maxHeight: 420, overflowY: "auto" }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Order / FG</th>
                    <th>Customer</th>
                    <th className="text-right">Planned</th>
                    <th className="text-right">Stock</th>
                    <th className="text-right">v1 Naive</th>
                    <th className="text-right">v2 Calib</th>
                    <th className="text-right">Actual</th>
                    <th className="text-right">Error (Act - v2)</th>
                    <th>Attribution</th>
                  </tr>
                </thead>
                <tbody>
                  {data.comparisons.map((c) => (
                    <tr key={`${c.so_id}-${c.fg_code}`}>
                      <td>
                        <div className="mono" style={{ fontWeight: 600 }}>
                          {c.so_id} · {c.fg_code}
                        </div>
                        <div style={{ fontSize: 12, color: "var(--muted)" }}>{c.fg_name}</div>
                      </td>
                      <td>{c.customer_name}</td>
                      <td className="text-right num">{fmtNum(c.planned_qty)}</td>
                      <td className="text-right num">{fmtNum(c.stock_only_qty)}</td>
                      <td className="text-right num">{fmtNum(c.v1_naive_pred_qty)}</td>
                      <td className="text-right num" style={{ fontWeight: 600 }}>{fmtNum(c.v2_calibrated_pred_qty)}</td>
                      <td className="text-right num" style={{ fontWeight: 700, color: "var(--ok)" }}>
                        {fmtNum(c.actual_built_qty)}
                      </td>
                      <td
                        className="text-right num"
                        style={{ color: c.error_v2_units >= 0 ? "var(--ok)" : "var(--danger)", fontWeight: 600 }}
                      >
                        {c.error_v2_units >= 0 ? "+" : ""}
                        {fmtNum(c.error_v2_units)}
                      </td>
                      <td style={{ fontSize: 12.5, color: "var(--muted)" }}>{c.attribution}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
