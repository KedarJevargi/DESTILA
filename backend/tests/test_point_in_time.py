from __future__ import annotations

from copy import deepcopy

from app.db.models import PurchaseOrder, PurchaseOrderLine, Receipt
from app.engine.point_in_time import build_as_of_state
from app.engine.scorer import score_month


def test_nov1_cutoff_has_zero_future_leakage(dataset):
    st = build_as_of_state(dataset, "2026-11-01")
    assert st.snapshot_anchor_date == "2026-10-26"
    assert all(m < "2026-11" for (_so, _fg, m) in st.actual_built_in_month_pre_t)
    assert all(b_dt < "2026-11-01" for (b_dt, _so, _fg) in st.actual_built_by_day_key)

    for key, lines in st.open_po_lines_by_key.items():
        for ln in lines:
            assert ln.po.created_at[:10] < "2026-11-01"
            if ln.is_approved:
                assert ln.approved_date is not None and ln.approved_date < "2026-11-01"

    for rec_list in st.iqc_pending_receipts.values():
        for rc, _po, _ln in rec_list:
            assert rc.grn_date < "2026-11-01"


def test_future_event_mutation_does_not_affect_past_score(dataset):
    baseline = score_month(dataset, as_of_date="2026-11-01", month="2026-11")

    # Inject a brand-new PO + receipt dated AFTER 2026-11-01
    mutated = deepcopy(dataset)
    new_po = PurchaseOrder(
        po_id="PO-FUTURE-9999",
        vendor_id="V01",
        buyer_id="P08",
        so_id="SO-128",
        created_at="2026-11-05 10:00",
        approved_at="2026-11-05 12:00",
        currency="INR",
        status="approved",
    )
    new_line = PurchaseOrderLine(
        po_line_id="PO-FUTURE-9999-1",
        po_id="PO-FUTURE-9999",
        rm_code="RM-GLS-75B",
        qty=5000.0,
        unit_price=1000.0,
        promised_date="2026-11-10",
        qty_received=5000.0,
    )
    new_rc = Receipt(
        receipt_id="GRN-FUTURE-9999",
        po_line_id="PO-FUTURE-9999-1",
        gate_date="2026-11-08",
        grn_date="2026-11-09",
        qty=5000.0,
    )
    mutated.purchase_orders[new_po.po_id] = new_po
    mutated.po_lines.append(new_line)
    mutated.po_lines_by_id[new_line.po_line_id] = new_line
    mutated.po_lines_by_po[new_po.po_id] = [new_line]
    mutated.receipts.append(new_rc)
    mutated.receipts_by_pol[new_line.po_line_id] = [new_rc]

    after = score_month(mutated, as_of_date="2026-11-01", month="2026-11")
    assert after.expected_buildable_qty == baseline.expected_buildable_qty
    assert after.readiness_units_pct == baseline.readiness_units_pct
