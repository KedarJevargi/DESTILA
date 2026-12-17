import { useCallback, useEffect, useState } from "react";
import { api } from "./api/client";
import { TopNav } from "./components/TopNav";
import { BacktestPage } from "./pages/BacktestPage";
import { ChaseListPage } from "./pages/ChaseListPage";
import { DataHealthPage } from "./pages/DataHealthPage";
import { ExplorerPage } from "./pages/ExplorerPage";
import { MonthCommandPage } from "./pages/MonthCommandPage";
import { ValueChainInboxPage } from "./pages/ValueChainInboxPage";
import { WhatIfPage } from "./pages/WhatIfPage";
import type { ChaseAction, HealthResponse, MonthScoreResponse, TabKey, WhatIfRequest } from "./types";

export function App() {
  const [activeTab, setActiveTab] = useState<TabKey>("command");
  const [asOfDate, setAsOfDate] = useState<string>("2026-12-15");
  const [month, setMonth] = useState<string>("2026-12");
  const [horizon, setHorizon] = useState<string>("within_month");
  const [reconcileStock, setReconcileStock] = useState<boolean>(true);
  const [includeCancelled, setIncludeCancelled] = useState<boolean>(false);

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [monthScore, setMonthScore] = useState<MonthScoreResponse | null>(null);
  const [scoreLoading, setScoreLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const [drillDay, setDrillDay] = useState<string | null>(null);
  const [drillOrder, setDrillOrder] = useState<string | null>(null);
  const [whatIfPreset, setWhatIfPreset] = useState<Partial<WhatIfRequest> | null>(null);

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
  }, [asOfDate, month, horizon, includeCancelled, reconcileStock]);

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

  const handleSimulateAction = useCallback((action: ChaseAction) => {
    const p = action.what_if_preset || {};
    setWhatIfPreset({
      mark_po_arrived: p.mark_po_arrived || [],
      approve_po_ids: p.approve_po_ids || [],
      approve_bom_fgs: p.approve_bom_fgs || [],
      extra_stock: p.extra_stock || [],
    });
    setActiveTab("what-if");
  }, []);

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
        availableMonths={health?.available_months || []}
        dqCount={health?.counts?.data_quality_issues || 0}
      />

      <main className="main-wrap">
        {error && <div className="callout-brand">API Error: {error}</div>}

        {activeTab === "command" && (
          <MonthCommandPage
            score={monthScore}
            loading={scoreLoading}
            onDrillDay={handleDrillDay}
            onDrillOrder={handleDrillOrder}
            onOpenChase={() => setActiveTab("chase")}
            onOpenDataHealth={() => setActiveTab("data-health")}
            onSimulateAction={handleSimulateAction}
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
            onSimulateAction={handleSimulateAction}
          />
        )}

        {activeTab === "what-if" && (
          <WhatIfPage
            asOfDate={asOfDate}
            month={month}
            horizon={horizon}
            includeCancelled={includeCancelled}
            reconcileStock={reconcileStock}
            initialPreset={whatIfPreset}
            onClearPreset={clearPreset}
          />
        )}

        {activeTab === "backtest" && <BacktestPage />}

        {activeTab === "data-health" && <DataHealthPage />}

        {activeTab === "inbox" && <ValueChainInboxPage />}
      </main>
    </div>
  );
}

export default App;
