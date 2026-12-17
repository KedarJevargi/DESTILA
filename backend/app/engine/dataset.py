from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, datetime

from sqlalchemy.orm import Session

from app.db.models import (
    BomLine,
    Customer,
    DataQualityIssue,
    InventorySnapshot,
    Person,
    Product,
    ProductionActual,
    ProductionPlanLine,
    PurchaseOrder,
    PurchaseOrderLine,
    QualityCheck,
    Receipt,
    SalesOrder,
    SalesOrderLine,
    ValueChainInboxItem,
    Vendor,
)


def parse_date(s: str) -> date:
    return datetime.strptime(s[:10], "%Y-%m-%d").date()


@dataclass
class FactoryDataset:
    """In-memory snapshot of operational tables loaded from DB for fast scoring."""

    customers: dict[str, Customer]
    vendors: dict[str, Vendor]
    people: dict[str, Person]
    products: dict[str, Product]
    bom_by_fg: dict[str, list[BomLine]]
    sales_orders: dict[str, SalesOrder]
    so_lines_by_key: dict[tuple[str, str], SalesOrderLine]
    so_value_by_id: dict[str, float]
    fg_median_price: dict[str, float]
    plan_lines: list[ProductionPlanLine]
    actuals_agg: dict[tuple[str, str, str], float]  # (build_date, so_id, fg_code) -> built_qty
    purchase_orders: dict[str, PurchaseOrder]
    po_lines: list[PurchaseOrderLine]
    po_lines_by_id: dict[str, PurchaseOrderLine]
    po_lines_by_po: dict[str, list[PurchaseOrderLine]]
    receipts: list[Receipt]
    receipts_by_pol: dict[str, list[Receipt]]
    qc_by_receipt: dict[str, QualityCheck]
    snapshots_by_date: dict[str, list[InventorySnapshot]]
    snapshot_dates: list[str]
    free_stock_rms: set[str]
    vci_items: list[ValueChainInboxItem]
    dq_issues: list[DataQualityIssue]
    buyer_by_person_id: dict[str, Person] = field(default_factory=dict)


def load_dataset(db: Session) -> FactoryDataset:
    customers = {c.customer_id: c for c in db.query(Customer).all()}
    vendors = {v.vendor_id: v for v in db.query(Vendor).all()}
    people = {p.person_id: p for p in db.query(Person).all()}
    products = {p.product_code: p for p in db.query(Product).all()}

    bom_by_fg: dict[str, list[BomLine]] = defaultdict(list)
    for b in db.query(BomLine).all():
        bom_by_fg[b.fg_code].append(b)

    sales_orders = {s.so_id: s for s in db.query(SalesOrder).all()}
    so_lines = db.query(SalesOrderLine).all()
    so_lines_by_key = {(l.so_id, l.fg_code): l for l in so_lines}
    so_value_by_id: dict[str, float] = defaultdict(float)
    prices_by_fg: dict[str, list[float]] = defaultdict(list)
    for l in so_lines:
        so_value_by_id[l.so_id] += l.qty * l.unit_price
        prices_by_fg[l.fg_code].append(l.unit_price)
    fg_median_price = {
        fg: sorted(ps)[len(ps) // 2] for fg, ps in prices_by_fg.items() if ps
    }

    plan_lines = db.query(ProductionPlanLine).order_by(
        ProductionPlanLine.build_date, ProductionPlanLine.so_id, ProductionPlanLine.fg_code
    ).all()

    actuals_agg: dict[tuple[str, str, str], float] = defaultdict(float)
    for a in db.query(ProductionActual).all():
        actuals_agg[(a.build_date, a.so_id, a.fg_code)] += a.built_qty

    purchase_orders = {p.po_id: p for p in db.query(PurchaseOrder).all()}
    po_lines = db.query(PurchaseOrderLine).all()
    po_lines_by_id = {l.po_line_id: l for l in po_lines}
    po_lines_by_po: dict[str, list[PurchaseOrderLine]] = defaultdict(list)
    for l in po_lines:
        po_lines_by_po[l.po_id].append(l)

    receipts = db.query(Receipt).all()
    receipts_by_pol: dict[str, list[Receipt]] = defaultdict(list)
    for r in receipts:
        receipts_by_pol[r.po_line_id].append(r)

    qc_by_receipt = {q.receipt_id: q for q in db.query(QualityCheck).all()}

    snapshots_by_date: dict[str, list[InventorySnapshot]] = defaultdict(list)
    free_stock_rms: set[str] = set()
    for s in db.query(InventorySnapshot).all():
        snapshots_by_date[s.snapshot_date].append(s)
        if not s.so_id:
            free_stock_rms.add(s.rm_code)
    snapshot_dates = sorted(snapshots_by_date.keys())

    vci_items = db.query(ValueChainInboxItem).all()
    dq_issues = db.query(DataQualityIssue).all()

    return FactoryDataset(
        customers=customers,
        vendors=vendors,
        people=people,
        products=products,
        bom_by_fg=dict(bom_by_fg),
        sales_orders=sales_orders,
        so_lines_by_key=so_lines_by_key,
        so_value_by_id=dict(so_value_by_id),
        fg_median_price=fg_median_price,
        plan_lines=plan_lines,
        actuals_agg=dict(actuals_agg),
        purchase_orders=purchase_orders,
        po_lines=po_lines,
        po_lines_by_id=po_lines_by_id,
        po_lines_by_po=dict(po_lines_by_po),
        receipts=receipts,
        receipts_by_pol=dict(receipts_by_pol),
        qc_by_receipt=qc_by_receipt,
        snapshots_by_date=dict(snapshots_by_date),
        snapshot_dates=snapshot_dates,
        free_stock_rms=free_stock_rms,
        vci_items=vci_items,
        dq_issues=dq_issues,
        buyer_by_person_id=people,
    )
