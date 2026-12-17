import { useEffect, useMemo, useState } from "react";
import { ChevronRight, Package, Search } from "lucide-react";
import { api, fmtINR, fmtNum, fmtPct, monthLabel } from "../api/client";
import { PoSupplierDrawer } from "../components/PoSupplierDrawer";
import type { MonthScoreResponse, PlanLine } from "../types";

type QuickFilter = "all" | "blocked" | "critical" | "past_due" | "ready";

interface Props {
  score: MonthScoreResponse | null;
  asOfDate: string;
  month: string;
  horizon: string;
  includeCancelled: boolean;
  reconcileStock: boolean;
  useMl: boolean;
  initialDay: string | null;
  initialOrder: string | null;
}

function buildDiagnosis(line: PlanLine): string {
  if (line.at_risk_qty <= 0.5) {
    return `On track: ${fmtNum(line.expected_buildable_qty)} of ${fmtNum(line.planned_qty)} units are covered by existing builds, stores stock, or high-confidence incoming supply.`;
  }
  const primary = line.rm_details.find((r) => r.is_bottleneck) || line.rm_details[0];
  const coBlockers = line.rm_details.filter((r) => r.expected_cov < 0.95 && r.rm_code !== primary?.rm_code);
  if (!primary) {
    return `${fmtNum(line.at_risk_qty)} units (${fmtINR(line.value_at_risk)}) remain at risk in stage ${line.primary_bottleneck_stage}.`;
  }
  const vendorPart = primary.primary_vendor_name
    ? ` (${primary.primary_po_id ? `${primary.primary_po_id} · ` : ""}${primary.primary_vendor_name}, ${fmtPct(primary.p_ready * 100)} arrival probability)`
    : "";
  const coPart =
    coBlockers.length > 0
      ? ` + ${coBlockers.length} co-blocker${coBlockers.length > 1 ? "s" : ""} (${coBlockers.slice(0, 2).map((c) => c.rm_code).join(", ")})`
      : "";
  return `Blocked primarily by ${primary.rm_code} (${primary.rm_name}) in ${primary.stage}${vendorPart} — short ${fmtNum(primary.shortfall_to_stock)} units against store stock${coPart}.`;
}

export function ExplorerPage({
  score,
  asOfDate,
  month,
  horizon,
  includeCancelled,
  reconcileStock,
  useMl,
  initialDay,
  initialOrder,
}: Props) {
  const [selectedDay, setSelectedDay] = useState<string>(initialDay || "");
  const [selectedOrder, setSelectedOrder] = useState<string>(initialOrder || "");
  const [quickFilter, setQuickFilter] = useState<QuickFilter>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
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
        use_ml: useMl,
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
  }, [asOfDate, month, horizon, includeCancelled, reconcileStock, useMl, selectedDay, selectedOrder]);

  const filteredLines = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return lines.filter((l) => {
      if (quickFilter === "blocked" && l.at_risk_qty <= 0.5) return false;
      if (quickFilter === "critical" && l.readiness_pct >= 40) return false;
      if (quickFilter === "past_due" && !l.is_after_due_date) return false;
      if (quickFilter === "ready" && l.readiness_pct < 90) return false;
      if (!q) return true;
      return (
        l.so_id.toLowerCase().includes(q) ||
        l.customer_name.toLowerCase().includes(q) ||
        l.fg_code.toLowerCase().includes(q) ||
        l.fg_name.toLowerCase().includes(q) ||
        (l.primary_bottleneck_rm || "").toLowerCase().includes(q) ||
        l.primary_bottleneck_stage.toLowerCase().includes(q)
      );
    });
  }, [lines, quickFilter, searchQuery]);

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
                setSearchQuery("");
                setQuickFilter("all");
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
            <div style={{ position: "relative" }}>
              <Search size={13} style={{ position: "absolute", left: 9, top: 9, color: "var(--muted)" }} />
              <input
                type="text"
                className="ctrl-input"
                style={{ paddingLeft: 28, width: 205 }}
                placeholder="Search SO, FG, RM, customer..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search plan lines"
              />
            </div>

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
          </div>
        </div>

        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 10 }}>
          {(
            [
              { id: "all", label: `All (${lines.length})` },
              { id: "blocked", label: "Blocked" },
              { id: "critical", label: "Critical (<40%)" },
              { id: "past_due", label: "Past Due" },
              { id: "ready", label: "Ready (>=90%)" },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              className={`pill-btn ${quickFilter === f.id ? "brand-active" : ""}`}
              onClick={() => setQuickFilter(f.id)}
            >
              {f.label}
            </button>
          ))}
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

              <div className="diagnosis-box">
                <b>Diagnosis:</b> {buildDiagnosis(activeLine)}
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

      <PoSupplierDrawer
        poId={drawerPoId}
        asOfDate={asOfDate}
        targetDate={activeLine?.build_date}
        onClose={() => setDrawerPoId(null)}
      />
    </div>
  );
}
