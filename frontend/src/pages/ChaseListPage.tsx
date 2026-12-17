import { useEffect, useState } from "react";
import { PlayCircle } from "lucide-react";
import { api, fmtINR, fmtNum, monthLabel } from "../api/client";
import { PoSupplierDrawer } from "../components/PoSupplierDrawer";
import type { ChaseAction, ChaseListResponse } from "../types";

interface Props {
  asOfDate: string;
  month: string;
  horizon: string;
  includeCancelled: boolean;
  reconcileStock: boolean;
  onSimulateAction: (action: ChaseAction) => void;
}

export function ChaseListPage({
  asOfDate,
  month,
  horizon,
  includeCancelled,
  reconcileStock,
  onSimulateAction,
}: Props) {
  const [data, setData] = useState<ChaseListResponse | null>(null);
  const [owner, setOwner] = useState<string>("");
  const [stage, setStage] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);
  const [drawerPoId, setDrawerPoId] = useState<string | null>(null);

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
        owner: owner || undefined,
        stage: stage || undefined,
      })
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [asOfDate, month, horizon, includeCancelled, reconcileStock, owner, stage]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div className="card" style={{ padding: "14px 18px" }}>
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 20 }}>
              Ranked Chase List · {monthLabel(month)} (as of {asOfDate})
            </h2>
            <div style={{ fontSize: 13, color: "var(--muted)" }}>
              Ordered by standalone ₹ value unlocked when cleared (plus total exposed value &amp; co-blockers).
            </div>
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <select
              className="ctrl-select"
              value={owner}
              onChange={(e) => setOwner(e.target.value)}
              aria-label="Filter chase actions by owner"
            >
              <option value="">All Owners</option>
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
          </div>
        </div>
      </div>

      <div className="card" style={{ padding: 14 }}>
        {loading && !data && <div style={{ color: "var(--muted)" }}>Ranking actions...</div>}
        {data && (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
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
                {data.actions.map((a, idx) => (
                  <tr key={a.action_id}>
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
                              onClick={() => setDrawerPoId(a.po_id)}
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
                      {Object.keys(a.what_if_preset || {}).length > 0 ? (
                        <button type="button" className="btn btn-sm btn-primary" onClick={() => onSimulateAction(a)}>
                          <PlayCircle size={13} /> Simulate
                        </button>
                      ) : (
                        <span style={{ fontSize: 12, color: "var(--muted)" }}>Hygiene</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <PoSupplierDrawer poId={drawerPoId} asOfDate={asOfDate} onClose={() => setDrawerPoId(null)} />
    </div>
  );
}
