import { useCallback, useEffect, useState } from "react";
import { api } from "./api/client";
import { TopNav } from "./components/TopNav";
import { BacktestPage } from "./pages/BacktestPage";
import { ChaseListPage } from "./pages/ChaseListPage";
import { DataHealthPage } from "./pages/DataHealthPage";
import { ExplorerPage } from "./pages/ExplorerPage";
import { MonthCommandPage, type TrajectoryItem } from "./pages/MonthCommandPage";
import { ValueChainInboxPage } from "./pages/ValueChainInboxPage";
import { WhatIfPage } from "./pages/WhatIfPage";
import type {
  ChaseAction,
  HealthResponse,
  MonthScoreResponse,
  TabKey,
  WhatIfPreset,
  WhatIfRequest,
} from "./types";

const VALID_TABS: TabKey[] = ["command", "explore", "chase", "what-if", "backtest", "data-health", "inbox"];

function readInitialUrlParams() {
  const sp = new URLSearchParams(window.location.search);
  const rawTab = sp.get("tab") as TabKey | null;
  const tab: TabKey = rawTab && VALID_TABS.includes(rawTab) ? rawTab : "command";
  const asOf = sp.get("asOf") || "2026-12-15";
  const month = sp.get("month") || "2026-12";
  const horizon = sp.get("horizon") || "within_month";
  const ml = sp.get("ml") !== "0";
  const so = sp.get("so");
  const day = sp.get("day");
  return { tab, asOf, month, horizon, ml, so, day };
}

export function App() {
  const initial = readInitialUrlParams();
  const [activeTab, setActiveTab] = useState<TabKey>(initial.tab);
  const [asOfDate, setAsOfDate] = useState<string>(initial.asOf);
  const [month, setMonth] = useState<string>(initial.month);
  const [horizon, setHorizon] = useState<string>(initial.horizon);
  const [reconcileStock, setReconcileStock] = useState<boolean>(true);
  const [includeCancelled, setIncludeCancelled] = useState<boolean>(false);
  const [useMl, setUseMl] = useState<boolean>(initial.ml);

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [monthScore, setMonthScore] = useState<MonthScoreResponse | null>(null);
  const [trajectory, setTrajectory] = useState<TrajectoryItem[]>([]);
  const [scoreLoading, setScoreLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const [drillDay, setDrillDay] = useState<string | null>(initial.day);
  const [drillOrder, setDrillOrder] = useState<string | null>(initial.so);
  const [whatIfPreset, setWhatIfPreset] = useState<Partial<WhatIfRequest> | null>(null);

  useEffect(() => {
    const sp = new URLSearchParams();
    sp.set("tab", activeTab);
    sp.set("asOf", asOfDate);
    sp.set("month", month);
    if (horizon !== "within_month") sp.set("horizon", horizon);
    if (!useMl) sp.set("ml", "0");
    if (activeTab === "explore" && drillOrder) sp.set("so", drillOrder);
    if (activeTab === "explore" && drillDay) sp.set("day", drillDay);
    window.history.replaceState(null, "", `?${sp.toString()}`);
  }, [activeTab, asOfDate, month, horizon, useMl, drillOrder, drillDay]);

  useEffect(() => {
    api.health().then(setHealth).catch((e: Error) => setError(e.message));
  }, []);

  useEffect(() => {
    let cancelled = false;
    setScoreLoading(true);
    setError(null);
    api
      .monthScore({
        as_of_date: asOfDate,
        month,
        horizon,
        include_cancelled: includeCancelled,
        reconcile_missing_snapshots: reconcileStock,
        use_ml: useMl,
      })
      .then((res) => {
        if (!cancelled) setMonthScore(res);
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message);
      })
      .finally(() => {
        if (!cancelled) setScoreLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [asOfDate, month, horizon, includeCancelled, reconcileStock, useMl]);

  useEffect(() => {
    const months = health?.available_months || [];
    if (months.length === 0) return;
    let cancelled = false;
    Promise.all(
      months.map((m) =>
        api
          .monthScore({
            as_of_date: asOfDate,
            month: m,
            horizon,
            include_cancelled: includeCancelled,
            reconcile_missing_snapshots: reconcileStock,
            use_ml: useMl,
          })
          .then((res) => ({
            month: m,
            readiness_units_pct: res.readiness_units_pct,
            planned_qty: res.planned_qty,
            expected_buildable_qty: res.expected_buildable_qty,
            value_at_risk: res.value_at_risk,
          }))
      )
    )
      .then((rows) => {
        if (!cancelled) setTrajectory(rows);
      })
      .catch(() => {
        // Trajectory strip is supplementary; main error is handled by monthScore
      });
    return () => {
      cancelled = true;
    };
  }, [health, asOfDate, horizon, includeCancelled, reconcileStock, useMl]);

  const handleDrillDay = useCallback((buildDate: string) => {
    setDrillDay(buildDate);
    setDrillOrder(null);
    setActiveTab("explore");
  }, []);

  const handleDrillOrder = useCallback((soId: string) => {
    setDrillOrder(soId);
    setDrillDay(null);
    setActiveTab("explore");
  }, []);

  const handleSimulatePreset = useCallback((p: WhatIfPreset) => {
    setWhatIfPreset({
      mark_po_arrived: p.mark_po_arrived || [],
      approve_po_ids: p.approve_po_ids || [],
      approve_bom_fgs: p.approve_bom_fgs || [],
      extra_stock: p.extra_stock || [],
    });
    setActiveTab("what-if");
  }, []);

  const handleSimulateAction = useCallback(
    (action: ChaseAction) => {
      handleSimulatePreset(action.what_if_preset || {});
    },
    [handleSimulatePreset]
  );

  const clearPreset = useCallback(() => setWhatIfPreset(null), []);

  return (
    <div className="app-shell">
      <TopNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        asOfDate={asOfDate}
        onChangeAsOfDate={setAsOfDate}
        month={month}
        onChangeMonth={setMonth}
        horizon={horizon}
        onChangeHorizon={setHorizon}
        reconcileStock={reconcileStock}
        onToggleReconcileStock={() => setReconcileStock((v) => !v)}
        includeCancelled={includeCancelled}
        onToggleIncludeCancelled={() => setIncludeCancelled((v) => !v)}
        useMl={useMl}
        onToggleUseMl={() => setUseMl((v) => !v)}
        availableMonths={health?.available_months || []}
        dqCount={health?.counts?.data_quality_issues || 0}
      />

      <main className="main-wrap">
        {error && <div className="callout-brand">API Error: {error}</div>}

        {activeTab === "command" && (
          <MonthCommandPage
            score={monthScore}
            loading={scoreLoading}
            trajectory={trajectory}
            onSelectMonth={setMonth}
            onDrillDay={handleDrillDay}
            onDrillOrder={handleDrillOrder}
            onOpenChase={() => setActiveTab("chase")}
            onOpenDataHealth={() => setActiveTab("data-health")}
            onSimulateAction={handleSimulateAction}
            onSimulatePreset={handleSimulatePreset}
          />
        )}

        {activeTab === "explore" && (
          <ExplorerPage
            score={monthScore}
            asOfDate={asOfDate}
            month={month}
            horizon={horizon}
            includeCancelled={includeCancelled}
            reconcileStock={reconcileStock}
            useMl={useMl}
            initialDay={drillDay}
            initialOrder={drillOrder}
          />
        )}

        {activeTab === "chase" && (
          <ChaseListPage
            asOfDate={asOfDate}
            month={month}
            horizon={horizon}
            includeCancelled={includeCancelled}
            reconcileStock={reconcileStock}
            useMl={useMl}
            onSimulateAction={handleSimulateAction}
            onSimulatePreset={handleSimulatePreset}
          />
        )}

        {activeTab === "what-if" && (
          <WhatIfPage
            asOfDate={asOfDate}
            month={month}
            horizon={horizon}
            includeCancelled={includeCancelled}
            reconcileStock={reconcileStock}
            useMl={useMl}
            initialPreset={whatIfPreset}
            onClearPreset={clearPreset}
          />
        )}

        {activeTab === "backtest" && <BacktestPage />}

        {activeTab === "data-health" && <DataHealthPage />}

        {activeTab === "inbox" && (
          <ValueChainInboxPage asOfDate={asOfDate} onJumpToOrder={handleDrillOrder} />
        )}
      </main>
    </div>
  );
}

export default App;
