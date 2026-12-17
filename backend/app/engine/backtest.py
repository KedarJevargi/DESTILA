from __future__ import annotations

import calendar
from collections import defaultdict
from dataclasses import dataclass

from app.engine.dataset import FactoryDataset
from app.engine.ml_lead_time import fit_ml_arrival_model
from app.engine.scorer import score_month


@dataclass
class BacktestOrderComparison:
    so_id: str
    customer_name: str
    fg_code: str
    fg_name: str
    planned_qty: float
    stock_only_qty: float
    v1_naive_pred_qty: float
    v2_calibrated_pred_qty: float
    v3_ml_pred_qty: float
    actual_built_qty: float
    actual_spillover_qty: float
    error_v2_units: float
    error_v3_units: float
    attribution: str


@dataclass
class BacktestReport:
    as_of_date: str
    month: str
    actual_cutoff_date: str
    planned_qty: float
    window_planned_qty: float
    window_v2_pred_qty: float
    window_v2_pct: float
    window_actual_matched_pct: float
    stock_only_qty: float
    stock_only_pct: float
    v1_naive_pred_qty: float
    v1_naive_pct: float
    v2_calibrated_pred_qty: float
    v2_calibrated_pct: float
    v3_ml_pred_qty: float
    v3_ml_pct: float
    v2_exact_day_pred_pct: float
    actual_matched_qty: float
    actual_matched_pct: float
    actual_raw_month_total_qty: float
    actual_raw_pct: float
    actual_spillover_qty: float
    actual_exact_day_qty: float
    actual_exact_day_pct: float
    ex_post_supply_ceiling_qty: float
    ex_post_supply_ceiling_pct: float
    v1_order_mae_units: float
    v2_order_mae_units: float
    v3_order_mae_units: float
    v1_order_mae_pct: float
    v2_order_mae_pct: float
    v3_order_mae_pct: float
    ml_metrics: dict
    spillover_items: list[dict]
    comparisons: list[BacktestOrderComparison]


def run_backtest(
    ds: FactoryDataset,
    *,
    as_of_date: str = "2026-11-01",
    month: str = "2026-11",
    actual_cutoff_date: str | None = None,
) -> BacktestReport:
    """Evaluate zero-leakage point-in-time prediction against observed actuals."""
    y, m = int(month[:4]), int(month[5:7])
    month_end = f"{y:04d}-{m:02d}-{calendar.monthrange(y, m)[1]:02d}"
    eff_actual_cutoff = actual_cutoff_date or month_end

    # Run strict zero-leakage scorers: v1 naive, v2 empirical, v3 ML survival
    res_v1 = score_month(ds, as_of_date=as_of_date, month=month, horizon="within_month", naive_mode=True, use_ml=False)
    res_v2 = score_month(
        ds,
        as_of_date=as_of_date,
        month=month,
        horizon="within_month",
        naive_mode=False,
        use_ml=False,
        precomputed_state=res_v1.pit_state,
        precomputed_lt=res_v1.lead_time_model,
    )
    ml_model = fit_ml_arrival_model(ds, as_of_date, res_v2.lead_time_model)
    res_v3 = score_month(
        ds,
        as_of_date=as_of_date,
        month=month,
        horizon="within_month",
        naive_mode=False,
        use_ml=True,
        precomputed_state=res_v2.pit_state,
        precomputed_lt=res_v2.lead_time_model,
        precomputed_ml=ml_model,
    )
    res_exact = score_month(
        ds,
        as_of_date=as_of_date,
        month=month,
        horizon="on_planned_date",
        naive_mode=False,
        use_ml=True,
        precomputed_state=res_v2.pit_state,
        precomputed_lt=res_v2.lead_time_model,
        precomputed_ml=ml_model,
    )

    # Compute ex-post supply ceiling (max buildable from stock at as_of_date + all QC passed <= actual_cutoff)
    passed_in_window: dict[tuple[str, str], float] = defaultdict(float)
    for rc in ds.receipts:
        qc = ds.qc_by_receipt.get(rc.receipt_id)
        if qc and as_of_date <= qc.checked_at[:10] <= eff_actual_cutoff:
            ln = ds.po_lines_by_id[rc.po_line_id]
            po = ds.purchase_orders[ln.po_id]
            passed_in_window[(po.so_id, ln.rm_code)] += qc.qty_passed

    # Aggregate planned and predicted by (so_id, fg_code)
    sf_plan: dict[tuple[str, str], float] = defaultdict(float)
    sf_window_plan: dict[tuple[str, str], float] = defaultdict(float)
    sf_window_v2: dict[tuple[str, str], float] = defaultdict(float)
    sf_stock: dict[tuple[str, str], float] = defaultdict(float)
    sf_v1: dict[tuple[str, str], float] = defaultdict(float)
    sf_v2: dict[tuple[str, str], float] = defaultdict(float)
    sf_v3: dict[tuple[str, str], float] = defaultdict(float)
    sf_meta: dict[tuple[str, str], tuple[str, str]] = {}

    for l1, l2, l3 in zip(res_v1.lines, res_v2.lines, res_v3.lines):
        k = (l3.so_id, l3.fg_code)
        sf_plan[k] += l3.planned_qty
        if l3.build_date <= eff_actual_cutoff:
            sf_window_plan[k] += l3.planned_qty
            sf_window_v2[k] += l3.expected_buildable_qty
        sf_stock[k] += l3.confirmed_stock_qty + l3.actual_built_qty
        sf_v1[k] += l1.expected_buildable_qty
        sf_v2[k] += l2.expected_buildable_qty
        sf_v3[k] += l3.expected_buildable_qty
        sf_meta[k] = (l3.customer_name, l3.fg_name)

    # Ex-post ceiling per (so_id, fg_code) from stock_at_as_of + passed_in_window
    ceiling_pool = dict(res_v2.pit_state.so_stock)
    for k, q in passed_in_window.items():
        ceiling_pool[k] = ceiling_pool.get(k, 0.0) + q

    ex_post_ceiling = 0.0
    for (so_id, fg_code), p_q in sf_plan.items():
        max_cap = p_q
        for b in ds.bom_by_fg.get(fg_code, []):
            if b.rm_code in ds.free_stock_rms:
                continue
            avail = ceiling_pool.get((so_id, b.rm_code), 0.0)
            max_cap = min(max_cap, avail / b.qty_per_fg)
        ex_post_ceiling += max(0.0, max_cap)

    # Actual builds in month up to eff_actual_cutoff
    act_by_sf: dict[tuple[str, str], float] = defaultdict(float)
    act_by_day_sf: dict[tuple[str, str, str], float] = defaultdict(float)
    for (b_dt, so_id, fg), qty in ds.actuals_agg.items():
        if b_dt.startswith(month) and b_dt <= eff_actual_cutoff:
            act_by_sf[(so_id, fg)] += qty
            act_by_day_sf[(b_dt, so_id, fg)] += qty

    raw_actual_total = sum(act_by_sf.values())
    matched_actual_total = sum(min(sf_plan[k], act_by_sf.get(k, 0.0)) for k in sf_plan)
    exact_day_actual = 0.0
    for l in res_v2.lines:
        exact_day_actual += min(l.planned_qty, act_by_day_sf.get((l.build_date, l.so_id, l.fg_code), 0.0))

    spillover_items = []
    for k, qty in sorted(act_by_sf.items(), key=lambda kv: -kv[1]):
        if k not in sf_plan:
            so_obj = ds.sales_orders.get(k[0])
            cust_name = ds.customers[so_obj.customer_id].name if so_obj and so_obj.customer_id in ds.customers else ""
            spillover_items.append(
                {
                    "so_id": k[0],
                    "customer_name": cust_name,
                    "fg_code": k[1],
                    "built_qty": round(qty, 1),
                    "reason": "Prior-month plan spillover built during this month",
                }
            )
    spillover_qty = sum(x["built_qty"] for x in spillover_items)

    # Order/FG comparison table with error attribution
    comparisons: list[BacktestOrderComparison] = []
    mae_v1_list: list[float] = []
    mae_v2_list: list[float] = []
    mae_v3_list: list[float] = []
    pmae_v1_list: list[float] = []
    pmae_v2_list: list[float] = []
    pmae_v3_list: list[float] = []

    for k, p_q in sorted(sf_plan.items()):
        c_name, fg_name = sf_meta[k]
        act_q = min(p_q, act_by_sf.get(k, 0.0))
        v1_q = sf_v1[k]
        v2_q = sf_v2[k]
        v3_q = sf_v3[k]
        err2 = act_q - v2_q
        err3 = act_q - v3_q
        mae_v1_list.append(abs(act_q - v1_q))
        mae_v2_list.append(abs(err2))
        mae_v3_list.append(abs(err3))
        if p_q > 0:
            pmae_v1_list.append(abs(act_q - v1_q) / p_q * 100.0)
            pmae_v2_list.append(abs(err2) / p_q * 100.0)
            pmae_v3_list.append(abs(err3) / p_q * 100.0)

        if abs(err3) <= 0.1 * p_q:
            reason = "Within 10% of forecast"
        elif err3 < 0:
            reason = "Actuals missed forecast: supplier/IQC delay or floor prioritized prior backlog"
        else:
            reason = "Outperformed forecast: open/unapproved POs cleared faster than median"

        comparisons.append(
            BacktestOrderComparison(
                so_id=k[0],
                customer_name=c_name,
                fg_code=k[1],
                fg_name=fg_name,
                planned_qty=round(p_q, 1),
                stock_only_qty=round(sf_stock[k], 1),
                v1_naive_pred_qty=round(v1_q, 1),
                v2_calibrated_pred_qty=round(v2_q, 1),
                v3_ml_pred_qty=round(v3_q, 1),
                actual_built_qty=round(act_q, 1),
                actual_spillover_qty=round(max(0.0, act_by_sf.get(k, 0.0) - p_q), 1),
                error_v2_units=round(err2, 1),
                error_v3_units=round(err3, 1),
                attribution=reason,
            )
        )

    comparisons.sort(key=lambda c: -abs(c.error_v3_units))
    tot_p = res_v2.planned_qty or 1.0
    win_p = sum(sf_window_plan.values())
    win_v2 = sum(sf_window_v2.values())
    win_act_matched = sum(min(sf_window_plan[k], act_by_sf.get(k, 0.0)) for k in sf_window_plan)
    n_sf = max(1, len(sf_plan))

    return BacktestReport(
        as_of_date=as_of_date,
        month=month,
        actual_cutoff_date=eff_actual_cutoff,
        planned_qty=round(res_v2.planned_qty, 1),
        window_planned_qty=round(win_p, 1),
        window_v2_pred_qty=round(win_v2, 1),
        window_v2_pct=round(win_v2 / win_p * 100.0, 1) if win_p > 0 else 0.0,
        window_actual_matched_pct=round(win_act_matched / win_p * 100.0, 1) if win_p > 0 else 0.0,
        stock_only_qty=round(res_v2.confirmed_stock_qty + res_v2.actual_built_qty, 1),
        stock_only_pct=round((res_v2.confirmed_stock_qty + res_v2.actual_built_qty) / tot_p * 100.0, 1),
        v1_naive_pred_qty=round(res_v1.expected_buildable_qty, 1),
        v1_naive_pct=round(res_v1.readiness_units_pct, 1),
        v2_calibrated_pred_qty=round(res_v2.expected_buildable_qty, 1),
        v2_calibrated_pct=round(res_v2.readiness_units_pct, 1),
        v3_ml_pred_qty=round(res_v3.expected_buildable_qty, 1),
        v3_ml_pct=round(res_v3.readiness_units_pct, 1),
        v2_exact_day_pred_pct=round(res_exact.readiness_units_pct, 1),
        actual_matched_qty=round(matched_actual_total, 1),
        actual_matched_pct=round(matched_actual_total / tot_p * 100.0, 1),
        actual_raw_month_total_qty=round(raw_actual_total, 1),
        actual_raw_pct=round(raw_actual_total / tot_p * 100.0, 1),
        actual_spillover_qty=round(spillover_qty, 1),
        actual_exact_day_qty=round(exact_day_actual, 1),
        actual_exact_day_pct=round(exact_day_actual / tot_p * 100.0, 1),
        ex_post_supply_ceiling_qty=round(ex_post_ceiling, 1),
        ex_post_supply_ceiling_pct=round(ex_post_ceiling / tot_p * 100.0, 1),
        v1_order_mae_units=round(sum(mae_v1_list) / n_sf, 1),
        v2_order_mae_units=round(sum(mae_v2_list) / n_sf, 1),
        v3_order_mae_units=round(sum(mae_v3_list) / n_sf, 1),
        v1_order_mae_pct=round(sum(pmae_v1_list) / n_sf, 1),
        v2_order_mae_pct=round(sum(pmae_v2_list) / n_sf, 1),
        v3_order_mae_pct=round(sum(pmae_v3_list) / n_sf, 1),
        ml_metrics={
            "training_samples": ml_model.metrics.training_samples,
            "positive_rate": ml_model.metrics.positive_rate,
            "train_brier": ml_model.metrics.train_brier,
            "feature_importances": ml_model.metrics.feature_importances,
        },
        spillover_items=spillover_items,
        comparisons=comparisons,
    )
