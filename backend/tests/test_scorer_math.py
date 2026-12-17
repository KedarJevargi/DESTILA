from __future__ import annotations

import pytest

from app.engine.scorer import score_month


@pytest.mark.parametrize(
    "as_of,month",
    [
        ("2026-11-01", "2026-11"),
        ("2026-12-01", "2026-12"),
        ("2026-12-15", "2026-12"),
        ("2026-12-15", "2027-01"),
    ],
)
def test_score_bounds_and_decomposition_invariants(dataset, as_of, month):
    res = score_month(dataset, as_of_date=as_of, month=month)

    assert 0.0 <= res.readiness_units_pct <= 100.0
    assert 0.0 <= res.readiness_value_pct <= 100.0
    assert res.planned_qty > 0

    for line in res.lines:
        assert 0.0 <= line.expected_buildable_qty <= line.planned_qty + 1e-6
        assert line.confirmed_stock_qty >= -1e-6
        assert line.expected_supply_qty >= -1e-6
        assert line.at_risk_qty >= -1e-6
        total_parts = (
            line.actual_built_qty
            + line.confirmed_stock_qty
            + line.expected_supply_qty
            + line.at_risk_qty
        )
        assert total_parts == pytest.approx(line.planned_qty, abs=1e-5)

    assert sum(l.planned_qty for l in res.lines) == pytest.approx(res.planned_qty, abs=1e-5)
    assert sum(l.expected_buildable_qty for l in res.lines) == pytest.approx(
        res.expected_buildable_qty, abs=1e-5
    )
    assert sum(l.planned_value for l in res.lines) == pytest.approx(res.planned_value, abs=1e-2)
    assert sum(l.value_at_risk for l in res.lines) == pytest.approx(res.value_at_risk, abs=1e-2)


def test_pending_bom_products_score_zero_in_january(dataset):
    res = score_month(dataset, as_of_date="2026-12-15", month="2027-01")
    pending_lines = [l for l in res.lines if l.fg_code in {"CH-90-BC", "HB-4B-BR"}]
    assert len(pending_lines) == 7
    for l in pending_lines:
        assert l.bom_status == "pending"
        assert l.expected_buildable_qty == 0.0
        assert l.primary_bottleneck_stage == "BOM not approved"
