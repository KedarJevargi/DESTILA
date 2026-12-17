import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Download, ExternalLink, PhoneCall, Search } from "lucide-react";
import { api, downloadCsv, fmtINR, fmtNum } from "../api/client";
import { PoSupplierDrawer } from "../components/PoSupplierDrawer";
import type { VCIItem, VCIResponse } from "../types";

const INBOX_OWNER_STORAGE_KEY = "destila_inbox_owner";

interface Props {
  asOfDate: string;
  onJumpToOrder: (soId: string) => void;
}

export function ValueChainInboxPage({ asOfDate, onJumpToOrder }: Props) {
  const [viewMode, setViewMode] = useState<"ceo" | "buyer">("ceo");
  const [displayMode, setDisplayMode] = useState<"tree" | "table">("tree");
  const [stage, setStage] = useState<string>("");
  const [owner, setOwner] = useState<string>(() => localStorage.getItem(INBOX_OWNER_STORAGE_KEY) || "");
  const [severity, setSeverity] = useState<string>("");
  const [customer, setCustomer] = useState<string>("");
  const [vendor, setVendor] = useState<string>("");
  const [month, setMonth] = useState<string>("");
  const [search, setSearch] = useState<string>("");
  const [hideCancelled, setHideCancelled] = useState<boolean>(false);
  const [hideFalseShorts, setHideFalseShorts] = useState<boolean>(false);
  const [data, setData] = useState<VCIResponse | null>(null);
  const [expandedNodes, setExpandedNodes] = useState<Record<string, boolean>>({});
  const [drawerPo, setDrawerPo] = useState<{ poId: string; targetDate?: string } | null>(null);

  const handleChangeOwner = (nextOwner: string) => {
    setOwner(nextOwner);
    if (nextOwner) {
      localStorage.setItem(INBOX_OWNER_STORAGE_KEY, nextOwner);
    } else {
      localStorage.removeItem(INBOX_OWNER_STORAGE_KEY);
    }
  };

  const handleExportCsv = () => {
    if (!data) return;
    downloadCsv(
      `destila_inbox_${month || "all"}.csv`,
      ["Severity", "Customer", "SO", "DueDate", "FG", "BuildDate", "PlannedQty", "RM", "RMName", "Need", "Usable", "Stage", "Owner", "DaysInStage", "Vendor", "PO", "ValueAtRisk", "RootCause"],
      data.items.map((r) => [
        r.severity,
        r.customer,
        r.so_id,
        r.so_due_date,
        r.fg_code,
        r.build_date,
        r.planned_qty,
        r.rm_code,
        r.rm_name,
        r.qty_needed,
        r.qty_usable,
        r.stage,
        r.owner,
        r.days_in_stage,
        r.vendor,
        r.po_id,
        r.value_at_risk,
        r.root_cause,
      ])
    );
  };

  useEffect(() => {
    let cancelled = false;
    api
      .inbox({
        stage: stage || undefined,
        owner: owner || undefined,
        severity: severity || undefined,
        customer: customer || undefined,
        vendor: vendor || undefined,
        month: month || undefined,
        search: search || undefined,
        hide_cancelled: hideCancelled,
        hide_false_shorts: hideFalseShorts,
      })
      .then((res) => {
        if (!cancelled) setData(res);
      });
    return () => {
      cancelled = true;
    };
  }, [stage, owner, severity, customer, vendor, month, search, hideCancelled, hideFalseShorts]);

  // Build Customer -> SO -> FG -> RM hierarchy
  const tree = useMemo(() => {
    if (!data) return [];
    const custMap = new Map<
      string,
      {
        customer: string;
        orders: Map<
          string,
          {
            so_id: string;
            so_due_date: string;
            so_value: number;
            is_cancelled: boolean;
            fgs: Map<
              string,
              {
                key: string;
                fg_code: string;
                fg_name: string;
                build_date: string;
                planned_qty: number;
                value_at_risk: number | null;
                rms: VCIItem[];
              }
            >;
          }
        >;
      }
    >();

    for (const r of data.items) {
      if (!custMap.has(r.customer)) {
        custMap.set(r.customer, { customer: r.customer, orders: new Map() });
      }
      const cObj = custMap.get(r.customer)!;
      if (!cObj.orders.has(r.so_id)) {
        cObj.orders.set(r.so_id, {
          so_id: r.so_id,
          so_due_date: r.so_due_date,
          so_value: r.so_value,
          is_cancelled: r.is_cancelled_so,
          fgs: new Map(),
        });
      }
      const oObj = cObj.orders.get(r.so_id)!;
      const fgKey = `${r.fg_code}::${r.build_date}`;
      if (!oObj.fgs.has(fgKey)) {
        oObj.fgs.set(fgKey, {
          key: fgKey,
          fg_code: r.fg_code,
          fg_name: r.fg_name,
          build_date: r.build_date,
          planned_qty: r.planned_qty,
          value_at_risk: r.value_at_risk,
          rms: [],
        });
      }
      oObj.fgs.get(fgKey)!.rms.push(r);
    }

    return Array.from(custMap.values()).map((c) => {
      const orders = Array.from(c.orders.values()).map((o) => {
        const fgs = Array.from(o.fgs.values());
        const varSum = fgs.reduce((acc, f) => acc + (f.value_at_risk || 0), 0);
        const rmCount = fgs.reduce((acc, f) => acc + f.rms.length, 0);
        return { ...o, fgs, varSum, rmCount };
      });
      const varSum = orders.reduce((acc, o) => acc + o.varSum, 0);
      const rmCount = orders.reduce((acc, o) => acc + o.rmCount, 0);
      return { customer: c.customer, orders, varSum, rmCount };
    });
  }, [data]);

  const toggleNode = (k: string) => {
    setExpandedNodes((prev) => ({ ...prev, [k]: !prev[k] }));
  };

  const expandAll = (expand: boolean) => {
    if (!expand) {
      setExpandedNodes({});
      return;
    }
    const next: Record<string, boolean> = {};
    for (const c of tree) {
      next[`c:${c.customer}`] = true;
      for (const o of c.orders) {
        next[`o:${c.customer}:${o.so_id}`] = true;
        for (const f of o.fgs) {
          next[`f:${o.so_id}:${f.key}`] = true;
        }
      }
    }
    setExpandedNodes(next);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div className="card" style={{ padding: "14px 18px" }}>
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: 20 }}>Value Chain Inbox</h2>
              <span className="badge badge-brand">
                {data ? `${fmtNum(data.total_rows)} Blockers` : "Loading..."}
              </span>
            </div>
            <div style={{ fontSize: 13, color: "var(--muted)" }}>
              Replaces Excel scrolling with live CEO risk views, Buyer supplier-call queues, and expandable Customer → SO → FG → RM trees.
            </div>
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              className={`pill-btn ${viewMode === "ceo" ? "brand-active" : ""}`}
              onClick={() => setViewMode("ceo")}
            >
              CEO Risk Overview
            </button>
            <button
              type="button"
              className={`pill-btn ${viewMode === "buyer" ? "brand-active" : ""}`}
              onClick={() => setViewMode("buyer")}
            >
              Buyer Call Queue
            </button>
            <button type="button" className="btn btn-sm" onClick={handleExportCsv} disabled={!data}>
              <Download size={13} /> Export CSV
            </button>
          </div>
        </div>

        {/* 7-Stage Interactive Pipeline Funnel */}
        {data && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 8, marginTop: 14 }}>
            {data.stage_counts.map((sc, i) => {
              const active = stage === sc.stage;
              return (
                <button
                  key={sc.stage}
                  type="button"
                  onClick={() => setStage(active ? "" : sc.stage)}
                  style={{
                    textAlign: "left",
                    padding: "8px 10px",
                    borderRadius: 10,
                    border: active ? "2px solid var(--brand)" : "1px solid var(--hair)",
                    background: active ? "var(--brand-soft)" : "var(--s2)",
                    cursor: "pointer",
                  }}
                >
                  <div style={{ fontSize: 11, color: "var(--muted)", fontWeight: 600 }}>STAGE {i + 1}</div>
                  <div style={{ fontSize: 12.5, fontWeight: 600, color: "var(--ink)" }}>{sc.stage}</div>
                  <div className="num" style={{ fontSize: 18, fontWeight: 700, color: "var(--brand-h)" }}>
                    {fmtNum(sc.count)}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Filters & Data Hygiene Overlay */}
      <div className="card" style={{ padding: "12px 16px" }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
          <div style={{ position: "relative", flex: "1 1 220px" }}>
            <Search size={14} style={{ position: "absolute", left: 10, top: 9, color: "var(--muted)" }} />
            <input
              type="text"
              className="ctrl-input"
              style={{ width: "100%", paddingLeft: 30 }}
              placeholder="Search SO, FG, RM, vendor, PO, root cause..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <select className="ctrl-select" value={owner} onChange={(e) => handleChangeOwner(e.target.value)}>
            <option value="">All Owners ({data?.facets.owners.length || 0})</option>
            {data?.facets.owners.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>

          <select className="ctrl-select" value={severity} onChange={(e) => setSeverity(e.target.value)}>
            <option value="">All Severities</option>
            <option value="Critical">Critical</option>
            <option value="Warning">Warning</option>
            <option value="Watch">Watch</option>
          </select>

          <select className="ctrl-select" value={customer} onChange={(e) => setCustomer(e.target.value)}>
            <option value="">All Customers</option>
            {data?.facets.customers.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select className="ctrl-select" value={vendor} onChange={(e) => setVendor(e.target.value)}>
            <option value="">All Vendors</option>
            {data?.facets.vendors.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>

          <select className="ctrl-select" value={month} onChange={(e) => setMonth(e.target.value)}>
            <option value="">All Months</option>
            {data?.facets.months.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>

          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              setStage("");
              handleChangeOwner("");
              setSeverity("");
              setCustomer("");
              setVendor("");
              setMonth("");
              setSearch("");
            }}
          >
            Clear Filters
          </button>
        </div>

        {data && (
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 10, marginTop: 10, paddingTop: 10, borderTop: "1px solid var(--hair)" }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", fontSize: 12.5 }}>
              <span className="num">
                Showing <b>{fmtNum(data.total_rows)}</b> problems · Deduplicated FG Value at Risk:{" "}
                <b style={{ color: "var(--brand-h)" }}>{fmtINR(data.total_unique_value_at_risk)}</b>
              </span>
              <span className="badge badge-warn">
                {data.hygiene_counts.missing_price_rows} unpriced SO-128 rows
              </span>
              <button
                type="button"
                className={`pill-btn ${hideCancelled ? "active" : ""}`}
                onClick={() => setHideCancelled((v) => !v)}
              >
                {hideCancelled ? "Hidden" : "Hide"} Cancelled SO-113 ({data.hygiene_counts.cancelled_so_rows})
              </button>
              <button
                type="button"
                className={`pill-btn ${hideFalseShorts ? "active" : ""}`}
                onClick={() => setHideFalseShorts((v) => !v)}
              >
                {hideFalseShorts ? "Hidden" : "Hide"} Snapshot-Omitted QC Stock ({data.hygiene_counts.false_short_from_missing_snapshot})
              </button>
            </div>

            <div style={{ display: "flex", gap: 6 }}>
              <button
                type="button"
                className={`pill-btn ${displayMode === "tree" ? "active" : ""}`}
                onClick={() => setDisplayMode("tree")}
              >
                Hierarchy Tree
              </button>
              <button
                type="button"
                className={`pill-btn ${displayMode === "table" ? "active" : ""}`}
                onClick={() => setDisplayMode("table")}
              >
                Flat Table
              </button>
            </div>
          </div>
        )}
      </div>

      {/* CEO or Buyer Analytics Strip */}
      {data && viewMode === "ceo" && (
        <div className="grid g2">
          <div className="card">
            <div className="card-title">CEO View · Customers Most at Risk (Click to Filter)</div>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Customer</th>
                  <th className="text-right">Orders</th>
                  <th className="text-right">Critical</th>
                  <th className="text-right">Blockers</th>
                  <th className="text-right">Value at Risk</th>
                </tr>
              </thead>
              <tbody>
                {data.customer_summary.map((c) => (
                  <tr
                    key={c.customer}
                    className={`clickable ${customer === c.customer ? "row-selected" : ""}`}
                    onClick={() => setCustomer(customer === c.customer ? "" : c.customer)}
                  >
                    <td style={{ fontWeight: 600 }}>{c.customer}</td>
                    <td className="text-right num">{c.orders_count}</td>
                    <td className="text-right num" style={{ color: "var(--danger)" }}>
                      {c.critical_count}
                    </td>
                    <td className="text-right num">{c.problems_count}</td>
                    <td className="text-right num" style={{ fontWeight: 700, color: "var(--brand-h)" }}>
                      {fmtINR(c.value_at_risk)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="card">
            <div className="card-title">CEO View · Risk by Owner (Click Owner to Filter)</div>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Owner</th>
                  <th className="text-right">Critical</th>
                  <th className="text-right">Open Items</th>
                  <th className="text-right">Value at Risk</th>
                </tr>
              </thead>
              <tbody>
                {data.owner_summary.map((o) => (
                  <tr
                    key={o.owner}
                    className={`clickable ${owner === o.owner ? "row-selected" : ""}`}
                    onClick={() => handleChangeOwner(owner === o.owner ? "" : o.owner)}
                  >
                    <td style={{ fontWeight: 600 }}>{o.owner}</td>
                    <td className="text-right num" style={{ color: "var(--danger)" }}>
                      {o.critical_count}
                    </td>
                    <td className="text-right num">{o.problems_count}</td>
                    <td className="text-right num" style={{ fontWeight: 700 }}>
                      {fmtINR(o.value_at_risk)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {data && viewMode === "buyer" && (
        <div className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
            <div className="card-title" style={{ margin: 0 }}>
              <PhoneCall size={13} style={{ verticalAlign: "text-bottom", marginRight: 5 }} />
              Buyer Call Queue · Grouped by Vendor &amp; PO ({data.vendor_call_list.length} calls)
            </div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {data.facets.owners.map((o) => (
                <button
                  key={o}
                  type="button"
                  className={`pill-btn ${owner === o ? "brand-active" : ""}`}
                  onClick={() => handleChangeOwner(owner === o ? "" : o)}
                >
                  {o}
                </button>
              ))}
            </div>
          </div>

          <div className="table-wrap" style={{ maxHeight: 300, overflowY: "auto" }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Severity</th>
                  <th>Supplier &amp; PO</th>
                  <th>Owner</th>
                  <th>Stage</th>
                  <th className="text-right">Days Stuck</th>
                  <th>Orders Affected</th>
                  <th className="text-right">Value at Risk</th>
                </tr>
              </thead>
              <tbody>
                {data.vendor_call_list.slice(0, 40).map((vc) => (
                  <tr
                    key={`${vc.vendor}-${vc.po_id}`}
                    className="clickable"
                    onClick={() => setVendor(vendor === vc.vendor ? "" : vc.vendor)}
                  >
                    <td>
                      <span
                        className={`badge ${
                          vc.severity === "Critical"
                            ? "badge-danger"
                            : vc.severity === "Warning"
                              ? "badge-warn"
                              : "badge-neutral"
                        }`}
                      >
                        {vc.severity}
                      </span>
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{vc.vendor}</div>
                      <div className="mono" style={{ fontSize: 12, color: "var(--muted)", display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        {vc.po_id.startsWith("PO-") ? (
                          <button
                            type="button"
                            className="btn btn-sm"
                            style={{ padding: "1px 6px", fontSize: 11.5 }}
                            onClick={(e) => {
                              e.stopPropagation();
                              setDrawerPo({ poId: vc.po_id });
                            }}
                          >
                            {vc.po_id}
                          </button>
                        ) : (
                          <span>{vc.po_id}</span>
                        )}
                        <span>({vc.problems_count} parts)</span>
                      </div>
                    </td>
                    <td>{vc.owner}</td>
                    <td>{vc.stage}</td>
                    <td className="text-right num" style={{ fontWeight: 700 }}>
                      {vc.days_in_stage}d
                    </td>
                    <td className="mono" style={{ fontSize: 12 }}>
                      {vc.orders_affected.join(", ")}
                    </td>
                    <td className="text-right num" style={{ fontWeight: 700, color: "var(--brand-h)" }}>
                      {fmtINR(vc.value_at_risk)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Main Drillable Hierarchy Tree or Flat Table */}
      {data && displayMode === "tree" && (
        <div className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
            <div className="card-title" style={{ margin: 0 }}>
              Customer → Sales Order → Finished Good → Raw Material Tree
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              <button type="button" className="btn btn-sm" onClick={() => expandAll(true)}>
                Expand All
              </button>
              <button type="button" className="btn btn-sm" onClick={() => expandAll(false)}>
                Collapse All
              </button>
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {tree.map((c) => {
              const cKey = `c:${c.customer}`;
              const cOpen = !!expandedNodes[cKey];
              return (
                <div key={cKey} style={{ border: "1px solid var(--hair)", borderRadius: 10, overflow: "hidden" }}>
                  <div
                    className="clickable"
                    onClick={() => toggleNode(cKey)}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      padding: "10px 14px",
                      background: "var(--s2)",
                      fontWeight: 700,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      {cOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                      <span>{c.customer}</span>
                      <span className="badge badge-neutral">
                        {c.orders.length} orders · {c.rmCount} problems
                      </span>
                    </div>
                    <span className="num" style={{ color: "var(--brand-h)" }}>
                      {fmtINR(c.varSum)} at risk
                    </span>
                  </div>

                  {cOpen && (
                    <div style={{ padding: "8px 14px 12px 28px", display: "flex", flexDirection: "column", gap: 8 }}>
                      {c.orders.map((o) => {
                        const oKey = `o:${c.customer}:${o.so_id}`;
                        const oOpen = !!expandedNodes[oKey];
                        return (
                          <div key={oKey} style={{ borderLeft: "2px solid var(--s3)", paddingLeft: 12 }}>
                            <div
                              className="clickable"
                              onClick={() => toggleNode(oKey)}
                              style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "5px 0" }}
                            >
                              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                                {oOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                                <span className="mono" style={{ fontWeight: 700 }}>
                                  {o.so_id}
                                </span>
                                <span style={{ fontSize: 12.5, color: "var(--muted)" }}>
                                  Due {o.so_due_date} · SO Val {fmtINR(o.so_value)}
                                </span>
                                {!o.is_cancelled && (
                                  <button
                                    type="button"
                                    className="btn btn-sm"
                                    style={{ padding: "1px 7px", fontSize: 11 }}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onJumpToOrder(o.so_id);
                                    }}
                                  >
                                    <ExternalLink size={11} /> Drill-Down
                                  </button>
                                )}
                                {o.is_cancelled && <span className="badge badge-danger">Cancelled SO</span>}
                              </div>
                              <span className="num" style={{ fontWeight: 600 }}>
                                {fmtINR(o.varSum)} ({o.rmCount} parts)
                              </span>
                            </div>

                            {oOpen && (
                              <div style={{ paddingLeft: 18, display: "flex", flexDirection: "column", gap: 8, marginTop: 4 }}>
                                {o.fgs.map((f) => {
                                  const fKey = `f:${o.so_id}:${f.key}`;
                                  const fOpen = !!expandedNodes[fKey];
                                  return (
                                    <div key={fKey} style={{ borderLeft: "2px solid var(--brand-soft)", paddingLeft: 10 }}>
                                      <div
                                        className="clickable"
                                        onClick={() => toggleNode(fKey)}
                                        style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "4px 0" }}
                                      >
                                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                                          {fOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                                          <span className="mono" style={{ fontWeight: 600 }}>
                                            {f.fg_code}
                                          </span>
                                          <span>{f.fg_name}</span>
                                          <span className="badge badge-neutral">
                                            Build {f.build_date} · {fmtNum(f.planned_qty)}u
                                          </span>
                                        </div>
                                        <span className="num" style={{ fontWeight: 600, color: "var(--brand-h)" }}>
                                          {fmtINR(f.value_at_risk)}
                                        </span>
                                      </div>

                                      {fOpen && (
                                        <div className="table-wrap" style={{ marginTop: 6 }}>
                                          <table className="data-table">
                                            <thead>
                                              <tr>
                                                <th>RM Code &amp; Name</th>
                                                <th className="text-right">Need / Usable</th>
                                                <th>Stage</th>
                                                <th>Owner</th>
                                                <th className="text-right">Days</th>
                                                <th>Root Cause / Vendor / PO</th>
                                                <th>Severity</th>
                                              </tr>
                                            </thead>
                                            <tbody>
                                              {f.rms.map((rm) => (
                                                <tr key={rm.id}>
                                                  <td>
                                                    <span className="mono" style={{ fontWeight: 600 }}>
                                                      {rm.rm_code}
                                                    </span>{" "}
                                                    · {rm.rm_name}
                                                    {rm.has_ledger_stock_discrepancy && (
                                                      <div>
                                                        <span className="badge badge-warn">
                                                          Ledger shows {fmtNum(rm.reconciled_usable_qty)} usable (omitted in snapshot)
                                                        </span>
                                                      </div>
                                                    )}
                                                  </td>
                                                  <td className="text-right num">
                                                    {fmtNum(rm.qty_needed)} / {fmtNum(rm.qty_usable)}
                                                  </td>
                                                  <td>{rm.stage}</td>
                                                  <td>{rm.owner}</td>
                                                  <td className="text-right num">{rm.days_in_stage}d</td>
                                                  <td style={{ fontSize: 12.5 }}>
                                                    {rm.root_cause}
                                                    {rm.vendor && ` · ${rm.vendor}`}
                                                    {rm.po_id && (
                                                      <>
                                                        {" "}
                                                        <button
                                                          type="button"
                                                          className="btn btn-sm"
                                                          style={{ padding: "1px 6px", fontSize: 11 }}
                                                          onClick={() => setDrawerPo({ poId: rm.po_id!, targetDate: f.build_date })}
                                                        >
                                                          <span className="mono">{rm.po_id}</span>
                                                        </button>
                                                      </>
                                                    )}
                                                  </td>
                                                  <td>
                                                    <span
                                                      className={`badge ${
                                                        rm.severity === "Critical"
                                                          ? "badge-danger"
                                                          : rm.severity === "Warning"
                                                            ? "badge-warn"
                                                            : "badge-neutral"
                                                      }`}
                                                    >
                                                      {rm.severity}
                                                    </span>
                                                  </td>
                                                </tr>
                                              ))}
                                            </tbody>
                                          </table>
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {data && displayMode === "table" && (
        <div className="card">
          <div className="table-wrap" style={{ maxHeight: 580, overflowY: "auto" }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Severity</th>
                  <th>Customer / Order</th>
                  <th>FG / Build</th>
                  <th>Raw Material</th>
                  <th className="text-right">Need / Usable</th>
                  <th>Stage</th>
                  <th>Owner</th>
                  <th className="text-right">Days</th>
                  <th>Vendor / PO</th>
                  <th className="text-right">Value at Risk</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <span
                        className={`badge ${
                          r.severity === "Critical"
                            ? "badge-danger"
                            : r.severity === "Warning"
                              ? "badge-warn"
                              : "badge-neutral"
                        }`}
                      >
                        {r.severity}
                      </span>
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{r.customer}</div>
                      <div className="mono" style={{ fontSize: 12, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        {!r.is_cancelled_so ? (
                          <button
                            type="button"
                            className="btn btn-sm"
                            style={{ padding: "1px 6px", fontSize: 11 }}
                            onClick={() => onJumpToOrder(r.so_id)}
                            title="Inspect in Order & SKU Drill-Down"
                          >
                            {r.so_id}
                          </button>
                        ) : (
                          <span>{r.so_id}</span>
                        )}
                        <span style={{ color: "var(--muted)" }}>(due {r.so_due_date})</span>
                        {r.is_cancelled_so && <span className="badge badge-danger">Cancelled</span>}
                      </div>
                    </td>
                    <td>
                      <div className="mono" style={{ fontWeight: 600 }}>
                        {r.fg_code}
                      </div>
                      <div style={{ fontSize: 12, color: "var(--muted)" }}>
                        {r.build_date} · {fmtNum(r.planned_qty)}u
                      </div>
                    </td>
                    <td>
                      <div className="mono" style={{ fontWeight: 600 }}>
                        {r.rm_code}
                      </div>
                      <div style={{ fontSize: 12, color: "var(--muted)" }}>{r.rm_name}</div>
                      {r.has_ledger_stock_discrepancy && (
                        <span className="badge badge-warn">Ledger: {fmtNum(r.reconciled_usable_qty)}</span>
                      )}
                    </td>
                    <td className="text-right num">
                      {fmtNum(r.qty_needed)} / {fmtNum(r.qty_usable)}
                    </td>
                    <td>{r.stage}</td>
                    <td>{r.owner}</td>
                    <td className="text-right num">{r.days_in_stage}d</td>
                    <td style={{ fontSize: 12 }}>
                      <div>{r.vendor || "—"}</div>
                      {r.po_id && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          style={{ padding: "1px 6px", fontSize: 11, marginTop: 2 }}
                          onClick={() => setDrawerPo({ poId: r.po_id!, targetDate: r.build_date })}
                        >
                          <span className="mono">{r.po_id}</span>
                        </button>
                      )}
                    </td>
                    <td className="text-right num" style={{ fontWeight: 600 }}>
                      {fmtINR(r.value_at_risk)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <PoSupplierDrawer
        poId={drawerPo?.poId || null}
        asOfDate={asOfDate}
        targetDate={drawerPo?.targetDate}
        onClose={() => setDrawerPo(null)}
      />
    </div>
  );
}
