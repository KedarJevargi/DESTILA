from __future__ import annotations

import pytest


def test_health_and_month_score_agreement(client):
    r_health = client.get("/api/health")
    assert r_health.status_code == 200
    assert r_health.json()["counts"]["purchase_order_lines"] == 2159

    r_month = client.get("/api/score/month", params={"as_of_date": "2026-12-15", "month": "2026-12"})
    assert r_month.status_code == 200
    body = r_month.json()

    # Numbers agree everywhere: sum of days == sum of orders == month header
    sum_days_planned = sum(d["planned_qty"] for d in body["days"])
    sum_orders_planned = sum(o["planned_qty"] for o in body["orders"])
    assert sum_days_planned == pytest.approx(body["planned_qty"], abs=0.5)
    assert sum_orders_planned == pytest.approx(body["planned_qty"], abs=0.5)

    sum_days_var = sum(d["value_at_risk"] for d in body["days"])
    sum_orders_var = sum(o["value_at_risk"] for o in body["orders"])
    assert sum_days_var == pytest.approx(body["value_at_risk"], abs=50.0)
    assert sum_orders_var == pytest.approx(body["value_at_risk"], abs=50.0)


def test_drilldown_chase_whatif_backtest_quality_and_inbox_endpoints(client):
    r_lines = client.get(
        "/api/score/lines",
        params={"as_of_date": "2026-12-15", "month": "2026-12", "so_id": "SO-156"},
    )
    assert r_lines.status_code == 200
    assert len(r_lines.json()) > 0
    assert len(r_lines.json()[0]["rm_details"]) > 0

    r_po = client.get("/api/score/po/PO-4804", params={"as_of_date": "2026-12-15"})
    assert r_po.status_code == 200
    assert r_po.json()["po_id"] == "PO-4804"

    r_chase = client.get("/api/chase", params={"as_of_date": "2026-12-15", "month": "2026-12"})
    assert r_chase.status_code == 200
    assert r_chase.json()["total_actions"] > 0

    r_wi = client.post(
        "/api/what-if",
        json={"as_of_date": "2026-12-15", "month": "2026-12", "mark_po_arrived": ["PO-4804"]},
    )
    assert r_wi.status_code == 200
    assert r_wi.json()["delta_units"] > 0

    r_bt = client.get("/api/backtest", params={"as_of_date": "2026-11-01", "month": "2026-11"})
    assert r_bt.status_code == 200
    bt = r_bt.json()
    assert bt["actual_matched_pct"] == 54.0
    assert abs(bt["v2_calibrated_pct"] - bt["actual_matched_pct"]) < 5.0

    r_dq = client.get("/api/data-quality")
    assert r_dq.status_code == 200
    assert len(r_dq.json()) == 11

    r_vci = client.get("/api/inbox")
    assert r_vci.status_code == 200
    assert r_vci.json()["total_rows"] == 518
