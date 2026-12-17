import { useState } from "react";
import { fmtINR, fmtNum, fmtPct } from "../api/client";
import type { DailyReadinessItem } from "../types";

interface Props {
  days: DailyReadinessItem[];
  onSelectDay?: (buildDate: string) => void;
  selectedDay?: string | null;
}

export function DailySpreadChart({ days, onSelectDay, selectedDay }: Props) {
  const [hovered, setHovered] = useState<DailyReadinessItem | null>(null);

  if (days.length === 0) {
    return <div style={{ color: "var(--muted)", padding: 20 }}>No planned build days in this month.</div>;
  }

  const maxPlanned = Math.max(950, ...days.map((d) => d.planned_qty));
  const chartH = 210;
  const barW = Math.max(18, Math.min(38, Math.floor(880 / days.length) - 6));
  const gap = 8;
  const padL = 44;
  const padB = 34;
  const totalW = padL + days.length * (barW + gap) + 20;
  const capY = chartH - (900 / maxPlanned) * (chartH - 16);

  return (
    <div>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 10, marginBottom: 10 }}>
        <div style={{ display: "flex", gap: 14, flexWrap: "wrap", fontSize: 12.5 }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
            <span style={{ width: 10, height: 10, borderRadius: 2, background: "var(--ok)" }} />
            Built / Ready in Stores
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
            <span style={{ width: 10, height: 10, borderRadius: 2, background: "#D49B2A" }} />
            Expected from Supply (PO / IQC)
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
            <span style={{ width: 10, height: 10, borderRadius: 2, background: "var(--brand)" }} />
            At Risk / Blocked
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 5, color: "var(--muted)" }}>
            <span style={{ width: 14, borderTop: "2px dashed #8c8c89" }} />
            900/day plan norm
          </span>
        </div>
        {hovered ? (
          <div className="mono" style={{ fontSize: 12.5, background: "var(--s2)", padding: "4px 10px", borderRadius: 8 }}>
            <b>{hovered.build_date}</b> · Plan {fmtNum(hovered.planned_qty)}u · Ready+Exp {fmtNum(hovered.expected_buildable_qty)}u (
            {fmtPct(hovered.readiness_units_pct)}) · Risk {fmtINR(hovered.value_at_risk)}
          </div>
        ) : (
          <div style={{ fontSize: 12.5, color: "var(--muted)" }}>Click any day bar to drill into orders &amp; parts</div>
        )}
      </div>

      <div style={{ overflowX: "auto" }}>
        <svg
          viewBox={`0 0 ${totalW} ${chartH + padB}`}
          style={{ width: "100%", minWidth: Math.min(totalW, 640), height: 248, display: "block" }}
        >
          {[0, 300, 600, 900].map((tick) => {
            const y = chartH - (tick / maxPlanned) * (chartH - 16);
            return (
              <g key={tick}>
                <line x1={padL} y1={y} x2={totalW - 10} y2={y} stroke="#eceae6" strokeWidth={1} />
                <text x={padL - 8} y={y + 4} textAnchor="end" fontSize={11} fill="#8c8c89">
                  {tick}
                </text>
              </g>
            );
          })}

          <line
            x1={padL}
            y1={capY}
            x2={totalW - 10}
            y2={capY}
            stroke="#8c8c89"
            strokeWidth={1.5}
            strokeDasharray="4 4"
          />

          {days.map((d, idx) => {
            const x = padL + idx * (barW + gap);
            const scale = (chartH - 16) / maxPlanned;
            const readyUnits = d.actual_built_qty + d.confirmed_stock_qty;
            const hReady = readyUnits * scale;
            const hSup = d.expected_supply_qty * scale;
            const hRisk = d.at_risk_qty * scale;

            const yReady = chartH - hReady;
            const ySup = yReady - hSup;
            const yRisk = ySup - hRisk;
            const isSel = selectedDay === d.build_date;

            return (
              <g
                key={d.build_date}
                style={{ cursor: onSelectDay ? "pointer" : "default" }}
                onMouseEnter={() => setHovered(d)}
                onMouseLeave={() => setHovered(null)}
                onClick={() => onSelectDay?.(d.build_date)}
              >
                {isSel && (
                  <rect
                    x={x - 3}
                    y={6}
                    width={barW + 6}
                    height={chartH - 4}
                    rx={5}
                    fill="rgba(196, 92, 38, 0.12)"
                    stroke="var(--brand)"
                    strokeWidth={1.5}
                  />
                )}
                <rect x={x} y={yRisk} width={barW} height={Math.max(0, hRisk)} rx={2} fill="#C45C26" />
                <rect x={x} y={ySup} width={barW} height={Math.max(0, hSup)} fill="#D49B2A" />
                <rect x={x} y={yReady} width={barW} height={Math.max(0, hReady)} fill="#3D7A3D" />
                <text
                  x={x + barW / 2}
                  y={chartH + 16}
                  textAnchor="middle"
                  fontSize={10.5}
                  fill={isSel ? "#C45C26" : "#5e5e5e"}
                  fontWeight={isSel ? 700 : 500}
                >
                  {d.build_date.slice(8)}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
