import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { api, fmtNum, fmtPct } from "../api/client";
import type { PODetailResponse } from "../types";

interface Props {
  poId: string | null;
  asOfDate: string;
  onClose: () => void;
}

export function PoSupplierDrawer({ poId, asOfDate, onClose }: Props) {
  const [data, setData] = useState<PODetailResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!poId) {
      setData(null);
      return;
    }
    let cancelled = false;
    setError(null);
    api
      .poDetail(poId, asOfDate)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message);
      });
    return () => {
      cancelled = true;
    };
  }, [poId, asOfDate]);

  if (!poId) return null;

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <div className="drawer-panel" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <div>
            <div className="ctrl-label">PO &amp; Supplier Dossier (as of {asOfDate})</div>
            <h2 style={{ margin: "2px 0 0", fontSize: 22 }}>{poId}</h2>
          </div>
          <button type="button" className="btn" onClick={onClose} aria-label="Close drawer">
            <X size={16} /> Close
          </button>
        </div>

        {error && <div className="callout-warn">{error}</div>}
        {!data && !error && <div style={{ color: "var(--muted)" }}>Loading PO details...</div>}

        {data && (
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <div className="grid g2">
              <div className="card" style={{ padding: 14 }}>
                <div className="card-title">Purchase Order</div>
                <div>
                  Status:{" "}
                  <span className={`badge ${data.status === "approved" ? "badge-ok" : "badge-danger"}`}>
                    {data.status}
                  </span>
                </div>
                <div style={{ marginTop: 6, fontSize: 13 }}>
                  Order: <b className="mono">{data.so_id}</b> · Buyer: <b>{data.buyer_name}</b>
                </div>
                <div style={{ fontSize: 13, color: "var(--muted)", marginTop: 4 }}>
                  Created: <span className="mono">{data.created_at}</span>
                  <br />
                  Approved: <span className="mono">{data.approved_at || "Not approved yet"}</span>
                  <br />
                  Age: <b>{data.age_days} days</b> · Billing: {data.currency}
                </div>
              </div>

              <div className="card" style={{ padding: 14 }}>
                <div className="card-title">Supplier Reliability (learned &lt; {asOfDate})</div>
                <div style={{ fontWeight: 700, fontSize: 15 }}>{data.vendor.name}</div>
                <div style={{ fontSize: 12.5, color: "var(--muted)", marginBottom: 8 }}>
                  {data.vendor.country} · {data.vendor.lane}
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <span className="badge badge-neutral">
                    Med Lead: {data.vendor.historical_median_cycle_days}d
                  </span>
                  <span className="badge badge-warn">
                    Late vs Promised: {fmtPct(data.vendor.historical_late_pct)}
                  </span>
                  <span className="badge badge-ok">
                    IQC Yield: {data.vendor.historical_yield_pct.toFixed(1)}%
                  </span>
                </div>
              </div>
            </div>

            {data.lines.map((ln) => (
              <div key={ln.po_line_id} className="card" style={{ padding: 14 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                  <div>
                    <div className="mono" style={{ fontWeight: 700 }}>
                      {ln.po_line_id} · {ln.rm_code}
                    </div>
                    <div style={{ fontSize: 13.5, color: "var(--muted)" }}>{ln.rm_name}</div>
                  </div>
                  <span className={`badge ${ln.open_qty > 0 ? "badge-brand" : "badge-ok"}`}>
                    Open: {fmtNum(ln.open_qty)} / {fmtNum(ln.qty_ordered)}
                  </span>
                </div>

                <div style={{ fontSize: 12.5, marginTop: 8, color: "var(--muted)" }}>
                  Promised: <span className="mono">{ln.promised_date}</span>
                  {ln.promised_before_approved && (
                    <span className="badge badge-warn" style={{ marginLeft: 8 }}>
                      Promised &lt; Approved anomaly
                    </span>
                  )}
                  {" · "}Received: <b>{fmtNum(ln.qty_received_as_of)}</b> · QC Passed:{" "}
                  <b>{fmtNum(ln.qty_passed_as_of)}</b> · Rejected: <b>{fmtNum(ln.qty_rejected_as_of)}</b>
                </div>

                {ln.receipts.length > 0 && (
                  <table className="data-table" style={{ marginTop: 10 }}>
                    <thead>
                      <tr>
                        <th>Receipt</th>
                        <th>Gate</th>
                        <th>GRN</th>
                        <th className="text-right">Qty</th>
                        <th>IQC</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ln.receipts.map((r) => (
                        <tr key={r.receipt_id}>
                          <td className="mono">{r.receipt_id}</td>
                          <td className="mono">{r.gate_date || "—"}</td>
                          <td className="mono">{r.grn_date}</td>
                          <td className="text-right num">{fmtNum(r.qty)}</td>
                          <td>
                            <span className={`badge ${r.qc_status === "Checked" ? "badge-ok" : "badge-warn"}`}>
                              {r.qc_status}
                            </span>
                            {r.qc_status === "Checked" && (
                              <span style={{ marginLeft: 6, fontSize: 12 }} className="num">
                                ({fmtNum(r.qty_passed)} pass / {fmtNum(r.qty_rejected)} rej)
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
