from __future__ import annotations

from collections import Counter, defaultdict

from app.engine.dataset import FactoryDataset
from app.engine.point_in_time import build_as_of_state

STAGE_ORDER = [
    "BOM not approved",
    "PO not raised",
    "PO awaiting approval",
    "PO raised (with supplier)",
    "Partly received",
    "In quality check",
    "Received, short",
]


def query_value_chain_inbox(
    ds: FactoryDataset,
    *,
    stage: str | None = None,
    owner: str | None = None,
    severity: str | None = None,
    customer: str | None = None,
    vendor: str | None = None,
    month: str | None = None,
    search: str | None = None,
    hide_cancelled: bool = False,
    hide_false_shorts: bool = False,
) -> dict:
    """Enrich the 518-row Value Chain Inbox with data-hygiene flags and CEO/Buyer summaries."""
    pit_dec15 = build_as_of_state(ds, "2026-12-15", reconcile_missing_snapshots=True)

    enriched: list[dict] = []
    q_low = search.strip().lower() if search and search.strip() else None

    for item in ds.vci_items:
        so = ds.sales_orders.get(item.so_id)
        is_cancelled = bool(so and so.status == "cancelled")
        is_missing_price = item.value_at_risk is None
        recon_usable = pit_dec15.so_stock.get((item.so_id, item.rm_code), item.qty_usable)
        prov = pit_dec15.stock_provenance.get((item.so_id, item.rm_code), "snapshot")
        is_false_short = (
            prov == "ledger_reconciled"
            and recon_usable > item.qty_usable + 1e-6
            and recon_usable >= item.qty_needed - 1e-6
        )
        is_partial_ledger = (
            prov == "ledger_reconciled"
            and recon_usable > item.qty_usable + 1e-6
            and recon_usable < item.qty_needed - 1e-6
        )

        if hide_cancelled and is_cancelled:
            continue
        if hide_false_shorts and is_false_short:
            continue

        row = {
            "id": item.id,
            "customer": item.customer,
            "so_id": item.so_id,
            "so_due_date": item.so_due_date,
            "so_value": item.so_value,
            "fg_code": item.fg_code,
            "fg_name": item.fg_name,
            "build_date": item.build_date,
            "month": item.build_date[:7],
            "planned_qty": item.planned_qty,
            "value_at_risk": item.value_at_risk,
            "rm_code": item.rm_code,
            "rm_name": item.rm_name,
            "qty_needed": item.qty_needed,
            "qty_usable": item.qty_usable,
            "reconciled_usable_qty": round(recon_usable, 1),
            "stage": item.stage,
            "owner": item.owner,
            "days_in_stage": item.days_in_stage,
            "root_cause": item.root_cause,
            "severity": item.severity,
            "vendor": item.vendor,
            "po_id": item.po_id,
            "is_cancelled_so": is_cancelled,
            "is_missing_price": is_missing_price,
            "is_false_short_from_missing_snapshot": is_false_short,
            "has_ledger_stock_discrepancy": is_false_short or is_partial_ledger,
        }

        if stage and row["stage"] != stage:
            continue
        if owner and row["owner"] != owner:
            continue
        if severity and row["severity"] != severity:
            continue
        if customer and row["customer"] != customer:
            continue
        if vendor and row["vendor"] != vendor:
            continue
        if month and row["month"] != month:
            continue
        if q_low:
            hay = " ".join(
                str(x or "")
                for x in [
                    row["customer"],
                    row["so_id"],
                    row["fg_code"],
                    row["fg_name"],
                    row["rm_code"],
                    row["rm_name"],
                    row["owner"],
                    row["vendor"],
                    row["po_id"],
                    row["root_cause"],
                ]
            ).lower()
            if q_low not in hay:
                continue

        enriched.append(row)

    # Counts & CEO summaries over filtered set (deduplicating FG-level value_at_risk per (so_id, fg_code, build_date))
    stage_counts = Counter(r["stage"] for r in enriched)
    owner_counts = Counter(r["owner"] for r in enriched)
    severity_counts = Counter(r["severity"] for r in enriched)

    # Deduplicated FG value at risk per customer and owner
    cust_fg_var: dict[str, dict[tuple[str, str, str], float]] = defaultdict(dict)
    owner_fg_var: dict[str, dict[tuple[str, str, str], float]] = defaultdict(dict)
    total_fg_var: dict[tuple[str, str, str], float] = {}
    vendor_groups: dict[tuple[str, str], dict] = {}

    for r in enriched:
        fg_key = (r["so_id"], r["fg_code"], r["build_date"])
        v = r["value_at_risk"] or 0.0
        total_fg_var[fg_key] = max(total_fg_var.get(fg_key, 0.0), v)
        cust_fg_var[r["customer"]][fg_key] = max(cust_fg_var[r["customer"]].get(fg_key, 0.0), v)
        owner_fg_var[r["owner"]][fg_key] = max(owner_fg_var[r["owner"]].get(fg_key, 0.0), v)

        if r["vendor"] or r["po_id"]:
            vk = (r["vendor"] or "Unassigned", r["po_id"] or "—")
            if vk not in vendor_groups:
                vendor_groups[vk] = {
                    "vendor": vk[0],
                    "po_id": vk[1],
                    "owner": r["owner"],
                    "stage": r["stage"],
                    "max_severity": r["severity"],
                    "max_days_in_stage": r["days_in_stage"],
                    "rows_count": 0,
                    "so_ids": set(),
                    "fg_var": {},
                }
            vg = vendor_groups[vk]
            vg["rows_count"] += 1
            vg["so_ids"].add(r["so_id"])
            vg["max_days_in_stage"] = max(vg["max_days_in_stage"], r["days_in_stage"])
            if r["severity"] == "Critical":
                vg["max_severity"] = "Critical"
            elif r["severity"] == "Warning" and vg["max_severity"] == "Watch":
                vg["max_severity"] = "Warning"
            vg["fg_var"][fg_key] = max(vg["fg_var"].get(fg_key, 0.0), v)

    customer_summary = sorted(
        [
            {
                "customer": c,
                "problems_count": sum(1 for r in enriched if r["customer"] == c),
                "critical_count": sum(1 for r in enriched if r["customer"] == c and r["severity"] == "Critical"),
                "orders_count": len({r["so_id"] for r in enriched if r["customer"] == c}),
                "value_at_risk": round(sum(fg_map.values()), 0),
            }
            for c, fg_map in cust_fg_var.items()
        ],
        key=lambda x: -x["value_at_risk"],
    )

    owner_summary = sorted(
        [
            {
                "owner": o,
                "problems_count": owner_counts[o],
                "critical_count": sum(1 for r in enriched if r["owner"] == o and r["severity"] == "Critical"),
                "value_at_risk": round(sum(fg_map.values()), 0),
            }
            for o, fg_map in owner_fg_var.items()
        ],
        key=lambda x: -x["value_at_risk"],
    )

    vendor_call_list = sorted(
        [
            {
                "vendor": vg["vendor"],
                "po_id": vg["po_id"],
                "owner": vg["owner"],
                "stage": vg["stage"],
                "severity": vg["max_severity"],
                "days_in_stage": vg["max_days_in_stage"],
                "problems_count": vg["rows_count"],
                "orders_affected": sorted(vg["so_ids"]),
                "value_at_risk": round(sum(vg["fg_var"].values()), 0),
            }
            for vg in vendor_groups.values()
        ],
        key=lambda x: (0 if x["severity"] == "Critical" else (1 if x["severity"] == "Warning" else 2), -x["value_at_risk"]),
    )

    return {
        "total_rows": len(enriched),
        "total_unique_value_at_risk": round(sum(total_fg_var.values()), 0),
        "hygiene_counts": {
            "cancelled_so_rows": sum(1 for r in enriched if r["is_cancelled_so"]),
            "missing_price_rows": sum(1 for r in enriched if r["is_missing_price"]),
            "false_short_from_missing_snapshot": sum(1 for r in enriched if r["is_false_short_from_missing_snapshot"]),
            "ledger_stock_discrepancy_rows": sum(1 for r in enriched if r["has_ledger_stock_discrepancy"]),
        },
        "stage_counts": [{"stage": s, "count": stage_counts.get(s, 0)} for s in STAGE_ORDER],
        "owner_summary": owner_summary,
        "severity_counts": dict(severity_counts),
        "customer_summary": customer_summary,
        "vendor_call_list": vendor_call_list,
        "facets": {
            "customers": sorted({r.customer for r in ds.vci_items}),
            "owners": sorted({r.owner for r in ds.vci_items}),
            "vendors": sorted({r.vendor for r in ds.vci_items if r.vendor}),
            "months": sorted({r.build_date[:7] for r in ds.vci_items}),
        },
        "items": enriched,
    }
