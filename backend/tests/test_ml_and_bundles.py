from __future__ import annotations

from copy import deepcopy

from app.db.models import PurchaseOrder, PurchaseOrderLine, Receipt
from app.engine.chase import build_chase_bundles, build_chase_list
from app.engine.drift import detect_vendor_drift
from app.engine.ml_lead_time import clear_ml_cache, fit_ml_arrival_model
from app.engine.monte_carlo import run_monte_carlo_readiness
from app.engine.scorer import score_month


def test_ml_model_zero_future_leakage(dataset):
    clear_ml_cache()
    base_res = score_month(dataset, as_of_date="2026-11-01", month="2026-11", use_ml=True)

    mutated = deepcopy(dataset)
    new_po = PurchaseOrder(
        po_id="PO-LEAK-ML",
        vendor_id="V01",
        buyer_id="P08",
        so_id="SO-128",
        created_at="2026-11-02 10:00",
        approved_at="2026-11-02 12:00",
        currency="INR",
        status="approved",
    )
    new_ln = PurchaseOrderLine(
        po_line_id="PO-LEAK-ML-1",
        po_id="PO-LEAK-ML",
        rm_code="RM-GLS-75B",
        qty=2000.0,
        unit_price=1000.0,
        promised_date="2026-11-05",
        qty_received=2000.0,
    )
    new_rc = Receipt(
        receipt_id="GRN-LEAK-ML",
        po_line_id="PO-LEAK-ML-1",
        gate_date="2026-11-03",
        grn_date="2026-11-04",
        qty=2000.0,
    )
    mutated.purchase_orders[new_po.po_id] = new_po
    mutated.po_lines.append(new_ln)
    mutated.po_lines_by_id[new_ln.po_line_id] = new_ln
    mutated.po_lines_by_po[new_po.po_id] = [new_ln]
    mutated.receipts.append(new_rc)
    mutated.receipts_by_pol[new_ln.po_line_id] = [new_rc]

    clear_ml_cache()
    after_res = score_month(mutated, as_of_date="2026-11-01", month="2026-11", use_ml=True)
    assert after_res.expected_buildable_qty == base_res.expected_buildable_qty
    assert after_res.model_mode == "ml_v3"


def test_monte_carlo_ordering_and_drift_and_bundles(dataset):
    res = score_month(dataset, as_of_date="2026-12-15", month="2026-12", use_ml=True)
    mc = run_monte_carlo_readiness(res, n_simulations=200)
    assert 0.0 <= mc.p10_readiness_units_pct <= mc.p50_readiness_units_pct <= mc.p90_readiness_units_pct <= 100.0
    assert mc.p10_var_inr <= mc.p50_var_inr <= mc.p90_var_inr

    drifts = detect_vendor_drift(dataset, "2026-12-15")
    assert len(drifts) > 0
    assert any(d.status in ("Slowing", "Quality Drift") for d in drifts)

    actions = build_chase_list(dataset, res, compute_exact_unlock_top_n=10)
    bundles = build_chase_bundles(dataset, res, actions, max_bundles=5)
    assert len(bundles) > 0
    assert all(b.bundle_unlock_value_inr > 0 for b in bundles)

    ml = fit_ml_arrival_model(dataset, "2026-12-15")
    prob, drivers = ml.explain_po_line("PO-4804-1", "2026-12-31")
    assert 0.0 <= prob <= 1.0
    assert len(drivers) > 0


def test_new_ml_api_fields_present(client):
    r_m = client.get("/api/score/month", params={"as_of_date": "2026-12-15", "month": "2026-12"})
    assert r_m.status_code == 200
    body = r_m.json()
    assert body["model_mode"] == "ml_v3"
    assert body["monte_carlo"]["p10_readiness_units_pct"] <= body["monte_carlo"]["p90_readiness_units_pct"]
    assert isinstance(body["drift_alerts"], list)
    assert isinstance(body["top_bundles"], list)

    r_po = client.get("/api/score/po/PO-4804", params={"as_of_date": "2026-12-15"})
    assert r_po.status_code == 200
    po = r_po.json()
    assert "ml_arrival_prob_pct" in po["lines"][0]
    assert "ml_drivers" in po["lines"][0]

    r_bt = client.get("/api/backtest", params={"as_of_date": "2026-11-01", "month": "2026-11"})
    assert r_bt.status_code == 200
    bt = r_bt.json()
    assert "v3_ml_pct" in bt
    assert "v3_order_mae_pct" in bt
