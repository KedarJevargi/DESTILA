import { useEffect, useState } from "react";
import { api, fmtNum } from "../api/client";
import type { DataQualityIssue } from "../types";

export function DataHealthPage() {
  const [issues, setIssues] = useState<DataQualityIssue[]>([]);
  const [expanded, setExpanded] = useState<Record<number, boolean>>({});

  useEffect(() => {
    api.dataQuality().then(setIssues);
  }, []);

  const highCnt = issues.filter((i) => i.severity === "High").length;
  const medCnt = issues.filter((i) => i.severity === "Medium").length;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="card" style={{ padding: "16px 20px", display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 20 }}>Data Quality Audit &amp; Visible Remediation Rules</h2>
          <div style={{ fontSize: 13, color: "var(--muted)" }}>
            Every gap, duplicate, missing stock record, cancelled order, and date contradiction found in <span className="mono">data/tables/</span> &amp; <span className="mono">value_chain_inbox.csv</span> is surfaced here—never hidden silently.
          </div>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <span className="badge badge-danger">{highCnt} High Impact</span>
          <span className="badge badge-warn">{medCnt} Medium Impact</span>
          <span className="badge badge-neutral">{issues.length} Total Audited</span>
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {issues.map((iss) => {
          const isOpen = !!expanded[iss.id];
          return (
            <div key={iss.id} className="card" style={{ padding: 16 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <span
                      className={`badge ${
                        iss.severity === "High"
                          ? "badge-danger"
                          : iss.severity === "Medium"
                            ? "badge-warn"
                            : "badge-neutral"
                      }`}
                    >
                      {iss.severity}
                    </span>
                    <span className="mono badge badge-neutral">{iss.table_name}</span>
                    <span className="num badge badge-brand">{fmtNum(iss.affected_count)} affected</span>
                  </div>
                  <h3 style={{ margin: "6px 0 4px", fontSize: 17 }}>{iss.title}</h3>
                  <p style={{ margin: 0, fontSize: 14, color: "var(--ink)" }}>{iss.summary}</p>
                  <div
                    style={{
                      marginTop: 8,
                      padding: "8px 12px",
                      borderRadius: 8,
                      background: "var(--ok-soft)",
                      color: "#1e4b1e",
                      fontSize: 13,
                    }}
                  >
                    <b>How we handle it visibly:</b> {iss.handling_rule}
                  </div>
                </div>

                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setExpanded({ ...expanded, [iss.id]: !isOpen })}
                >
                  {isOpen ? "Hide Examples" : "Inspect Rows"}
                </button>
              </div>

              {isOpen && (
                <pre
                  className="mono"
                  style={{
                    marginTop: 12,
                    padding: 12,
                    borderRadius: 10,
                    background: "#151515",
                    color: "#e6e4e0",
                    fontSize: 12,
                    overflowX: "auto",
                    maxHeight: 280,
                  }}
                >
                  {JSON.stringify(iss.examples, null, 2)}
                </pre>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
