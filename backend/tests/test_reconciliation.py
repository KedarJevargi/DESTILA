from __future__ import annotations

from app.engine.point_in_time import build_as_of_state
from app.engine.scorer import score_month


def test_po_lines_deduplicated_and_issues_audited(dataset):
    assert len(dataset.po_lines) == 2159
    categories = {iss.category for iss in dataset.dq_issues}
    assert "missing_snapshot_stock" in categories
    assert "unlogged_stores_receipt" in categories
    assert "cancelled_so_on_plan" in categories
    assert "orphan_plan_fg_missing_price" in categories
    assert "duplicate_po_line_id" in categories


def test_snapshot_and_ledger_reconciliation(dataset):
    st_recon = build_as_of_state(dataset, "2026-12-15", reconcile_missing_snapshots=True)
    st_strict = build_as_of_state(dataset, "2026-12-15", reconcile_missing_snapshots=False)

    # Unlogged GRN item (SO-127 / RM-PCB-BLDC) stays positive at snapshot floor 60.0
    assert st_recon.so_stock[("SO-127", "RM-PCB-BLDC")] == 60.0
    assert st_recon.stock_provenance[("SO-127", "RM-PCB-BLDC")] == "unlogged_grn"

    # Missing snapshot item (SO-156 / RM-BKP-60) recovered via QC ledger when reconciled
    assert st_recon.so_stock[("SO-156", "RM-BKP-60")] == 600.0
    assert st_recon.stock_provenance[("SO-156", "RM-BKP-60")] == "ledger_reconciled"
    assert st_strict.so_stock.get(("SO-156", "RM-BKP-60"), 0.0) == 0.0


def test_cancelled_so_excluded_by_default_and_flagged(dataset):
    res_clean = score_month(dataset, as_of_date="2026-12-15", month="2026-12", include_cancelled=False)
    res_raw = score_month(dataset, as_of_date="2026-12-15", month="2026-12", include_cancelled=True)

    assert res_clean.cancelled_excluded_qty == 300.0
    assert res_raw.planned_qty - res_clean.planned_qty == 300.0
    assert all(l.so_id != "SO-113" for l in res_clean.lines)
    assert any(l.so_id == "SO-113" for l in res_raw.lines)
