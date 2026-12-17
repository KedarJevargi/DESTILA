import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckSquare,
  GitBranch,
  Inbox,
  SearchCheck,
  Sliders,
} from "lucide-react";
import { monthLabel } from "../api/client";
import type { TabKey } from "../types";

interface Props {
  activeTab: TabKey;
  onSelectTab: (tab: TabKey) => void;
  asOfDate: string;
  onChangeAsOfDate: (dt: string) => void;
  month: string;
  onChangeMonth: (m: string) => void;
  horizon: string;
  onChangeHorizon: (h: string) => void;
  reconcileStock: boolean;
  onToggleReconcileStock: () => void;
  includeCancelled: boolean;
  onToggleIncludeCancelled: () => void;
  availableMonths: string[];
  dqCount: number;
}

const TABS: { key: TabKey; label: string; icon: typeof Activity; badge?: string }[] = [
  { key: "command", label: "Month Command", icon: Activity },
  { key: "explore", label: "Drill-Down", icon: GitBranch },
  { key: "chase", label: "Chase List", icon: CheckSquare },
  { key: "what-if", label: "What-If", icon: Sliders },
  { key: "backtest", label: "Back-test", icon: BarChart3 },
  { key: "data-health", label: "Data Health", icon: AlertTriangle },
  { key: "inbox", label: "Value Chain Inbox", icon: Inbox, badge: "+15 Bonus" },
];

const AS_OF_PRESETS = [
  { date: "2026-12-15", label: "15 Dec (Today)", defaultMonth: "2026-12" },
  { date: "2026-12-01", label: "1 Dec (Back-test)", defaultMonth: "2026-12" },
  { date: "2026-11-01", label: "1 Nov (Back-test)", defaultMonth: "2026-11" },
];

export function TopNav({
  activeTab,
  onSelectTab,
  asOfDate,
  onChangeAsOfDate,
  month,
  onChangeMonth,
  horizon,
  onChangeHorizon,
  reconcileStock,
  onToggleReconcileStock,
  includeCancelled,
  onToggleIncludeCancelled,
  availableMonths,
  dqCount,
}: Props) {
  const showScoreContext =
    activeTab === "command" || activeTab === "explore" || activeTab === "chase" || activeTab === "what-if";

  return (
    <header className="topbar">
      <div className="topbar-inner">
        <div className="brand">
          <span className="brand-dot" />
          <span>Destila</span>
          <span className="brand-sub">· Plan Readiness Engine</span>
        </div>

        <nav className="nav-tabs" aria-label="Primary navigation">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                className={`nav-tab ${active ? "active" : ""}`}
                onClick={() => onSelectTab(t.key)}
              >
                <Icon size={15} />
                <span>{t.label}</span>
                {t.badge && <span className="nav-badge">{t.badge}</span>}
                {t.key === "data-health" && dqCount > 0 && (
                  <span className="nav-badge">{dqCount}</span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {showScoreContext && (
        <div className="context-bar">
          <div className="context-inner">
            <div className="ctrl-group">
              <span className="ctrl-label">As-of Date</span>
              {AS_OF_PRESETS.map((p) => (
                <button
                  key={p.date}
                  type="button"
                  className={`pill-btn ${asOfDate === p.date ? "brand-active" : ""}`}
                  onClick={() => {
                    onChangeAsOfDate(p.date);
                    if (p.date === "2026-11-01") onChangeMonth("2026-11");
                    else if (p.date === "2026-12-01") onChangeMonth("2026-12");
                  }}
                >
                  {p.label}
                </button>
              ))}
              <input
                type="date"
                className="ctrl-input mono"
                value={asOfDate}
                min="2026-10-01"
                max="2026-12-31"
                aria-label="Custom as-of date"
                onChange={(e) => e.target.value && onChangeAsOfDate(e.target.value)}
              />
            </div>

            <div className="ctrl-group">
              <span className="ctrl-label">Plan Month</span>
              {(availableMonths.length ? availableMonths : ["2026-10", "2026-11", "2026-12", "2027-01"]).map(
                (m) => (
                  <button
                    key={m}
                    type="button"
                    className={`pill-btn ${month === m ? "active" : ""}`}
                    onClick={() => onChangeMonth(m)}
                  >
                    {monthLabel(m)}
                  </button>
                )
              )}
            </div>

            <div className="ctrl-group">
              <span className="ctrl-label">Horizon</span>
              <select
                className="ctrl-select"
                value={horizon}
                onChange={(e) => onChangeHorizon(e.target.value)}
                aria-label="Readiness horizon"
              >
                <option value="within_month">Within Month (Finish in month)</option>
                <option value="on_planned_date">On Planned Date (Exact day)</option>
              </select>
            </div>

            <div className="ctrl-group">
              <button
                type="button"
                className={`pill-btn ${reconcileStock ? "active" : ""}`}
                title="When enabled, uses QC-passed minus consumption ledger for the 3 RMs missing from inventory_snapshots.csv"
                onClick={onToggleReconcileStock}
              >
                <SearchCheck size={12} style={{ verticalAlign: "text-bottom", marginRight: 4 }} />
                {reconcileStock ? "QC Ledger Reconciled" : "Strict Snapshots Only"}
              </button>
              <button
                type="button"
                className={`pill-btn ${includeCancelled ? "brand-active" : ""}`}
                title="Toggle cancelled SO-113 (300 units) on December plan"
                onClick={onToggleIncludeCancelled}
              >
                {includeCancelled ? "Including Cancelled SOs" : "Cancelled SOs Excluded"}
              </button>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
