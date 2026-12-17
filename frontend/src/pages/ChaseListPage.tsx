import { useEffect, useMemo, useState } from "react";
import { Download, Layers, PlayCircle } from "lucide-react";
import { api, downloadCsv, fmtINR, fmtNum, monthLabel } from "../api/client";
import { PoSupplierDrawer } from "../components/PoSupplierDrawer";
import type { ChaseAction, ChaseListResponse, WhatIfPreset } from "../types";

const CHASE_OWNER_STORAGE_KEY = "destila_chase_owner";

interface Props {
  asOfDate: string;
  month: string;
  horizon: string;
  includeCancelled: boolean;
  reconcileStock: boolean;
  useMl: boolean;
  onSimulateAction: (action: ChaseAction) => void;
  onSimulatePreset: (preset: WhatIfPreset) => void;
}

export function ChaseListPage({
  asOfDate,
  month,
  horizon,
  includeCancelled,
  reconcileStock,
  useMl,
  onSimulateAction,
  onSimulatePreset,
}: Props) {
  const [data, setData] = useState<ChaseListResponse | null>(null);
  const [owner, setOwner] = useState<string>(() => localStorage.getItem(CHASE_OWNER_STORAGE_KEY) || "");
  const [stage, setStage] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);
  const [drawerPo, setDrawerPo] = useState<{ poId: string; targetDate?: string } | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const handleChangeOwner = (nextOwner: string) => {
    setOwner(nextOwner);
    if (nextOwner) {
      localStorage.setItem(CHASE_OWNER_STORAGE_KEY, nextOwner);
    } else {
      localStorage.removeItem(CHASE_OWNER_STORAGE_KEY);
    }
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .chaseList({
        as_of_date: asOfDate,
        month,
        horizon,
        include_cancelled: includeCancelled,
        reconcile_missing_snapshots: reconcileStock,
        use_ml: useMl,
        owner: owner || undefined,
        stage: stage || undefined,
      })
      .then((res) => {
        if (!cancelled) {
          setData(res);
          setSelectedIds([]);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [asOfDate, month, horizon, includeCancelled, reconcileStock, useMl, owner, stage]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const selectedActions = useMemo(() => {
    if (!data) return [];
    const set = new Set(selectedIds);
    return data.actions.filter((a) => set.has(a.action_id));
  }, [data, selectedIds]);

  const handleSimulateSelected = () => {
    if (selectedActions.length === 0) return;
    const arrived = new Set<string>();
    const approvePos = new Set<string>();
    const approveBoms = new Set<string>();
    const extraStock: { so_id: string; rm_code: string; qty: number }[] = [];
    for (const a of selectedActions) {
      const p = a.what_if_preset || {};
      p.mark_po_arrived?.forEach((x) => arrived.add(x));
      p.approve_po_ids?.forEach((x) => approvePos.add(x));
      p.approve_bom_fgs?.forEach((x) => approveBoms.add(x));
      p.extra_stock?.forEach((x) => extraStock.push(x));
    }
    onSimulatePreset({
      mark_po_arrived: Array.from(arrived),
      approve_po_ids: Array.from(approvePos),
      approve_bom_fgs: Array.from(approveBoms),
      extra_stock: extraStock,
    });
  };

  const handleExportCsv = () => {
    if (!data) return;
    downloadCsv(
      `destila_chase_${month}_${asOfDate}.csv`,
      ["Rank", "Title", "Severity", "Stage", "Owner", "SO", "Customer", "FG", "RM", "PO", "NeedBy", "RMGap", "StandaloneUnlockINR", "ExposedINR", "CoBlockers"],
      data.actions.map((a, idx) => [
        idx + 1,
        a.title,
        a.severity,
        a.stage,
        a.owner_name,
        a.so_id,
        a.customer_name,
        a.fg_code,
        a.rm_code,
        a.po_id,
        a.earliest_build_date,
        a.shortfall_rm_qty,
        Math.round(a.standalone_unlock_value_inr),
        Math.round(a.exposed_value_inr),
        a.co_blockers_count,
      ])
    );
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div className="card" style={{ padding: "14px 18px" }}>
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 20 }}>
              Ranked Chase List · {monthLabel(month)} (as of {asOfDate})
            </h2>
            <div style={{ fontSize: 13, color: "var(--muted)" }}>
              Ordered by standalone ₹ value unlocked when cleared (plus multi-part kit bundles &amp; batch What-If simulation).
            </div>
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <select
              className="ctrl-select"
              value={owner}
              onChange={(e) => handleChangeOwner(e.target.value)}
              aria-label="Filter chase actions by owner"
            >
              <option value="">All Owners (Save My Queue)</option>
              {data?.owners.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>

            <select
              className="ctrl-select"
              value={stage}
              onChange={(e) => setStage(e.target.value)}
              aria-label="Filter chase actions by stage"
            >
              <option value="">All Stages</option>
              {data?.stages.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>

            {selectedIds.length > 0 && (
              <>
                <button type="button" className="btn btn-primary btn-sm" onClick={handleSimulateSelected}>
                  <PlayCircle size={13} /> Simulate Selected ({selectedIds.length})
                </button>
                <button type="button" className="btn btn-sm" onClick={() => setSelectedIds([])}>
                  Clear
                </button>
              </>
            )}

            <button type="button" className="btn btn-sm" onClick={handleExportCsv} disabled={!data}>
              <Download size={13} /> Export CSV
            </button>
          </div>
        </div>
        {owner && (
          <div style={{ marginTop: 8, fontSize: 12, color: "var(--muted)" }}>
            Saved &ldquo;My Queue&rdquo; filter active for <b>{owner}</b>.{" "}
            <button
              type="button"
              style={{ border: 0, background: "transparent", color: "var(--brand-h)", cursor: "pointer", padding: 0, fontWeight: 600 }}
              onClick={() => handleChangeOwner("")}
            >
              Show all owners
            </button>
          </div>
        )}
      </div>

      {data && data.bundles && data.bundles.length > 0 && (
        <div className="card" style={{ padding: "12px 16px" }}>
          <div className="card-title" style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 10 }}>
            <Layers size={14} color="var(--brand)" />
            Top Multi-Part Kit Bundles (Co-Blocking Action Sets)
          </div>
          <div className="grid g3" style={{ gap: 10 }}>
            {data.bundles.map((b) => (
              <div
                key={b.bundle_id}
                style={{
                  border: "1px solid var(--hair)",
                  borderRadius: 10,
                  padding: "10px 12px",
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                  gap: 8,
                  background: "var(--s2)",
                }}
              >
                <div>
                  <div style={{ fontWeight: 700, fontSize: 13 }}>{b.title}</div>
                  <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 2 }}>
                    {b.customer_name} · Owners: <b>{b.owners.join(", ")}</b>
                  </div>
                  <ul style={{ margin: "6px 0 0", paddingLeft: 16, fontSize: 11.5, color: "var(--muted)" }}>
                    {b.action_titles.slice(0, 3).map((t) => (
                      <li key={t}>{t}</li>
                    ))}
                  </ul>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: 6, borderTop: "1px solid var(--hair)" }}>
                  <div className="num" style={{ fontWeight: 700, color: "var(--ok)", fontSize: 13 }}>
                    +{fmtINR(b.bundle_unlock_value_inr)} ({fmtNum(b.bundle_unlock_units, 1)}u)
                  </div>
                  <button type="button" className="btn btn-sm btn-primary" onClick={() => onSimulatePreset(b.what_if_preset)}>
                    <PlayCircle size={12} /> Simulate Bundle
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="card" style={{ padding: 14 }}>
        {loading && !data && <div style={{ color: "var(--muted)" }}>Ranking actions...</div>}
        {data && (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th style={{ width: 28 }}>Pick</th>
                  <th>#</th>
                  <th>Action &amp; Root Cause</th>
                  <th>Owner</th>
                  <th>Stage</th>
                  <th>Need By</th>
                  <th className="text-right">RM Gap</th>
                  <th className="text-right">Standalone Unlock</th>
                  <th className="text-right">Total Exposed</th>
                  <th className="text-right">Simulate</th>
                </tr>
              </thead>
              <tbody>
                {data.actions.map((a, idx) => {
                  const hasPreset = Object.keys(a.what_if_preset || {}).length > 0;
                  const checked = selectedIds.includes(a.action_id);
                  return (
                    <tr key={a.action_id} className={checked ? "row-selected" : ""}>
                      <td>
                        <input
                          type="checkbox"
                          disabled={!hasPreset}
                          checked={checked}
                          onChange={() => toggleSelect(a.action_id)}
                          aria-label={`Select ${a.title}`}
                        />
                      </td>
                      <td className="mono" style={{ fontWeight: 700, color: "var(--brand-h)" }}>
                        {idx + 1}
                      </td>
                      <td>
                        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                          <span style={{ fontWeight: 600 }}>{a.title}</span>
                          <span
                            className={`badge ${
                              a.severity === "Critical"
                                ? "badge-danger"
                                : a.severity === "High"
                                  ? "badge-warn"
                                  : "badge-neutral"
                            }`}
                          >
                            {a.severity}
                          </span>
                        </div>
                        <div style={{ fontSize: 12.5, color: "var(--muted)", marginTop: 2 }}>
                          {a.detail} · <span className="mono">{a.so_id}</span> ({a.customer_name})
                          {a.po_id && (
                            <>
                              {" · "}
                              <button
                                type="button"
                                className="btn btn-sm"
                                style={{ padding: "1px 6px", fontSize: 11.5 }}
                                onClick={() => setDrawerPo({ poId: a.po_id!, targetDate: a.earliest_build_date })}
                              >
                                Inspect {a.po_id}
                              </button>
                            </>
                          )}
                        </div>
                        {a.co_blockers_count > 0 && (
                          <div style={{ fontSize: 11.5, color: "var(--warn)", marginTop: 2 }}>
                            Note: {a.co_blockers_count} other part(s) also block {a.fg_code}; clearing alone may hit secondary bottleneck.
                          </div>
                        )}
                      </td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{a.owner_name}</div>
                        <div style={{ fontSize: 11.5, color: "var(--muted)" }}>{a.owner_role}</div>
                      </td>
                      <td>
                        <span className="badge badge-neutral">{a.stage}</span>
                      </td>
                      <td className="mono">{a.earliest_build_date}</td>
                      <td className="text-right num">{fmtNum(a.shortfall_rm_qty)}</td>
                      <td className="text-right num">
                        <div style={{ fontWeight: 700, color: a.standalone_unlock_value_inr > 0 ? "var(--ok)" : "var(--muted)" }}>
                          +{fmtINR(a.standalone_unlock_value_inr)}
                        </div>
                        <div style={{ fontSize: 11.5, color: "var(--muted)" }}>+{fmtNum(a.standalone_unlock_units, 1)}u</div>
                      </td>
                      <td className="text-right num">
                        <div style={{ fontWeight: 600 }}>{fmtINR(a.exposed_value_inr)}</div>
                        <div style={{ fontSize: 11.5, color: "var(--muted)" }}>{fmtNum(a.exposed_units, 1)}u</div>
                      </td>
                      <td className="text-right">
                        {hasPreset ? (
                          <button type="button" className="btn btn-sm btn-primary" onClick={() => onSimulateAction(a)}>
                            <PlayCircle size={13} /> Simulate
                          </button>
                        ) : (
                          <span style={{ fontSize: 12, color: "var(--muted)" }}>Hygiene</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <PoSupplierDrawer
        poId={drawerPo?.poId || null}
        asOfDate={asOfDate}
        targetDate={drawerPo?.targetDate}
        onClose={() => setDrawerPo(null)}
      />
    </div>
  );
}
