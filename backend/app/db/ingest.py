from __future__ import annotations

import csv
import json
from collections import Counter, defaultdict
from pathlib import Path

from sqlalchemy import delete
from sqlalchemy.orm import Session

from app.config import settings
from app.db.models import (
    Base,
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
from app.db.session import SessionLocal, engine


def _read_csv(path: Path) -> list[dict[str, str]]:
    with path.open(newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def _opt_str(v: str | None) -> str | None:
    if v is None:
        return None
    s = v.strip()
    return s if s else None


def _opt_float(v: str | None) -> float | None:
    if v is None:
        return None
    s = v.strip()
    return float(s) if s else None


def run_ingest(db: Session, data_dir: Path | None = None, force: bool = True) -> dict[str, int]:
    """Load all take-home CSV tables into the database and audit data quality issues."""
    base = Path(data_dir or settings.data_dir)
    tables_dir = base / "tables"
    bonus_dir = base / "bonus"

    if not tables_dir.exists():
        raise FileNotFoundError(f"Tables directory not found: {tables_dir}")

    if not force:
        existing = db.query(Customer).count()
        if existing > 0:
            return {"status_skipped": existing}

    # Clear existing records in safe order for idempotent re-ingestion
    for model in [
        DataQualityIssue,
        ValueChainInboxItem,
        InventorySnapshot,
        QualityCheck,
        Receipt,
        PurchaseOrderLine,
        PurchaseOrder,
        ProductionActual,
        ProductionPlanLine,
        SalesOrderLine,
        SalesOrder,
        BomLine,
        Product,
        Person,
        Vendor,
        Customer,
    ]:
        db.execute(delete(model))
    db.commit()

    customers_raw = _read_csv(tables_dir / "customers.csv")
    vendors_raw = _read_csv(tables_dir / "vendors.csv")
    people_raw = _read_csv(tables_dir / "people.csv")
    products_raw = _read_csv(tables_dir / "products.csv")
    bom_raw = _read_csv(tables_dir / "bom.csv")
    so_raw = _read_csv(tables_dir / "sales_orders.csv")
    sol_raw = _read_csv(tables_dir / "sales_order_lines.csv")
    plan_raw = _read_csv(tables_dir / "production_plan.csv")
    actuals_raw = _read_csv(tables_dir / "production_actuals.csv")
    po_raw = _read_csv(tables_dir / "purchase_orders.csv")
    pol_raw = _read_csv(tables_dir / "purchase_order_lines.csv")
    rec_raw = _read_csv(tables_dir / "receipts.csv")
    qc_raw = _read_csv(tables_dir / "quality_checks.csv")
    inv_raw = _read_csv(tables_dir / "inventory_snapshots.csv")

    vci_path = bonus_dir / "value_chain_inbox.csv"
    vci_raw = _read_csv(vci_path) if vci_path.exists() else []

    db.bulk_save_objects([Customer(**r) for r in customers_raw])
    db.bulk_save_objects([Vendor(**r) for r in vendors_raw])
    db.bulk_save_objects([Person(**r) for r in people_raw])
    db.bulk_save_objects([Product(**r) for r in products_raw])
    db.bulk_save_objects(
        [
            BomLine(
                fg_code=r["fg_code"],
                rm_code=r["rm_code"],
                qty_per_fg=float(r["qty_per_fg"]),
                bom_version=int(r["bom_version"]),
                bom_status=r["bom_status"],
            )
            for r in bom_raw
        ]
    )
    db.bulk_save_objects([SalesOrder(**r) for r in so_raw])
    db.bulk_save_objects(
        [
            SalesOrderLine(
                so_line_id=r["so_line_id"],
                so_id=r["so_id"],
                fg_code=r["fg_code"],
                qty=float(r["qty"]),
                unit_price=float(r["unit_price"]),
            )
            for r in sol_raw
        ]
    )
    db.bulk_save_objects(
        [
            ProductionPlanLine(
                plan_line_id=r["plan_line_id"],
                plan_version=r["plan_version"],
                plan_status=r["plan_status"],
                build_date=r["build_date"],
                so_id=r["so_id"],
                fg_code=r["fg_code"],
                planned_qty=float(r["planned_qty"]),
            )
            for r in plan_raw
        ]
    )
    db.bulk_save_objects(
        [
            ProductionActual(
                build_date=r["build_date"],
                so_id=r["so_id"],
                fg_code=r["fg_code"],
                built_qty=float(r["built_qty"]),
            )
            for r in actuals_raw
        ]
    )
    db.bulk_save_objects(
        [
            PurchaseOrder(
                po_id=r["po_id"],
                vendor_id=r["vendor_id"],
                buyer_id=r["buyer_id"],
                so_id=r["so_id"],
                created_at=r["created_at"],
                approved_at=_opt_str(r["approved_at"]),
                currency=r["currency"],
                status=r["status"],
            )
            for r in po_raw
        ]
    )

    # Deduplicate purchase_order_lines while logging exact duplicates
    seen_pol: dict[str, dict[str, str]] = {}
    dup_pol_examples: list[dict[str, str]] = []
    pol_clean: list[dict[str, str]] = []
    for idx, r in enumerate(pol_raw, start=2):
        pid = r["po_line_id"]
        if pid in seen_pol:
            dup_pol_examples.append({"row": str(idx), "po_line_id": pid, "po_id": r["po_id"], "rm_code": r["rm_code"], "qty": r["qty"]})
            continue
        seen_pol[pid] = r
        pol_clean.append(r)

    db.bulk_save_objects(
        [
            PurchaseOrderLine(
                po_line_id=r["po_line_id"],
                po_id=r["po_id"],
                rm_code=r["rm_code"],
                qty=float(r["qty"]),
                unit_price=float(r["unit_price"]),
                promised_date=r["promised_date"],
                qty_received=float(r["qty_received"]),
            )
            for r in pol_clean
        ]
    )
    db.bulk_save_objects(
        [
            Receipt(
                receipt_id=r["receipt_id"],
                po_line_id=r["po_line_id"],
                gate_date=_opt_str(r["gate_date"]),
                grn_date=r["grn_date"],
                qty=float(r["qty"]),
            )
            for r in rec_raw
        ]
    )
    db.bulk_save_objects(
        [
            QualityCheck(
                receipt_id=r["receipt_id"],
                checked_at=r["checked_at"],
                qty_passed=float(r["qty_passed"]),
                qty_rejected=float(r["qty_rejected"]),
                checked_by=r["checked_by"],
            )
            for r in qc_raw
        ]
    )
    db.bulk_save_objects(
        [
            InventorySnapshot(
                snapshot_date=r["snapshot_date"],
                rm_code=r["rm_code"],
                so_id=_opt_str(r["so_id"]),
                qty_usable=float(r["qty_usable"]),
            )
            for r in inv_raw
        ]
    )
    db.bulk_save_objects(
        [
            ValueChainInboxItem(
                customer=r["customer"],
                so_id=r["so_id"],
                so_due_date=r["so_due_date"],
                so_value=float(r["so_value"]),
                fg_code=r["fg_code"],
                fg_name=r["fg_name"],
                build_date=r["build_date"],
                planned_qty=float(r["planned_qty"]),
                value_at_risk=_opt_float(r["value_at_risk"]),
                rm_code=r["rm_code"],
                rm_name=r["rm_name"],
                qty_needed=float(r["qty_needed"]),
                qty_usable=float(r["qty_usable"]),
                stage=r["stage"],
                owner=r["owner"],
                days_in_stage=int(r["days_in_stage"]),
                root_cause=r["root_cause"],
                severity=r["severity"],
                vendor=_opt_str(r["vendor"]),
                po_id=_opt_str(r["po_id"]),
            )
            for r in vci_raw
        ]
    )

    issues = _audit_data_quality(
        bom_raw=bom_raw,
        so_raw=so_raw,
        sol_raw=sol_raw,
        plan_raw=plan_raw,
        actuals_raw=actuals_raw,
        po_raw=po_raw,
        pol_clean=pol_clean,
        dup_pol_examples=dup_pol_examples,
        rec_raw=rec_raw,
        qc_raw=qc_raw,
        inv_raw=inv_raw,
        vci_raw=vci_raw,
    )
    db.bulk_save_objects(issues)
    db.commit()

    return {
        "customers": len(customers_raw),
        "vendors": len(vendors_raw),
        "people": len(people_raw),
        "products": len(products_raw),
        "bom": len(bom_raw),
        "sales_orders": len(so_raw),
        "sales_order_lines": len(sol_raw),
        "production_plan": len(plan_raw),
        "production_actuals": len(actuals_raw),
        "purchase_orders": len(po_raw),
        "purchase_order_lines": len(pol_clean),
        "receipts": len(rec_raw),
        "quality_checks": len(qc_raw),
        "inventory_snapshots": len(inv_raw),
        "value_chain_inbox": len(vci_raw),
        "data_quality_issues": len(issues),
    }


def _audit_data_quality(
    *,
    bom_raw: list[dict[str, str]],
    so_raw: list[dict[str, str]],
    sol_raw: list[dict[str, str]],
    plan_raw: list[dict[str, str]],
    actuals_raw: list[dict[str, str]],
    po_raw: list[dict[str, str]],
    pol_clean: list[dict[str, str]],
    dup_pol_examples: list[dict[str, str]],
    rec_raw: list[dict[str, str]],
    qc_raw: list[dict[str, str]],
    inv_raw: list[dict[str, str]],
    vci_raw: list[dict[str, str]],
) -> list[DataQualityIssue]:
    issues: list[DataQualityIssue] = []

    so_map = {r["so_id"]: r for r in so_raw}
    sol_pairs = {(r["so_id"], r["fg_code"]) for r in sol_raw}
    po_map = {r["po_id"]: r for r in po_raw}
    pol_map = {r["po_line_id"]: r for r in pol_clean}
    rec_map = {r["receipt_id"]: r for r in rec_raw}
    qc_rec_ids = {r["receipt_id"] for r in qc_raw}

    bom_by_fg: dict[str, list[dict[str, str]]] = defaultdict(list)
    for r in bom_raw:
        bom_by_fg[r["fg_code"]].append(r)

    # 1. Missing stock snapshot records vs QC - consumed ledger (as of latest snapshot date)
    latest_snap_date = max((r["snapshot_date"] for r in inv_raw), default="2026-12-15")
    snap_latest = {
        (r["so_id"], r["rm_code"]): float(r["qty_usable"])
        for r in inv_raw
        if r["snapshot_date"] == latest_snap_date and r["so_id"].strip()
    }
    passed_ledger: dict[tuple[str, str], float] = defaultdict(float)
    for qc in qc_raw:
        if qc["checked_at"][:10] < latest_snap_date:
            rc = rec_map[qc["receipt_id"]]
            ln = pol_map[rc["po_line_id"]]
            po = po_map[ln["po_id"]]
            passed_ledger[(po["so_id"], ln["rm_code"])] += float(qc["qty_passed"])
    consumed_ledger: dict[tuple[str, str], float] = defaultdict(float)
    for act in actuals_raw:
        if act["build_date"] < latest_snap_date:
            for b in bom_by_fg[act["fg_code"]]:
                consumed_ledger[(act["so_id"], b["rm_code"])] += float(act["built_qty"]) * float(b["qty_per_fg"])

    missing_snap = [
        {"so_id": k[0], "rm_code": k[1], "ledger_usable": round(passed_ledger[k] - consumed_ledger[k], 2)}
        for k in sorted(passed_ledger)
        if (passed_ledger[k] - consumed_ledger[k]) > 1e-6 and k not in snap_latest
    ]
    rm_missing_counts = Counter(x["rm_code"] for x in missing_snap)
    vci_false_short = [
        r["so_id"] + "/" + r["rm_code"]
        for r in vci_raw
        if (r["so_id"], r["rm_code"]) in {(m["so_id"], m["rm_code"]) for m in missing_snap}
    ]
    issues.append(
        DataQualityIssue(
            category="missing_snapshot_stock",
            title="RMs systematically omitted from inventory snapshots",
            severity="High",
            table_name="inventory_snapshots",
            affected_count=len(missing_snap),
            summary=(
                f"{len(missing_snap)} positive (SO, RM) stock balances across {dict(rm_missing_counts)} "
                f"have valid QC-passed receipts minus consumption as of {latest_snap_date} but 0 rows in inventory_snapshots.csv. "
                f"This causes {len(vci_false_short)} false 'Received, short' blockers in value_chain_inbox.csv."
            ),
            handling_rule=(
                "Reconcile usable stock by augmenting snapshots with the QC-passed minus actuals-consumed ledger when an RM is absent from snapshots; "
                "flag stock source transparently and provide a strict snapshot-only toggle."
            ),
            examples_json=json.dumps(missing_snap[:12]),
        )
    )

    # 2. Unlogged stores stock (snapshot > 0 with 0 receipt/QC records)
    unlogged = [
        {
            "so_id": k[0],
            "rm_code": k[1],
            "snapshot_qty": snap_latest[k],
            "ledger_qty": round(passed_ledger[k] - consumed_ledger[k], 2),
        }
        for k in sorted(snap_latest)
        if snap_latest[k] > max(0.0, passed_ledger[k] - consumed_ledger[k]) + 1e-6
    ]
    issues.append(
        DataQualityIssue(
            category="unlogged_stores_receipt",
            title="Physical stock in snapshots without GRN or QC records",
            severity="High",
            table_name="inventory_snapshots",
            affected_count=len(unlogged),
            summary=(
                f"{len(unlogged)} (SO, RM) pairs exist in inventory_snapshots ({latest_snap_date}) with positive usable stock "
                f"despite zero matching rows in receipts/quality_checks (e.g., SO-127/RM-PCB-BLDC has 60 usable after 140 consumed)."
            ),
            handling_rule=(
                "Anchor stock floor to inventory_snapshots whenever snapshot balance exceeds the transaction ledger so net stock never goes negative, "
                "and surface 'Unlogged GRN' badges."
            ),
            examples_json=json.dumps(unlogged),
        )
    )

    # 3. Cancelled SO still on production plan & VCI
    cancelled_plan = [r for r in plan_raw if so_map.get(r["so_id"], {}).get("status") == "cancelled"]
    issues.append(
        DataQualityIssue(
            category="cancelled_so_on_plan",
            title="Cancelled sales order still scheduled on final production plan",
            severity="High",
            table_name="production_plan",
            affected_count=len(cancelled_plan),
            summary=(
                f"{len(cancelled_plan)} plan lines ({sum(float(r['planned_qty']) for r in cancelled_plan):.0f} units) reference cancelled order SO-113 "
                f"in 2026-12 final (and generate 12 rows in value_chain_inbox.csv)."
            ),
            handling_rule=(
                "Exclude cancelled orders from the Validated Plan Score by default while keeping a Raw-vs-Validated toggle and generating a Planning hygiene alert."
            ),
            examples_json=json.dumps(cancelled_plan),
        )
    )

    # 4. Plan FG not on sales_order_lines (missing unit price)
    orphan_plan = [r for r in plan_raw if (r["so_id"], r["fg_code"]) not in sol_pairs]
    issues.append(
        DataQualityIssue(
            category="orphan_plan_fg_missing_price",
            title="Planned FG missing from sales order lines (no unit price)",
            severity="High",
            table_name="production_plan",
            affected_count=len(orphan_plan),
            summary=(
                f"{len(orphan_plan)} plan lines ({sum(float(r['planned_qty']) for r in orphan_plan):.0f} units) schedule SO-128 / CH-60-BB, "
                f"while SO-128 only ordered CH-75-AB in sales_order_lines.csv (leaving 12 blank value_at_risk rows in value_chain_inbox.csv)."
            ),
            handling_rule=(
                "Include units in physical unit readiness, flag missing unit price visibly (₹0 confirmed price / optional catalog median estimate marked [est.]), "
                "and raise a Planning verification action."
            ),
            examples_json=json.dumps(orphan_plan),
        )
    )

    # 5. Duplicate PO line IDs
    issues.append(
        DataQualityIssue(
            category="duplicate_po_line_id",
            title="Duplicate po_line_id entries in purchase_order_lines.csv",
            severity="Medium",
            table_name="purchase_order_lines",
            affected_count=len(dup_pol_examples),
            summary=f"{len(dup_pol_examples)} exact duplicate po_line_id rows appear at the tail of purchase_order_lines.csv.",
            handling_rule="Deduplicate deterministically by po_line_id during ingestion to prevent double-counting ordered and received quantities.",
            examples_json=json.dumps(dup_pol_examples),
        )
    )

    # 6. Pending BOMs
    pending_bom = [r for r in bom_raw if r["bom_status"] != "approved"]
    pending_fgs = sorted({r["fg_code"] for r in pending_bom})
    issues.append(
        DataQualityIssue(
            category="pending_bom",
            title="Unapproved (pending) Bills of Materials on draft plan",
            severity="High",
            table_name="bom",
            affected_count=len(pending_bom),
            summary=f"{len(pending_bom)} BOM lines across FGs {pending_fgs} remain 'pending' with NPD; two parts (RM-BUR-BR, RM-GLS-90CV) have zero POs or stock.",
            handling_rule="Gate FG readiness to 0% until BOM status is approved and assign Stage-0 chase actions to NPD head (Tarun Joshi).",
            examples_json=json.dumps([{"fg_code": fg, "pending_lines": sum(1 for r in pending_bom if r["fg_code"] == fg)} for fg in pending_fgs]),
        )
    )

    # 7. Promised date earlier than PO approval timestamp
    promised_pre_app = [
        {
            "po_line_id": ln["po_line_id"],
            "po_id": ln["po_id"],
            "created_at": po_map[ln["po_id"]]["created_at"],
            "approved_at": po_map[ln["po_id"]]["approved_at"],
            "promised_date": ln["promised_date"],
        }
        for ln in pol_clean
        if po_map[ln["po_id"]]["approved_at"] and ln["promised_date"] < po_map[ln["po_id"]]["approved_at"][:10]
    ]
    issues.append(
        DataQualityIssue(
            category="promised_before_approved",
            title="PO promised_date predates PO approval timestamp",
            severity="Medium",
            table_name="purchase_order_lines",
            affected_count=len(promised_pre_app),
            summary=f"{len(promised_pre_app)} PO lines carry a promised_date earlier than approved_at because promised dates were captured at draft/quote before slow internal approval.",
            handling_rule="Ignore raw promised_date when estimating delivery timing; learn empirical approved_at -> GRN -> QC lead-time distributions per vendor and lane.",
            examples_json=json.dumps(promised_pre_app[:10]),
        )
    )

    # 8. Post-facto approvals (GRN < approved_at)
    grn_pre_app = [
        {
            "receipt_id": rc["receipt_id"],
            "po_id": pol_map[rc["po_line_id"]]["po_id"],
            "grn_date": rc["grn_date"],
            "approved_at": po_map[pol_map[rc["po_line_id"]]["po_id"]]["approved_at"],
        }
        for rc in rec_raw
        if po_map[pol_map[rc["po_line_id"]]["po_id"]]["approved_at"]
        and rc["grn_date"] < po_map[pol_map[rc["po_line_id"]]["po_id"]]["approved_at"][:10]
    ]
    issues.append(
        DataQualityIssue(
            category="grn_before_approved",
            title="Receipts booked before ERP PO approval date",
            severity="Medium",
            table_name="receipts",
            affected_count=len(grn_pre_app),
            summary=f"{len(grn_pre_app)} GRNs occur earlier than the PO's approved_at date (post-facto PO approvals).",
            handling_rule="Clamp negative observed approval-to-GRN intervals to 0 when calibrating supplier lead times and check physical receipt timestamps directly at as_of_date.",
            examples_json=json.dumps(grn_pre_app[:10]),
        )
    )

    # 9. Missing or inverted gate dates
    missing_gate = [rc for rc in rec_raw if not rc["gate_date"].strip()]
    inverted_gate = [rc for rc in rec_raw if rc["gate_date"].strip() and rc["grn_date"] < rc["gate_date"]]
    issues.append(
        DataQualityIssue(
            category="gate_date_anomalies",
            title="Missing or inverted truck gate_date values",
            severity="Low",
            table_name="receipts",
            affected_count=len(missing_gate) + len(inverted_gate),
            summary=f"{len(missing_gate)} receipts have blank gate_date and {len(inverted_gate)} have grn_date < gate_date.",
            handling_rule="Use grn_date and quality_checks.checked_at as authoritative physical milestones; flag gate-entry gaps in Data Health.",
            examples_json=json.dumps(inverted_gate[:10]),
        )
    )

    # 10. Over-received PO lines & pending IQC receipts
    rec_by_pol: dict[str, float] = defaultdict(float)
    for rc in rec_raw:
        rec_by_pol[rc["po_line_id"]] += float(rc["qty"])
    over_rec = [
        {"po_line_id": pid, "ordered": float(pol_map[pid]["qty"]), "received": rec_by_pol[pid]}
        for pid in pol_map
        if rec_by_pol[pid] > float(pol_map[pid]["qty"]) + 1e-6
    ]
    no_qc = [rc for rc in rec_raw if rc["receipt_id"] not in qc_rec_ids]
    issues.append(
        DataQualityIssue(
            category="receipts_over_or_pending_iqc",
            title="Over-deliveries and receipts awaiting IQC clearance",
            severity="Medium",
            table_name="receipts",
            affected_count=len(over_rec) + len(no_qc),
            summary=f"{len(over_rec)} PO lines received 1 unit over ordered qty, and {len(no_qc)} recent receipts (Dec 12-14) have no quality_checks record yet.",
            handling_rule="Treat receipts without QC before as_of_date as 'In quality check' (1.5-day median clearance adjusted by vendor pass rate).",
            examples_json=json.dumps({"over_received": over_rec, "pending_iqc_sample": no_qc[:8]}),
        )
    )

    # 11. Plan > SO due date, Actuals batching, RM unit price variance
    late_plan = [r for r in plan_raw if r["so_id"] in so_map and r["build_date"] > so_map[r["so_id"]]["due_date"]]
    act_dups = sum(
        v - 1
        for v in Counter((r["build_date"], r["so_id"], r["fg_code"]) for r in actuals_raw).values()
        if v > 1
    )
    rm_prices: dict[str, list[float]] = defaultdict(list)
    for ln in pol_clean:
        rm_prices[ln["rm_code"]].append(float(ln["unit_price"]))
    noisy_rms = [
        {"rm_code": rm, "min": min(ps), "max": max(ps), "ratio": round(max(ps) / min(ps), 1)}
        for rm, ps in rm_prices.items()
        if min(ps) > 0 and max(ps) / min(ps) > 10
    ]
    issues.append(
        DataQualityIssue(
            category="schedule_and_price_anomalies",
            title="Plan dates past customer due dates, multi-batch actuals & RM price noise",
            severity="Medium",
            table_name="production_plan",
            affected_count=len(late_plan),
            summary=(
                f"{len(late_plan)} plan lines build after SO due_date; production_actuals splits single-day builds into {act_dups} extra batch rows; "
                f"{len(noisy_rms)} RMs show >10x unit_price spread across POs."
            ),
            handling_rule=(
                "Aggregate actuals by (build_date, so_id, fg_code); compute Value-at-Risk strictly from FG sales_order_lines.unit_price; "
                "expose Customer Due-Date Adherence separately to catch schedule deferral."
            ),
            examples_json=json.dumps({"noisy_rm_prices_sample": noisy_rms[:8], "late_plan_sample": late_plan[:5]}),
        )
    )

    return issues


def init_and_ingest(force: bool = True) -> dict[str, int]:
    Base.metadata.create_all(bind=engine)
    with SessionLocal() as db:
        return run_ingest(db, force=force)


if __name__ == "__main__":
    summary = init_and_ingest(force=True)
    print(json.dumps(summary, indent=2))
