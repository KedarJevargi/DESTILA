from sqlalchemy import Date, Float, Integer, String, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    pass


class Customer(Base):
    __tablename__ = "customers"
    customer_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    name: Mapped[str] = mapped_column(String(128))
    segment: Mapped[str] = mapped_column(String(64))


class Vendor(Base):
    __tablename__ = "vendors"
    vendor_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    name: Mapped[str] = mapped_column(String(128))
    country: Mapped[str] = mapped_column(String(64))
    lane: Mapped[str] = mapped_column(String(32))


class Person(Base):
    __tablename__ = "people"
    person_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    name: Mapped[str] = mapped_column(String(128))
    department: Mapped[str] = mapped_column(String(64))
    role: Mapped[str] = mapped_column(String(64))


class Product(Base):
    __tablename__ = "products"
    product_code: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    type: Mapped[str] = mapped_column(String(16), index=True)
    category: Mapped[str] = mapped_column(String(64))
    uom: Mapped[str] = mapped_column(String(32))


class BomLine(Base):
    __tablename__ = "bom"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    fg_code: Mapped[str] = mapped_column(String(64), index=True)
    rm_code: Mapped[str] = mapped_column(String(64), index=True)
    qty_per_fg: Mapped[float] = mapped_column(Float)
    bom_version: Mapped[int] = mapped_column(Integer)
    bom_status: Mapped[str] = mapped_column(String(32))


class SalesOrder(Base):
    __tablename__ = "sales_orders"
    so_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    customer_id: Mapped[str] = mapped_column(String(32), index=True)
    created_at: Mapped[str] = mapped_column(String(32))
    due_date: Mapped[str] = mapped_column(String(16), index=True)
    salesperson_id: Mapped[str] = mapped_column(String(32))
    status: Mapped[str] = mapped_column(String(32), index=True)


class SalesOrderLine(Base):
    __tablename__ = "sales_order_lines"
    so_line_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    so_id: Mapped[str] = mapped_column(String(32), index=True)
    fg_code: Mapped[str] = mapped_column(String(64), index=True)
    qty: Mapped[float] = mapped_column(Float)
    unit_price: Mapped[float] = mapped_column(Float)


class ProductionPlanLine(Base):
    __tablename__ = "production_plan"
    plan_line_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    plan_version: Mapped[str] = mapped_column(String(64), index=True)
    plan_status: Mapped[str] = mapped_column(String(32))
    build_date: Mapped[str] = mapped_column(String(16), index=True)
    so_id: Mapped[str] = mapped_column(String(32), index=True)
    fg_code: Mapped[str] = mapped_column(String(64), index=True)
    planned_qty: Mapped[float] = mapped_column(Float)


class ProductionActual(Base):
    __tablename__ = "production_actuals"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    build_date: Mapped[str] = mapped_column(String(16), index=True)
    so_id: Mapped[str] = mapped_column(String(32), index=True)
    fg_code: Mapped[str] = mapped_column(String(64), index=True)
    built_qty: Mapped[float] = mapped_column(Float)


class PurchaseOrder(Base):
    __tablename__ = "purchase_orders"
    po_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    vendor_id: Mapped[str] = mapped_column(String(32), index=True)
    buyer_id: Mapped[str] = mapped_column(String(32), index=True)
    so_id: Mapped[str] = mapped_column(String(32), index=True)
    created_at: Mapped[str] = mapped_column(String(32))
    approved_at: Mapped[str | None] = mapped_column(String(32), nullable=True)
    currency: Mapped[str] = mapped_column(String(16))
    status: Mapped[str] = mapped_column(String(32), index=True)


class PurchaseOrderLine(Base):
    __tablename__ = "purchase_order_lines"
    po_line_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    po_id: Mapped[str] = mapped_column(String(32), index=True)
    rm_code: Mapped[str] = mapped_column(String(64), index=True)
    qty: Mapped[float] = mapped_column(Float)
    unit_price: Mapped[float] = mapped_column(Float)
    promised_date: Mapped[str] = mapped_column(String(16))
    qty_received: Mapped[float] = mapped_column(Float)


class Receipt(Base):
    __tablename__ = "receipts"
    receipt_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    po_line_id: Mapped[str] = mapped_column(String(64), index=True)
    gate_date: Mapped[str | None] = mapped_column(String(16), nullable=True)
    grn_date: Mapped[str] = mapped_column(String(16), index=True)
    qty: Mapped[float] = mapped_column(Float)


class QualityCheck(Base):
    __tablename__ = "quality_checks"
    receipt_id: Mapped[str] = mapped_column(String(32), primary_key=True)
    checked_at: Mapped[str] = mapped_column(String(32), index=True)
    qty_passed: Mapped[float] = mapped_column(Float)
    qty_rejected: Mapped[float] = mapped_column(Float)
    checked_by: Mapped[str] = mapped_column(String(32))


class InventorySnapshot(Base):
    __tablename__ = "inventory_snapshots"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    snapshot_date: Mapped[str] = mapped_column(String(16), index=True)
    rm_code: Mapped[str] = mapped_column(String(64), index=True)
    so_id: Mapped[str | None] = mapped_column(String(32), nullable=True, index=True)
    qty_usable: Mapped[float] = mapped_column(Float)


class ValueChainInboxItem(Base):
    __tablename__ = "value_chain_inbox"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    customer: Mapped[str] = mapped_column(String(128), index=True)
    so_id: Mapped[str] = mapped_column(String(32), index=True)
    so_due_date: Mapped[str] = mapped_column(String(16))
    so_value: Mapped[float] = mapped_column(Float)
    fg_code: Mapped[str] = mapped_column(String(64), index=True)
    fg_name: Mapped[str] = mapped_column(String(200))
    build_date: Mapped[str] = mapped_column(String(16), index=True)
    planned_qty: Mapped[float] = mapped_column(Float)
    value_at_risk: Mapped[float | None] = mapped_column(Float, nullable=True)
    rm_code: Mapped[str] = mapped_column(String(64), index=True)
    rm_name: Mapped[str] = mapped_column(String(200))
    qty_needed: Mapped[float] = mapped_column(Float)
    qty_usable: Mapped[float] = mapped_column(Float)
    stage: Mapped[str] = mapped_column(String(64), index=True)
    owner: Mapped[str] = mapped_column(String(128), index=True)
    days_in_stage: Mapped[int] = mapped_column(Integer)
    root_cause: Mapped[str] = mapped_column(String(128))
    severity: Mapped[str] = mapped_column(String(32), index=True)
    vendor: Mapped[str | None] = mapped_column(String(128), nullable=True)
    po_id: Mapped[str | None] = mapped_column(String(32), nullable=True)


class DataQualityIssue(Base):
    __tablename__ = "data_quality_issues"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    category: Mapped[str] = mapped_column(String(64), index=True)
    title: Mapped[str] = mapped_column(String(200))
    severity: Mapped[str] = mapped_column(String(32))
    table_name: Mapped[str] = mapped_column(String(64))
    affected_count: Mapped[int] = mapped_column(Integer)
    summary: Mapped[str] = mapped_column(Text)
    handling_rule: Mapped[str] = mapped_column(Text)
    examples_json: Mapped[str] = mapped_column(Text)
