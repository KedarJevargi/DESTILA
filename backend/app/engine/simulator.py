from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass

from app.engine.dataset import FactoryDataset
from app.engine.scorer import ScoringResult, WhatIfOverrides, score_month


@dataclass
class SimulationDiff:
    baseline: ScoringResult
    scenario: ScoringResult
    delta_units: float
    delta_readiness_units_pct: float
    delta_value_inr: float
    delta_readiness_value_pct: float
    delta_var_inr: float
    deferral_warnings: list[str]
    newly_exposed_bottlenecks: list[dict]
    daily_deltas: list[dict]
    order_deltas: list[dict]


def run_what_if(
    ds: FactoryDataset,
    *,
    as_of_date: str,
    month: str,
    horizon: str = "within_month",
    include_cancelled: bool = False,
    reconcile_missing_snapshots: bool = True,
    use_ml: bool = True,
    overrides: WhatIfOverrides,
) -> SimulationDiff:
    """Evaluate a non-destructive What-If scenario against the baseline score."""
    baseline = score_month(
        ds,
        as_of_date=as_of_date,
        month=month,
        horizon=horizon,
        include_cancelled=include_cancelled,
        reconcile_missing_snapshots=reconcile_missing_snapshots,
        use_ml=use_ml,
    )
    scenario = score_month(
        ds,
        as_of_date=as_of_date,
        month=month,
        horizon=horizon,
        include_cancelled=include_cancelled,
        reconcile_missing_snapshots=reconcile_missing_snapshots,
        use_ml=use_ml,
        overrides=overrides,
        precomputed_state=baseline.pit_state,
        precomputed_lt=baseline.lead_time_model,
    )

    deferral_warnings: list[str] = []
    if overrides.defer_plan_lines:
        base_by_id = {l.plan_line_id: l for l in baseline.lines}
        deferred_to_other_month_units = 0.0
        pushed_past_due_count = 0
        for pid, new_dt in overrides.defer_plan_lines.items():
            orig = base_by_id.get(pid)
            if orig:
                if new_dt[:7] != month:
                    deferred_to_other_month_units += orig.planned_qty
                if new_dt > orig.so_due_date:
                    pushed_past_due_count += 1
        if deferred_to_other_month_units > 0:
            deferral_warnings.append(
                f"Deferral Gaming Alert: {deferred_to_other_month_units:.0f} planned units were moved out of {month}, "
                f"raising {month} readiness % by shrinking denominator rather than resolving supply."
            )
        if pushed_past_due_count > 0:
            deferral_warnings.append(
                f"Customer Due-Date Slip: {pushed_past_due_count} deferred line(s) now build after the customer's sales order due_date."
            )

    # Identify newly exposed secondary bottlenecks (where primary bottleneck RM changed after simulation)
    base_by_id = {l.plan_line_id: l for l in baseline.lines}
    scen_by_id = {l.plan_line_id: l for l in scenario.lines}
    secondary: list[dict] = []
    seen_sec: set[tuple[str, str, str]] = set()
    for pid, sc in scen_by_id.items():
        ba = base_by_id.get(pid)
        if not ba:
            continue
        if (
            ba.primary_bottleneck_rm
            and sc.primary_bottleneck_rm
            and sc.primary_bottleneck_rm != ba.primary_bottleneck_rm
            and sc.at_risk_qty > 0.5
        ):
            k = (sc.so_id, sc.fg_code, sc.primary_bottleneck_rm)
            if k not in seen_sec:
                seen_sec.add(k)
                secondary.append(
                    {
                        "so_id": sc.so_id,
                        "fg_code": sc.fg_code,
                        "previous_bottleneck": ba.primary_bottleneck_rm,
                        "new_bottleneck": sc.primary_bottleneck_rm,
                        "new_stage": sc.primary_bottleneck_stage,
                        "remaining_at_risk_units": round(sc.at_risk_qty, 1),
                    }
                )

    # Daily delta breakdown
    base_day: dict[str, list[float]] = defaultdict(lambda: [0.0, 0.0])
    scen_day: dict[str, list[float]] = defaultdict(lambda: [0.0, 0.0])
    for l in baseline.lines:
        base_day[l.build_date][0] += l.planned_qty
        base_day[l.build_date][1] += l.expected_buildable_qty
    for l in scenario.lines:
        scen_day[l.build_date][0] += l.planned_qty
        scen_day[l.build_date][1] += l.expected_buildable_qty

    all_days = sorted(set(base_day.keys()) | set(scen_day.keys()))
    daily_deltas = [
        {
            "build_date": d,
            "baseline_planned": round(base_day[d][0], 1),
            "baseline_expected": round(base_day[d][1], 1),
            "scenario_planned": round(scen_day[d][0], 1),
            "scenario_expected": round(scen_day[d][1], 1),
            "delta_expected": round(scen_day[d][1] - base_day[d][1], 1),
        }
        for d in all_days
    ]

    # Order delta breakdown
    base_ord: dict[str, dict] = defaultdict(lambda: {"customer": "", "planned": 0.0, "exp": 0.0, "val_exp": 0.0, "val_plan": 0.0})
    scen_ord: dict[str, dict] = defaultdict(lambda: {"customer": "", "planned": 0.0, "exp": 0.0, "val_exp": 0.0, "val_plan": 0.0})
    for l in baseline.lines:
        o = base_ord[l.so_id]
        o["customer"] = l.customer_name
        o["planned"] += l.planned_qty
        o["exp"] += l.expected_buildable_qty
        o["val_exp"] += l.expected_value
        o["val_plan"] += l.planned_value
    for l in scenario.lines:
        o = scen_ord[l.so_id]
        o["customer"] = l.customer_name
        o["planned"] += l.planned_qty
        o["exp"] += l.expected_buildable_qty
        o["val_exp"] += l.expected_value
        o["val_plan"] += l.planned_value

    order_deltas = []
    for so_id in sorted(set(base_ord.keys()) | set(scen_ord.keys())):
        b = base_ord[so_id]
        s = scen_ord[so_id]
        du = s["exp"] - b["exp"]
        dv = s["val_exp"] - b["val_exp"]
        if abs(du) > 0.05 or abs(s["planned"] - b["planned"]) > 0.05:
            order_deltas.append(
                {
                    "so_id": so_id,
                    "customer_name": s["customer"] or b["customer"],
                    "baseline_expected": round(b["exp"], 1),
                    "scenario_expected": round(s["exp"], 1),
                    "delta_units": round(du, 1),
                    "delta_value_inr": round(dv, 0),
                }
            )
    order_deltas.sort(key=lambda x: -abs(x["delta_value_inr"]))

    return SimulationDiff(
        baseline=baseline,
        scenario=scenario,
        delta_units=round(scenario.expected_buildable_qty - baseline.expected_buildable_qty, 1),
        delta_readiness_units_pct=round(scenario.readiness_units_pct - baseline.readiness_units_pct, 2),
        delta_value_inr=round(scenario.expected_value - baseline.expected_value, 0),
        delta_readiness_value_pct=round(scenario.readiness_value_pct - baseline.readiness_value_pct, 2),
        delta_var_inr=round(scenario.value_at_risk - baseline.value_at_risk, 0),
        deferral_warnings=deferral_warnings,
        newly_exposed_bottlenecks=secondary[:15],
        daily_deltas=daily_deltas,
        order_deltas=order_deltas,
    )
