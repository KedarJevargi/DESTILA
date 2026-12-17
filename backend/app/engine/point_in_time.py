from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass

from app.db.models import PurchaseOrder, PurchaseOrderLine, Receipt
from app.engine.dataset import FactoryDataset


@dataclass
class OpenPOLineState:
    """Point-in-time state of a PO line known strictly before as_of_date."""

    po: PurchaseOrder
    line: PurchaseOrderLine
    is_approved: bool
    approved_date: str | None
    ordered_qty: float
    received_qty: float
    passed_qty: float
    rejected_qty: float
    pending_iqc_qty: float
    open_unreceived_qty: float


@dataclass
class PointInTimeState:
    """Complete operational state known at start of day `as_of_date` (< as_of_date)."""

    as_of_date: str
    snapshot_anchor_date: str | None
    so_stock: dict[tuple[str, str], float]
    stock_provenance: dict[tuple[str, str], str]  # 'snapshot' | 'ledger_reconciled' | 'unlogged_grn'
    free_stock: dict[str, float]
    iqc_pending_by_key: dict[tuple[str, str], float]
    iqc_pending_receipts: dict[tuple[str, str], list[tuple[Receipt, PurchaseOrder, PurchaseOrderLine]]]
    open_po_lines_by_key: dict[tuple[str, str], list[OpenPOLineState]]
    # Actuals known strictly before as_of_date: (so_id, fg_code, month) -> built_qty
    actual_built_in_month_pre_t: dict[tuple[str, str, str], float]
    actual_built_by_day_key: dict[tuple[str, str, str], float]


def build_as_of_state(
    ds: FactoryDataset,
    as_of_date: str,
    reconcile_missing_snapshots: bool = True,
) -> PointInTimeState:
    """Reconstruct exact factory state using ONLY data dated strictly before `as_of_date`
    (plus morning inventory_snapshots on or before `as_of_date`).
    """
    # 1. Determine latest morning snapshot <= as_of_date
    anchor_date: str | None = None
    for d in ds.snapshot_dates:
        if d <= as_of_date:
            anchor_date = d
        else:
            break

    snap_so: dict[tuple[str, str], float] = {}
    free_stock: dict[str, float] = defaultdict(float)
    rms_present_in_snap: set[str] = set()
    if anchor_date:
        for row in ds.snapshots_by_date[anchor_date]:
            if row.so_id:
                snap_so[(row.so_id, row.rm_code)] = row.qty_usable
                rms_present_in_snap.add(row.rm_code)
            else:
                free_stock[row.rm_code] = row.qty_usable

    # 2. Aggregate QC passed and actual RM consumption up to anchor_date and up to as_of_date
    passed_before_anchor: dict[tuple[str, str], float] = defaultdict(float)
    passed_before_t: dict[tuple[str, str], float] = defaultdict(float)
    passed_by_pol_pre_t: dict[str, float] = defaultdict(float)
    rejected_by_pol_pre_t: dict[str, float] = defaultdict(float)
    received_by_pol_pre_t: dict[str, float] = defaultdict(float)
    pending_iqc_by_pol: dict[str, list[Receipt]] = defaultdict(list)

    for r in ds.receipts:
        if r.grn_date >= as_of_date:
            continue
        received_by_pol_pre_t[r.po_line_id] += r.qty
        qc = ds.qc_by_receipt.get(r.receipt_id)
        ln = ds.po_lines_by_id[r.po_line_id]
        po = ds.purchase_orders[ln.po_id]
        key = (po.so_id, ln.rm_code)
        if qc and qc.checked_at[:10] < as_of_date:
            passed_by_pol_pre_t[r.po_line_id] += qc.qty_passed
            rejected_by_pol_pre_t[r.po_line_id] += qc.qty_rejected
            passed_before_t[key] += qc.qty_passed
            if anchor_date and qc.checked_at[:10] < anchor_date:
                passed_before_anchor[key] += qc.qty_passed
        else:
            pending_iqc_by_pol[r.po_line_id].append(r)

    consumed_before_anchor: dict[tuple[str, str], float] = defaultdict(float)
    consumed_before_t: dict[tuple[str, str], float] = defaultdict(float)
    actual_built_in_month_pre_t: dict[tuple[str, str, str], float] = defaultdict(float)
    actual_built_by_day_key: dict[tuple[str, str, str], float] = {}

    for (b_date, so_id, fg_code), built_qty in ds.actuals_agg.items():
        if b_date >= as_of_date:
            continue
        actual_built_by_day_key[(b_date, so_id, fg_code)] = built_qty
        actual_built_in_month_pre_t[(so_id, fg_code, b_date[:7])] += built_qty
        for bom_line in ds.bom_by_fg.get(fg_code, []):
            key = (so_id, bom_line.rm_code)
            qty_used = built_qty * bom_line.qty_per_fg
            consumed_before_t[key] += qty_used
            if anchor_date and b_date < anchor_date:
                consumed_before_anchor[key] += qty_used

    # 3. Reconcile SO-allocated stock at as_of_date
    so_stock: dict[tuple[str, str], float] = {}
    stock_provenance: dict[tuple[str, str], str] = {}
    all_keys = set(snap_so.keys()) | set(passed_before_t.keys())

    for key in all_keys:
        ledger_t = max(0.0, passed_before_t.get(key, 0.0) - consumed_before_t.get(key, 0.0))
        if key in snap_so:
            delta_passed = passed_before_t.get(key, 0.0) - passed_before_anchor.get(key, 0.0)
            delta_consumed = consumed_before_t.get(key, 0.0) - consumed_before_anchor.get(key, 0.0)
            rolled = max(0.0, snap_so[key] + delta_passed - delta_consumed)
            so_stock[key] = rolled
            ledger_anchor = passed_before_anchor.get(key, 0.0) - consumed_before_anchor.get(key, 0.0)
            if snap_so[key] > max(0.0, ledger_anchor) + 1e-6:
                stock_provenance[key] = "unlogged_grn"
            else:
                stock_provenance[key] = "snapshot"
        elif reconcile_missing_snapshots:
            # Missing from snapshot (e.g. RM-MTB-75, RM-ICH-0001, RM-BKP-60) or pre-Oct snapshot period
            if ledger_t > 0:
                so_stock[key] = ledger_t
                stock_provenance[key] = "ledger_reconciled"
        else:
            # Strict snapshot-only mode: keep 0 unless no snapshot exists at all yet (before Oct 5)
            if anchor_date is None and ledger_t > 0:
                so_stock[key] = ledger_t
                stock_provenance[key] = "ledger_reconciled"

    # Also deduct free-stock consumption between anchor_date and as_of_date
    if anchor_date and anchor_date < as_of_date:
        for (b_date, _so_id, fg_code), built_qty in ds.actuals_agg.items():
            if anchor_date <= b_date < as_of_date:
                for bom_line in ds.bom_by_fg.get(fg_code, []):
                    if bom_line.rm_code in free_stock:
                        free_stock[bom_line.rm_code] = max(
                            0.0, free_stock[bom_line.rm_code] - built_qty * bom_line.qty_per_fg
                        )
    elif anchor_date is None:
        # Before first snapshot (2026-10-05), approximate free-stock RMs as well-stocked Kanban items
        for rm in ds.free_stock_rms:
            free_stock[rm] = 35000.0

    # 4. Open PO lines and pending IQC queue known before as_of_date
    iqc_pending_by_key: dict[tuple[str, str], float] = defaultdict(float)
    iqc_pending_receipts: dict[tuple[str, str], list[tuple[Receipt, PurchaseOrder, PurchaseOrderLine]]] = defaultdict(list)
    open_po_lines_by_key: dict[tuple[str, str], list[OpenPOLineState]] = defaultdict(list)

    for ln in ds.po_lines:
        po = ds.purchase_orders[ln.po_id]
        if po.created_at[:10] >= as_of_date:
            continue
        is_approved = bool(po.approved_at and po.approved_at[:10] < as_of_date)
        approved_date = po.approved_at[:10] if is_approved and po.approved_at else None

        rec_qty = received_by_pol_pre_t.get(ln.po_line_id, 0.0)
        pass_qty = passed_by_pol_pre_t.get(ln.po_line_id, 0.0)
        rej_qty = rejected_by_pol_pre_t.get(ln.po_line_id, 0.0)
        pend_recs = pending_iqc_by_pol.get(ln.po_line_id, [])
        pend_iqc_qty = sum(r.qty for r in pend_recs)
        open_unrec = max(0.0, ln.qty - rec_qty)

        key = (po.so_id, ln.rm_code)
        if pend_iqc_qty > 0:
            iqc_pending_by_key[key] += pend_iqc_qty
            for r in pend_recs:
                iqc_pending_receipts[key].append((r, po, ln))

        if open_unrec > 0 or pend_iqc_qty > 0:
            open_po_lines_by_key[key].append(
                OpenPOLineState(
                    po=po,
                    line=ln,
                    is_approved=is_approved,
                    approved_date=approved_date,
                    ordered_qty=ln.qty,
                    received_qty=rec_qty,
                    passed_qty=pass_qty,
                    rejected_qty=rej_qty,
                    pending_iqc_qty=pend_iqc_qty,
                    open_unreceived_qty=open_unrec,
                )
            )

    return PointInTimeState(
        as_of_date=as_of_date,
        snapshot_anchor_date=anchor_date,
        so_stock=so_stock,
        stock_provenance=stock_provenance,
        free_stock=dict(free_stock),
        iqc_pending_by_key=dict(iqc_pending_by_key),
        iqc_pending_receipts=dict(iqc_pending_receipts),
        open_po_lines_by_key=dict(open_po_lines_by_key),
        actual_built_in_month_pre_t=dict(actual_built_in_month_pre_t),
        actual_built_by_day_key=actual_built_by_day_key,
    )
