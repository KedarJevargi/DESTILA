import { useEffect, useMemo, useState } from "react";
import { ChevronRight, Filter, Package } from "lucide-react";
import { api, fmtINR, fmtNum, fmtPct, monthLabel } from "../api/client";
import { PoSupplierDrawer } from "../components/PoSupplierDrawer";
import type { MonthScoreResponse, PlanLine } from "../types";

interface Props {
  score: MonthScoreResponse | null;
  asOfDate: string;
  month: string;
  horizon: string;
  includeCancelled: boolean;
  reconcileStock: boolean;
  initialDay: string | null;
  initialOrder: string | null;
}

export function ExplorerPage({
  score,
  asOfDate,
  month,
  horizon,
  includeCancelled,
  reconcileStock,
  initialDay,
  initialOrder,
}: Props) {
  const [selectedDay, setSelectedDay] = useState<string>(initialDay || "");
  const [selectedOrder, setSelectedOrder] = useState<string>(initialOrder || "");
  const [onlyBlocked, setOnlyBlocked] = useState<boolean>(false);
  const [lines, setLines] = useState<PlanLine[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [selectedLineId, setSelectedLineId] = useState<string | null>(null);
  const [drawerPoId, setDrawerPoId] = useState<string | null>(null);

  useEffect(() => {
    if (initialDay !== null) setSelectedDay(initialDay);
  }, [initialDay]);

  useEffect(() => {
    if (initialOrder !== null) setSelectedOrder(initialOrder);
  }, [initialOrder]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .scoredLines({
        as_of_date: asOfDate,
        month,
        horizon,
        include_cancelled: includeCancelled,
        reconcile_missing_snapshots: reconcileStock,
        build_date: selectedDay || undefined,
        so_id: selectedOrder || undefined,
      })
      .then((res) => {
        if (!cancelled) {
          setLines(res);
          if (res.length > 0) {
            setSelectedLineId((prev) => (res.some((r) => r.plan_line_id === prev) ? prev : res[0].plan_line_id));
          } else {
            setSelectedLineId(null);
          }
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [asOfDate, month, horizon, includeCancelled, reconcileStock, selectedDay, selectedOrder]);

  const filteredLines = useMemo(
    () => (onlyBlocked ? lines.filter((l) => l.at_risk_qty > 0.5) : lines),
    [lines, onlyBlocked]
  );

  const activeLine = useMemo(
    () => filteredLines.find((l) => l.plan_line_id === selectedLineId) || filteredLines[0] || null,
    [filteredLines, selectedLineId]
  );

  const totals = useMemo(() => {
    return filteredLines.reduce(
      (acc, l) => {
        acc.planned += l.planned_qty;
        acc.built += l.actual_built_qty;
        acc.stock += l.confirmed_stock_qty;
        acc.supply += l.expected_supply_qty;
        acc.risk += l.at_risk_qty;
        acc.var += l.value_at_risk;
        return acc;
      },
      { planned: 0, built: 0, stock: 0, supply: 0, risk: 0, var: 0 }
    );
  }, [filteredLines]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div className="card" style={{ padding: "12px 16px" }}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", fontSize: 13.5 }}>
            <button
              type="button"
              className="pill-btn"
              onClick={() => {
                setSelectedDay("");
                setSelectedOrder("");
              }}
            >
              {monthLabel(month)}
            </button>
            {selectedDay && (
              <>
                <ChevronRight size={14} color="var(--muted)" />
                <span className="badge badge-brand mono">Day: {selectedDay}</span>
              </>
            )}
            {selectedOrder && (
              <>
                <ChevronRight size={14} color="var(--muted)" />
                <span className="badge badge-brand mono">Order: {selectedOrder}</span>
              </>
            )}
            {activeLine && (
              <>
                <ChevronRight size={14} color="var(--muted)" />
                <span className="badge badge-neutral mono">FG: {activeLine.fg_code}</span>
              </>
            )}
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
            <select
              className="ctrl-select"
              value={selectedDay}
              onChange={(e) => setSelectedDay(e.target.value)}
              aria-label="Filter by build date"
            >
              <option value="">All Days ({score?.days.length || 0})</option>
              {score?.days.map((d) => (
                <option key={d.build_date} value={d.build_date}>
                  {d.build_date} ({fmtPct(d.readiness_units_pct)})
                </option>
              ))}
            </select>

            <select
              className="ctrl-select"
              value={selectedOrder}
              onChange={(e) => setSelectedOrder(e.target.value)}
              aria-label="Filter by sales order"
            >
              <option value="">All Orders ({score?.orders.length || 0})</option>
              {score?.orders.map((o) => (
                <option key={o.so_id} value={o.so_id}>
                  {o.so_id} · {o.customer_name} ({fmtPct(o.readiness_units_pct)})
                </option>
              ))}
            </select>

            <button
              type="button"
              className={`pill-btn ${onlyBlocked ? "brand-active" : ""}`}
              onClick={() => setOnlyBlocked((v) => !v)}
            >
              <Filter size={12} style={{ verticalAlign: "text-bottom", marginRight: 4 }} />
              Only Blocked Lines
            </button>
          </div>
        </div>
      </div>

      <div className="grid g2" style={{ alignItems: "start" }}>
        <div className="card" style={{ padding: 14 }}>
          <div className="card-title">
            Plan Lines ({filteredLines.length}) · Click Row for Parts &amp; PO Breakdown
          </div>
          {loading && <div style={{ color: "var(--muted)", padding: 10 }}>Loading plan lines...</div>}
          <div className="table-wrap" style={{ maxHeight: 620, overflowY: "auto" }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Order / FG</th>
                  <th className="text-right">Plan</th>
                  <th className="text-right">Ready</th>
                  <th className="text-right">Risk</th>
                  <th className="text-right">Score</th>
                  <th>Bottleneck</th>
                </tr>
              </thead>
              <tbody>
                {filteredLines.map((l) => {
                  const isSel = activeLine?.plan_line_id === l.plan_line_id;
                  return (
                    <tr
                      key={l.plan_line_id}
                      className={`clickable ${isSel ? "row-selected" : ""}`}
                      onClick={() => setSelectedLineId(l.plan_line_id)}
                    >
                      <td className="mono" style={{ whiteSpace: "nowrap" }}>
                        {l.build_date.slice(5)}
                        {l.is_after_due_date && (
                          <div style={{ fontSize: 10.5, color: "var(--warn)" }}>Past SO due</div>
                        )}
                      </td>
                      <td>
                        <div style={{ fontWeight: 600 }}>
                          <span className="mono">{l.so_id}</span> · {l.fg_code}
                        </div>
                        <div style={{ fontSize: 12, color: "var(--muted)" }}>
                          {l.customer_name}
                          {l.is_orphan_fg && <span className="badge badge-danger" style={{ marginLeft: 6 }}>No SO Price</span>}
                        </div>
                      </td>
                      <td className="text-right num">{fmtNum(l.planned_qty)}</td>
                      <td className="text-right num" style={{ color: "var(--ok)" }}>
                        {fmtNum(l.actual_built_qty + l.confirmed_stock_qty)}
                      </td>
                      <td className="text-right num" style={{ color: l.at_risk_qty > 0.5 ? "var(--brand-h)" : "var(--muted)" }}>
                        {fmtNum(l.at_risk_qty)}
                      </td>
                      <td className="text-right num">
                        <span
                          className={`badge ${
                            l.readiness_pct >= 80
                              ? "badge-ok"
                              : l.readiness_pct >= 45
                                ? "badge-warn"
                                : "badge-danger"
                          }`}
                        >
                          {fmtPct(l.readiness_pct)}
                        </span>
                      </td>
                      <td style={{ fontSize: 12 }}>
                        <div style={{ fontWeight: 600 }}>{l.primary_bottleneck_rm || "—"}</div>
                        <div style={{ color: "var(--muted)" }}>{l.primary_bottleneck_stage}</div>
                      </td>
                    </tr>
                  );
                })}
                <tr className="totals-row">
                  <td colSpan={2}>Filtered Totals</td>
                  <td className="text-right num">{fmtNum(totals.planned)}</td>
                  <td className="text-right num">{fmtNum(totals.built + totals.stock)}</td>
                  <td className="text-right num">{fmtNum(totals.risk)}</td>
                  <td className="text-right num">
                    {totals.planned > 0 ? fmtPct(((totals.planned - totals.risk) / totals.planned) * 100) : "—"}
                  </td>
                  <td className="num">{fmtINR(totals.var)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div className="card" style={{ padding: 16 }}>
          {!activeLine ? (
            <div style={{ color: "var(--muted)" }}>Select a plan line to inspect BOM parts and POs.</div>
          ) : (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, marginBottom: 12 }}>
                <div>
                  <div className="ctrl-label">
                    {activeLine.plan_line_id} · {activeLine.build_date} · Due {activeLine.so_due_date}
                  </div>
                  <h3 style={{ margin: "2px 0", fontSize: 18 }}>
                    {activeLine.so_id} · {activeLine.fg_name} ({activeLine.fg_code})
                  </h3>
                  <div style={{ fontSize: 13, color: "var(--muted)" }}>
                    Customer: <b>{activeLine.customer_name}</b> · BOM:{" "}
                    <span className={`badge ${activeLine.bom_status === "approved" ? "badge-ok" : "badge-danger"}`}>
                      {activeLine.bom_status}
                    </span>
                    {activeLine.is_orphan_fg && (
                      <span className="badge badge-danger" style={{ marginLeft: 6 }}>
                        Orphan FG missing from SO lines
                      </span>
                    )}
                  </div>
                </div>
                <div style={{ textAlign: "right" }}>
                  <div style={{ fontSize: 24, fontWeight: 700 }} className="num">
                    {fmtPct(activeLine.readiness_pct)}
                  </div>
                  <div style={{ fontSize: 12, color: "var(--brand-h)" }} className="num">
                    Risk: {fmtINR(activeLine.value_at_risk)}
                  </div>
                </div>
              </div>

              <div className="grid g4" style={{ marginBottom: 12, gap: 8 }}>
                <div style={{ background: "var(--s2)", padding: "8px 10px", borderRadius: 8 }}>
                  <div className="ctrl-label">Planned</div>
                  <b className="num">{fmtNum(activeLine.planned_qty)}u</b>
                </div>
                <div style={{ background: "var(--ok-soft)", padding: "8px 10px", borderRadius: 8 }}>
                  <div className="ctrl-label">Built + Stock</div>
                  <b className="num">{fmtNum(activeLine.actual_built_qty + activeLine.confirmed_stock_qty)}u</b>
                </div>
                <div style={{ background: "var(--warn-soft)", padding: "8px 10px", borderRadius: 8 }}>
                  <div className="ctrl-label">Supply Lift</div>
                  <b className="num">+{fmtNum(activeLine.expected_supply_qty)}u</b>
                </div>
                <div style={{ background: "var(--danger-soft)", padding: "8px 10px", borderRadius: 8 }}>
                  <div className="ctrl-label">At Risk</div>
                  <b className="num">{fmtNum(activeLine.at_risk_qty)}u</b>
                </div>
              </div>

              {activeLine.rm_details.length === 0 ? (
                <div style={{ color: "var(--ok)", padding: 12, background: "var(--ok-soft)", borderRadius: 10 }}>
                  <Package size={15} style={{ verticalAlign: "text-bottom", marginRight: 6 }} />
                  Already 100% built before {asOfDate}.
                </div>
              ) : (
                <div className="table-wrap" style={{ maxHeight: 490, overflowY: "auto" }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Raw Material</th>
                        <th className="text-right">Need</th>
                        <th className="text-right">Stock</th>
                        <th className="text-right">Cov</th>
                        <th>Stage / PO (Click PO)</th>
                        <th>Owner</th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeLine.rm_details.map((rm) => (
                        <tr key={rm.rm_code} className={rm.is_bottleneck ? "row-selected" : ""}>
                          <td>
                            <div className="mono" style={{ fontWeight: rm.is_bottleneck ? 700 : 500 }}>
                              {rm.rm_code}
                              {rm.is_bottleneck && (
                                <span className="badge badge-danger" style={{ marginLeft: 6 }}>
                                  Bottleneck
                                </span>
                              )}
                            </div>
                            <div style={{ fontSize: 12, color: "var(--muted)" }}>{rm.rm_name}</div>
                          </td>
                          <td className="text-right num">{fmtNum(rm.qty_needed)}</td>
                          <td className="text-right num">
                            <div>{fmtNum(rm.stock_used)}</div>
                            {rm.stock_provenance === "ledger_reconciled" && (
                              <span className="badge badge-warn" style={{ fontSize: 10 }}>
                                QC Ledger
                              </span>
                            )}
                            {rm.stock_provenance === "unlogged_grn" && (
                              <span className="badge badge-warn" style={{ fontSize: 10 }}>
                                Unlogged GRN
                              </span>
                            )}
                            {rm.stock_provenance === "free_stock" && (
                              <span className="badge badge-neutral" style={{ fontSize: 10 }}>
                                Kanban
                              </span>
                            )}
                          </td>
                          <td className="text-right num">
                            <span
                              className={`badge ${
                                rm.expected_cov >= 0.98
                                  ? "badge-ok"
                                  : rm.expected_cov >= 0.5
                                    ? "badge-warn"
                                    : "badge-danger"
                              }`}
                            >
                              {fmtPct(rm.expected_cov * 100)}
                            </span>
                          </td>
                          <td style={{ fontSize: 12.5 }}>
                            <div style={{ fontWeight: 600 }}>{rm.stage}</div>
                            {rm.primary_po_id && (
                              <div>
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  style={{ padding: "2px 6px", marginTop: 2 }}
                                  onClick={() => setDrawerPoId(rm.primary_po_id)}
                                >
                                  <span className="mono">{rm.primary_po_id}</span> · {rm.primary_vendor_name}
                                </button>
                                <div style={{ fontSize: 11, color: "var(--muted)" }}>
                                  Age {rm.po_age_days ?? "—"}d · ETA {rm.expected_eta || "—"} ({fmtPct(rm.p_ready * 100)} prob)
                                </div>
                              </div>
                            )}
                          </td>
                          <td style={{ fontSize: 12.5 }}>{rm.owner_name}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <PoSupplierDrawer poId={drawerPoId} asOfDate={asOfDate} onClose={() => setDrawerPoId(null)} />
    </div>
  );
}
