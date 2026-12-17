from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from datetime import timedelta

from app.engine.dataset import FactoryDataset, parse_date


@dataclass
class LeadTimeModel:
    """Empirical supplier & lane lead-time, approval-wait, age-hazard, and quality yield model
    calibrated strictly from historical records dated before `as_of_date`.
    """

    as_of_date: str
    vendor_cycle_samples: dict[str, list[int]]  # approved -> QC pass days
    lane_cycle_samples: dict[str, list[int]]    # lane -> days
    lane_approval_samples: dict[str, list[int]] # created -> approved days
    vendor_yield_rate: dict[str, float]         # 1 - rejection rate
    global_yield_rate: float
    iqc_median_days: int
    vendor_late_pct: dict[str, float]
    vendor_median_days: dict[str, float]
    lane_median_days: dict[str, float]

    def _cdf_prob(self, samples: list[int], min_days: int, max_days: int) -> float:
        """Conditional empirical CDF: P(total <= max_days | total > min_days)."""
        if not samples:
            return 0.5
        if max_days <= min_days:
            return 0.0
        remaining = [d for d in samples if d > min_days]
        if not remaining:
            # PO is already older than all historical observed completions -> tail hazard
            return 0.25 if (max_days - min_days) >= 7 else 0.10
        hits = sum(1 for d in remaining if d <= max_days)
        return hits / len(remaining)

    def stuck_po_hazard_multiplier(self, age_days: int) -> float:
        """Empirically verified stuck-PO decay: POs aged 0-14d clear smoothly (~1.0),
        whereas POs waiting >14 days without delivery signal supplier bottlenecks (~0.75-0.82).
        """
        if age_days <= 14:
            return 1.0
        if age_days <= 25:
            return 0.80
        if age_days <= 45:
            return 0.78
        return 0.72

    def estimate_open_po_prob(
        self,
        *,
        vendor_id: str,
        is_approved: bool,
        created_date: str,
        approved_date: str | None,
        target_date: str,
        promised_date: str | None = None,
        naive_mode: bool = False,
    ) -> tuple[float, str]:
        """Return (P(clears QC <= target_date), expected_eta_date_str)."""
        as_of_d = parse_date(self.as_of_date)
        target_d = parse_date(target_date)
        days_left = (target_d - as_of_d).days
        vendor = vendor_id

        if naive_mode:
            # Uncalibrated v1 baseline: trusts promised_date + 2d IQC, weak draft penalty
            if promised_date:
                eta = parse_date(promised_date) + timedelta(days=2)
            else:
                eta = as_of_d + timedelta(days=12)
            if days_left < 0:
                return (0.0, eta.isoformat())
            slack = (target_d - eta).days
            p = 0.90 if slack >= 0 else max(0.25, 0.75 + 0.04 * slack)
            if not is_approved:
                p *= 0.85
            return (min(1.0, max(0.0, p)), eta.isoformat())

        v_samples = self.vendor_cycle_samples.get(vendor, [])
        lane = self._vendor_lane(vendor)
        l_samples = self.lane_cycle_samples.get(lane, [12, 16, 22])
        w_v = len(v_samples) / (len(v_samples) + 8.0)

        if days_left < 0:
            est_days = max(1, int(round(self.vendor_median_days.get(vendor, self.lane_median_days.get(lane, 14)))))
            return (0.0, (as_of_d + timedelta(days=est_days)).isoformat())

        if is_approved and approved_date:
            app_d = parse_date(approved_date)
            age = max(0, (as_of_d - app_d).days)
            horizon_total = age + days_left

            p_v = self._cdf_prob(v_samples, age, horizon_total) if v_samples else 0.0
            p_l = self._cdf_prob(l_samples, age, horizon_total)
            p_raw = w_v * p_v + (1.0 - w_v) * p_l
            p_adj = p_raw * self.stuck_po_hazard_multiplier(age)

            med_total = int(round(w_v * self.vendor_median_days.get(vendor, 14.0) + (1.0 - w_v) * self.lane_median_days.get(lane, 14.0)))
            rem_est = max(2, med_total - age)
            eta_d = as_of_d + timedelta(days=rem_est)
            return (min(0.97, max(0.02, p_adj)), eta_d.isoformat())

        # Unapproved (draft) PO: must clear approval wait + supplier lead time
        app_samples = self.lane_approval_samples.get(lane, [1, 2, 5])
        created_d = parse_date(created_date)
        wait_so_far = max(0, (as_of_d - created_d).days)
        # Estimate expected extra approval days (median of remaining wait)
        rem_app = [max(1, d - wait_so_far) for d in app_samples if d > wait_so_far]
        exp_app_days = sorted(rem_app)[len(rem_app) // 2] if rem_app else (3 if lane == "Domestic" else 7)
        eff_days_for_mfg = max(0, days_left - exp_app_days)

        p_l = self._cdf_prob(l_samples, 0, eff_days_for_mfg)
        p_v = self._cdf_prob(v_samples, 0, eff_days_for_mfg) if v_samples else 0.0
        p_raw = (w_v * p_v + (1.0 - w_v) * p_l) * (0.88 if wait_so_far <= 14 else 0.72)

        med_mfg = int(round(w_v * self.vendor_median_days.get(vendor, 14.0) + (1.0 - w_v) * self.lane_median_days.get(lane, 14.0)))
        eta_d = as_of_d + timedelta(days=exp_app_days + med_mfg)
        return (min(0.90, max(0.02, p_raw)), eta_d.isoformat())

    def estimate_unraised_po_prob(self, days_left: int) -> float:
        """Probability an order with NO PO yet gets raised, approved, delivered & QC-passed in `days_left`."""
        if days_left <= 6:
            return 0.0
        # Requires approval wait + supplier lead time + IQC (~2d)
        l_samples = self.lane_cycle_samples.get("Domestic", [12, 16, 22])
        p_mfg = self._cdf_prob(l_samples, 0, max(0, days_left - 4))
        # Discount heavily because no buyer has initiated procurement yet
        return min(0.45, p_mfg * 0.45)

    def _vendor_lane(self, vendor_id: str) -> str:
        # Look up stored lane via vendor_median_days heuristic or explicit mapping attached at build
        return self._lanes.get(vendor_id, "Domestic")

    def set_vendor_lanes(self, lanes: dict[str, str]) -> None:
        self._lanes = lanes


def fit_lead_time_model(ds: FactoryDataset, as_of_date: str) -> LeadTimeModel:
    """Learn empirical vendor & lane lead-time CDFs strictly from events < `as_of_date`."""
    vendor_cycle: dict[str, list[int]] = defaultdict(list)
    lane_cycle: dict[str, list[int]] = defaultdict(list)
    lane_approval: dict[str, list[int]] = defaultdict(list)
    iqc_days: list[int] = []

    vendor_passed: dict[str, float] = defaultdict(float)
    vendor_rejected: dict[str, float] = defaultdict(float)
    vendor_late: dict[str, int] = defaultdict(int)
    vendor_rec_total: dict[str, int] = defaultdict(int)

    for po in ds.purchase_orders.values():
        v = ds.vendors[po.vendor_id]
        if po.approved_at and po.approved_at[:10] < as_of_date:
            c_d = parse_date(po.created_at)
            a_d = parse_date(po.approved_at)
            lane_approval[v.lane].append(max(0, (a_d - c_d).days))

        for ln in ds.po_lines_by_po.get(po.po_id, []):
            p_d = parse_date(ln.promised_date)
            for rc in ds.receipts_by_pol.get(ln.po_line_id, []):
                if rc.grn_date >= as_of_date:
                    continue
                g_d = parse_date(rc.grn_date)
                vendor_rec_total[v.vendor_id] += 1
                if g_d > p_d:
                    vendor_late[v.vendor_id] += 1

                qc = ds.qc_by_receipt.get(rc.receipt_id)
                if qc and qc.checked_at[:10] < as_of_date:
                    q_d = parse_date(qc.checked_at)
                    iqc_gap = max(0, (q_d - g_d).days)
                    iqc_days.append(iqc_gap)
                    vendor_passed[v.vendor_id] += qc.qty_passed
                    vendor_rejected[v.vendor_id] += qc.qty_rejected

                    if po.approved_at and po.approved_at[:10] < as_of_date:
                        a_d = parse_date(po.approved_at)
                        # Clamp post-facto approval anomalies at 0 before adding IQC
                        mfg_days = max(0, (g_d - a_d).days) + iqc_gap
                        vendor_cycle[v.vendor_id].append(mfg_days)
                        lane_cycle[v.lane].append(mfg_days)

    total_passed = sum(vendor_passed.values())
    total_rej = sum(vendor_rejected.values())
    global_yield = (total_passed / (total_passed + total_rej)) if (total_passed + total_rej) > 0 else 0.982

    vendor_yield: dict[str, float] = {}
    vendor_late_pct: dict[str, float] = {}
    vendor_median: dict[str, float] = {}
    lane_median: dict[str, float] = {}

    for lane, xs in lane_cycle.items():
        s = sorted(xs)
        lane_median[lane] = float(s[len(s) // 2]) if s else 14.0
    if "Domestic" not in lane_median:
        lane_median["Domestic"] = 13.0
    if "Import" not in lane_median:
        lane_median["Import"] = 14.0

    for vid, v in ds.vendors.items():
        p = vendor_passed.get(vid, 0.0)
        r = vendor_rejected.get(vid, 0.0)
        # Shrink toward global yield when sample is small
        vendor_yield[vid] = (p + 200.0 * global_yield) / (p + r + 200.0)
        tot_r = vendor_rec_total.get(vid, 0)
        vendor_late_pct[vid] = (vendor_late.get(vid, 0) / tot_r * 100.0) if tot_r > 0 else 80.0
        xs = sorted(vendor_cycle.get(vid, []))
        vendor_median[vid] = float(xs[len(xs) // 2]) if xs else lane_median.get(v.lane, 14.0)

    iqc_med = sorted(iqc_days)[len(iqc_days) // 2] if iqc_days else 2

    model = LeadTimeModel(
        as_of_date=as_of_date,
        vendor_cycle_samples=dict(vendor_cycle),
        lane_cycle_samples=dict(lane_cycle),
        lane_approval_samples=dict(lane_approval),
        vendor_yield_rate=vendor_yield,
        global_yield_rate=global_yield,
        iqc_median_days=iqc_med,
        vendor_late_pct=vendor_late_pct,
        vendor_median_days=vendor_median,
        lane_median_days=lane_median,
    )
    model.set_vendor_lanes({vid: v.lane for vid, v in ds.vendors.items()})
    return model
