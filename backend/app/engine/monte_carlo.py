from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass

import numpy as np

from app.engine.scorer import ScoringResult


@dataclass
class MonteCarloSummary:
    n_simulations: int
    p10_readiness_units_pct: float
    p50_readiness_units_pct: float
    p90_readiness_units_pct: float
    p10_var_inr: float  # optimistic (low VaR)
    p50_var_inr: float
    p90_var_inr: float  # downside (high VaR)
    order_full_ship_probs: dict[str, float]  # so_id -> P(>=95% buildable)


def run_monte_carlo_readiness(
    res: ScoringResult,
    *,
    n_simulations: int = 400,
    lane_corr: float = 0.22,
) -> MonteCarloSummary:
    """Fast vectorized correlated Monte Carlo simulation over open PO/RM bottlenecks.
    Produces calibrated P10/P50/P90 readiness bands and order full-ship probabilities.
    """
    if not res.lines or res.planned_qty <= 0:
        return MonteCarloSummary(
            n_simulations=n_simulations,
            p10_readiness_units_pct=100.0,
            p50_readiness_units_pct=100.0,
            p90_readiness_units_pct=100.0,
            p10_var_inr=0.0,
            p50_var_inr=0.0,
            p90_var_inr=0.0,
            order_full_ship_probs={},
        )

    rng = np.random.default_rng(42)

    # Collect unique supply risks keyed by (po_id or (so_id, rm_code)) so shared POs move together
    risk_keys: dict[tuple[str, str, str], tuple[float, str]] = {}
    for l in res.lines:
        for d in l.rm_details:
            if d.stock_used < d.qty_needed - 1e-6:
                rk = (
                    d.primary_po_id or f"NOPO:{l.so_id}",
                    d.rm_code,
                    d.primary_vendor_lane or "Domestic",
                )
                # Marginal supply probability on unstocked portion
                unstocked_need = max(1e-6, d.qty_needed - d.stock_used)
                p_supply = min(
                    0.99,
                    max(0.0, (d.iqc_expected + d.po_expected + d.unraised_expected) / unstocked_need),
                )
                if rk not in risk_keys:
                    risk_keys[rk] = (p_supply, rk[2])

    # Shared Gaussian copula macro shocks per lane (Domestic / Import) -> correlated Bernoulli draws
    macro_dom = rng.normal(0.0, 1.0, size=n_simulations)
    macro_imp = rng.normal(0.0, 1.0, size=n_simulations)
    sqrt_rho = float(np.sqrt(lane_corr))
    sqrt_1_rho = float(np.sqrt(1.0 - lane_corr))
    std_norm_ref = rng.standard_normal(5000)

    # Pre-sample binary arrival vector (n_simulations,) per risk key
    sim_arrivals: dict[tuple[str, str, str], np.ndarray] = {}
    for rk, (p_val, lane) in risk_keys.items():
        if p_val <= 0.001:
            sim_arrivals[rk] = np.zeros(n_simulations, dtype=float)
            continue
        if p_val >= 0.999:
            sim_arrivals[rk] = np.ones(n_simulations, dtype=float)
            continue
        eps = rng.normal(0.0, 1.0, size=n_simulations)
        macro = macro_imp if lane == "Import" else macro_dom
        latent = sqrt_rho * macro + sqrt_1_rho * eps
        thresh = float(np.quantile(std_norm_ref, 1.0 - p_val))
        sim_arrivals[rk] = (latent >= thresh).astype(float)

    total_units_sim = np.zeros(n_simulations, dtype=float)
    total_val_sim = np.zeros(n_simulations, dtype=float)
    order_units_sim: dict[str, np.ndarray] = defaultdict(lambda: np.zeros(n_simulations, dtype=float))
    order_planned: dict[str, float] = defaultdict(float)

    for l in res.lines:
        order_planned[l.so_id] += l.planned_qty
        fixed_units = l.actual_built_qty + l.confirmed_stock_qty
        unstocked = max(0.0, l.planned_qty - fixed_units)

        if unstocked <= 1e-6:
            line_sim = np.full(n_simulations, l.planned_qty, dtype=float)
        elif l.bom_status == "pending":
            line_sim = np.full(n_simulations, fixed_units, dtype=float)
        else:
            # Weakest-link across all incomplete RMs in this simulation draw
            kit_mult = np.ones(n_simulations, dtype=float)
            has_blocker = False
            for d in l.rm_details:
                if d.stock_used < d.qty_needed - 1e-6:
                    has_blocker = True
                    rk = (
                        d.primary_po_id or f"NOPO:{l.so_id}",
                        d.rm_code,
                        d.primary_vendor_lane or "Domestic",
                    )
                    arr = sim_arrivals.get(rk)
                    if arr is not None:
                        kit_mult = np.minimum(kit_mult, arr)
            if not has_blocker:
                kit_mult = np.ones(n_simulations, dtype=float)
            line_sim = fixed_units + unstocked * kit_mult

        total_units_sim += line_sim
        unit_val = l.unit_price if l.unit_price is not None else 0.0
        total_val_sim += line_sim * unit_val
        order_units_sim[l.so_id] += line_sim

    pct_sim = (total_units_sim / res.planned_qty) * 100.0
    var_sim = np.maximum(0.0, res.planned_value - total_val_sim)

    order_full_probs: dict[str, float] = {}
    for so_id, pq in order_planned.items():
        if pq > 0:
            order_full_probs[so_id] = round(float(np.mean(order_units_sim[so_id] >= 0.95 * pq) * 100.0), 1)
        else:
            order_full_probs[so_id] = 100.0

    return MonteCarloSummary(
        n_simulations=n_simulations,
        p10_readiness_units_pct=round(float(np.percentile(pct_sim, 10)), 1),
        p50_readiness_units_pct=round(float(np.percentile(pct_sim, 50)), 1),
        p90_readiness_units_pct=round(float(np.percentile(pct_sim, 90)), 1),
        p10_var_inr=round(float(np.percentile(var_sim, 10)), 0),
        p50_var_inr=round(float(np.percentile(var_sim, 50)), 0),
        p90_var_inr=round(float(np.percentile(var_sim, 90)), 0),
        order_full_ship_probs=order_full_probs,
    )
