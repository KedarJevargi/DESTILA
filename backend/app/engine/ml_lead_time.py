from __future__ import annotations

import math
import warnings
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, timedelta

import numpy as np
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

from app.engine.dataset import FactoryDataset, parse_date
from app.engine.lead_time import LeadTimeModel, fit_lead_time_model

FEATURE_NAMES = [
    "horizon_days",
    "is_approved",
    "age_since_approved",
    "age_ratio_to_vendor_med",
    "is_import",
    "sibling_received_pct",
    "self_partial_received_pct",
    "has_pending_iqc",
    "vendor_med_cycle",
    "vendor_open_backlog",
    "vendor_rej_rate",
    "buyer_med_approval_lag",
    "log_qty",
    "promised_pre_app",
]

FEATURE_LABELS = {
    "horizon_days": "Days remaining in target window",
    "is_approved": "PO approval status",
    "age_since_approved": "PO age since approval",
    "age_ratio_to_vendor_med": "Age vs vendor median lead time",
    "is_import": "Import vs Domestic lane",
    "sibling_received_pct": "Sibling PO line delivery progress",
    "self_partial_received_pct": "Partial receipt already booked",
    "has_pending_iqc": "Receipt already in IQC queue",
    "vendor_med_cycle": "Vendor historical cycle time",
    "vendor_open_backlog": "Vendor active open PO congestion",
    "vendor_rej_rate": "Vendor historical IQC rejection rate",
    "buyer_med_approval_lag": "Buyer historical approval speed",
    "log_qty": "Order line quantity scale",
    "promised_pre_app": "Promised date predates approval",
}


@dataclass
class FeatureDriver:
    feature: str
    label: str
    value_display: str
    impact_pct: float


@dataclass
class MLModelMetrics:
    training_samples: int
    positive_rate: float
    train_brier: float
    available: bool
    feature_importances: list[dict]


class MLPOArrivalModel:
    """Zero-leakage regularized HGB + Logistic survival model predicting P(PO clears IQC <= target_date)."""

    def __init__(
        self,
        *,
        as_of_date: str,
        ds: FactoryDataset,
        lt: LeadTimeModel,
        hgb: HistGradientBoostingClassifier | None,
        logreg: Pipeline | None,
        medians: np.ndarray,
        metrics: MLModelMetrics,
        vendor_backlog_at_t: dict[str, int],
        buyer_lag_at_t: dict[str, float],
    ) -> None:
        self.as_of_date = as_of_date
        self.ds = ds
        self.lt = lt
        self.hgb = hgb
        self.logreg = logreg
        self.medians = medians
        self.metrics = metrics
        self.vendor_backlog_at_t = vendor_backlog_at_t
        self.buyer_lag_at_t = buyer_lag_at_t
        self._cache: dict[tuple[str, str], tuple[float, str]] = {}

    def _build_features_at_t(
        self,
        *,
        po_id: str,
        po_line_id: str,
        snap_d: date,
        horizon_days: int,
        vendor_med_cycle: float,
        vendor_backlog: int,
        vendor_rej_rate: float,
        buyer_lag: float,
    ) -> tuple[np.ndarray, dict[str, str]]:
        po = self.ds.purchase_orders[po_id]
        ln = self.ds.po_lines_by_id[po_line_id]
        vendor = self.ds.vendors[po.vendor_id]
        snap_str = snap_d.isoformat()

        is_app = 1.0 if (po.approved_at and po.approved_at[:10] < snap_str) else 0.0
        age_app = max(0, (snap_d - parse_date(po.approved_at)).days) if (is_app and po.approved_at) else 0
        age_ratio = float(age_app) / max(3.0, vendor_med_cycle) if is_app else 0.0
        is_import = 1.0 if vendor.lane == "Import" else 0.0

        siblings = [s for s in self.ds.po_lines_by_po.get(po_id, []) if s.po_line_id != po_line_id]
        sib_rec_ratios = [
            min(1.0, sum(r.qty for r in self.ds.receipts_by_pol.get(s.po_line_id, []) if r.grn_date < snap_str) / s.qty)
            if s.qty > 0
            else 0.0
            for s in siblings
        ]
        sib_pct = float(sum(sib_rec_ratios) / len(sib_rec_ratios)) if sib_rec_ratios else 0.0

        self_rec = 0.0
        has_pend_iqc = 0.0
        for r in self.ds.receipts_by_pol.get(po_line_id, []):
            if r.grn_date < snap_str:
                self_rec += r.qty
                qc = self.ds.qc_by_receipt.get(r.receipt_id)
                if not qc or qc.checked_at[:10] >= snap_str:
                    has_pend_iqc = 1.0
        self_pct = min(1.0, self_rec / ln.qty) if ln.qty > 0 else 0.0
        open_q = max(0.0, ln.qty - self_rec)
        prom_pre_app = 1.0 if (is_app and po.approved_at and ln.promised_date < po.approved_at[:10]) else 0.0

        vec = np.array(
            [
                float(max(0, min(60, horizon_days))),
                is_app,
                float(age_app),
                min(6.0, age_ratio),
                is_import,
                sib_pct,
                self_pct,
                has_pend_iqc,
                float(vendor_med_cycle),
                float(vendor_backlog),
                float(vendor_rej_rate),
                float(buyer_lag),
                math.log1p(open_q),
                prom_pre_app,
            ],
            dtype=float,
        )
        disp = {
            "horizon_days": f"{horizon_days}d",
            "is_approved": "Approved" if is_app else "Draft (unapproved)",
            "age_since_approved": f"{age_app}d" if is_app else "Not approved",
            "age_ratio_to_vendor_med": f"{age_ratio:.2f}x",
            "is_import": vendor.lane,
            "sibling_received_pct": f"{sib_pct*100:.0f}%",
            "self_partial_received_pct": f"{self_pct*100:.0f}%",
            "has_pending_iqc": "Yes" if has_pend_iqc else "No",
            "vendor_med_cycle": f"{vendor_med_cycle:.1f}d",
            "vendor_open_backlog": f"{vendor_backlog} open lines",
            "vendor_rej_rate": f"{vendor_rej_rate*100:.1f}%",
            "buyer_med_approval_lag": f"{buyer_lag:.1f}d",
            "log_qty": f"{open_q:.0f} pcs",
            "promised_pre_app": "Yes" if prom_pre_app else "No",
        }
        return vec, disp

    def _predict_vec(self, x_row: np.ndarray) -> float:
        if not self.metrics.available or self.hgb is None or self.logreg is None:
            return 0.5
        X = x_row.reshape(1, -1)
        p_hgb = float(self.hgb.predict_proba(X)[0, 1])
        p_lr = float(self.logreg.predict_proba(X)[0, 1])
        return min(0.97, max(0.02, 0.65 * p_hgb + 0.35 * p_lr))

    def estimate_po_line_prob(self, po_line_id: str, target_date: str) -> tuple[float, str]:
        """Predict P(clears IQC <= target_date) and expected ETA date string."""
        ck = (po_line_id, target_date)
        if ck in self._cache:
            return self._cache[ck]

        ln = self.ds.po_lines_by_id[po_line_id]
        po = self.ds.purchase_orders[ln.po_id]
        as_of_d = parse_date(self.as_of_date)
        target_d = parse_date(target_date)
        days_left = (target_d - as_of_d).days

        is_app = bool(po.approved_at and po.approved_at[:10] < self.as_of_date)
        app_date = po.approved_at[:10] if is_app and po.approved_at else None
        p_emp, eta_str = self.lt.estimate_open_po_prob(
            vendor_id=po.vendor_id,
            is_approved=is_app,
            created_date=po.created_at[:10],
            approved_date=app_date,
            target_date=target_date,
            promised_date=ln.promised_date,
            naive_mode=False,
        )

        if days_left <= 0:
            self._cache[ck] = (0.0, eta_str)
            return (0.0, eta_str)

        if not self.metrics.available:
            self._cache[ck] = (p_emp, eta_str)
            return (p_emp, eta_str)

        v_med = self.lt.vendor_median_days.get(po.vendor_id, 14.0)
        v_rej = 1.0 - self.lt.vendor_yield_rate.get(po.vendor_id, self.lt.global_yield_rate)
        v_back = self.vendor_backlog_at_t.get(po.vendor_id, 1)
        b_lag = self.buyer_lag_at_t.get(po.buyer_id, 2.0)

        vec, _ = self._build_features_at_t(
            po_id=po.po_id,
            po_line_id=po_line_id,
            snap_d=as_of_d,
            horizon_days=days_left,
            vendor_med_cycle=v_med,
            vendor_backlog=v_back,
            vendor_rej_rate=v_rej,
            buyer_lag=b_lag,
        )
        p_ml = self._predict_vec(vec)
        # Blend ML survival (cross-feature interactions) with empirical < T survival CDF (recency anchor)
        p_out = min(0.97, max(0.02, 0.50 * p_ml + 0.50 * p_emp))
        self._cache[ck] = (p_out, eta_str)
        return (p_out, eta_str)

    def explain_po_line(self, po_line_id: str, target_date: str) -> tuple[float, list[FeatureDriver]]:
        """Return predicted probability and top feature drivers relative to neutral median baseline."""
        ln = self.ds.po_lines_by_id[po_line_id]
        po = self.ds.purchase_orders[ln.po_id]
        as_of_d = parse_date(self.as_of_date)
        days_left = max(1, (parse_date(target_date) - as_of_d).days)
        p_final, _ = self.estimate_po_line_prob(po_line_id, target_date)

        if not self.metrics.available:
            return (p_final, [])

        v_med = self.lt.vendor_median_days.get(po.vendor_id, 14.0)
        v_rej = 1.0 - self.lt.vendor_yield_rate.get(po.vendor_id, self.lt.global_yield_rate)
        v_back = self.vendor_backlog_at_t.get(po.vendor_id, 1)
        b_lag = self.buyer_lag_at_t.get(po.buyer_id, 2.0)

        vec, disp = self._build_features_at_t(
            po_id=po.po_id,
            po_line_id=po_line_id,
            snap_d=as_of_d,
            horizon_days=days_left,
            vendor_med_cycle=v_med,
            vendor_backlog=v_back,
            vendor_rej_rate=v_rej,
            buyer_lag=b_lag,
        )
        p_full = self._predict_vec(vec)

        drivers: list[FeatureDriver] = []
        for idx, fname in enumerate(FEATURE_NAMES):
            if fname == "horizon_days":
                continue
            perturbed = vec.copy()
            perturbed[idx] = self.medians[idx]
            p_base = self._predict_vec(perturbed)
            diff_pp = round((p_full - p_base) * 100.0, 1)
            if abs(diff_pp) >= 0.4:
                drivers.append(
                    FeatureDriver(
                        feature=fname,
                        label=FEATURE_LABELS[fname],
                        value_display=disp[fname],
                        impact_pct=diff_pp,
                    )
                )
        drivers.sort(key=lambda d: -abs(d.impact_pct))
        return (p_final, drivers[:4])


_MODEL_CACHE: dict[tuple[int, str], MLPOArrivalModel] = {}


def clear_ml_cache() -> None:
    _MODEL_CACHE.clear()


def fit_ml_arrival_model(
    ds: FactoryDataset,
    as_of_date: str,
    lt: LeadTimeModel | None = None,
) -> MLPOArrivalModel:
    """Fast vectorized leak-free ML PO arrival model trained strictly on snapshots closing < `as_of_date`."""
    ck = (id(ds), as_of_date)
    if ck in _MODEL_CACHE:
        return _MODEL_CACHE[ck]

    lt_model = lt or fit_lead_time_model(ds, as_of_date)
    as_of_d = parse_date(as_of_date)

    # Precompute compact per-PO-line chronological metadata once (sub-second training)
    pol_meta: list[dict] = []
    vendor_backlog_at_t: dict[str, int] = defaultdict(int)
    buyer_lags: dict[str, list[int]] = defaultdict(list)

    for po in ds.purchase_orders.values():
        if po.approved_at and po.approved_at[:10] < as_of_date:
            buyer_lags[po.buyer_id].append(max(0, (parse_date(po.approved_at) - parse_date(po.created_at)).days))

    # Map po_id -> list of (po_line_id, qty, sorted_receipts[(grn_d, qc_d, qty, passed, rej)])
    po_lines_pre: dict[str, list[tuple[str, float, list[tuple[date, date | None, float, float, float]]]]] = defaultdict(list)
    for ln in ds.po_lines:
        recs = []
        for r in ds.receipts_by_pol.get(ln.po_line_id, []):
            qc = ds.qc_by_receipt.get(r.receipt_id)
            recs.append(
                (
                    parse_date(r.grn_date),
                    parse_date(qc.checked_at) if qc else None,
                    r.qty,
                    qc.qty_passed if qc else 0.0,
                    qc.qty_rejected if qc else 0.0,
                )
            )
        recs.sort(key=lambda x: x[0])
        po_lines_pre[ln.po_id].append((ln.po_line_id, ln.qty, recs))

        po = ds.purchase_orders[ln.po_id]
        if po.created_at[:10] < as_of_date:
            rec_pre = sum(x[2] for x in recs if x[0] < as_of_d)
            if rec_pre < 0.95 * ln.qty:
                vendor_backlog_at_t[po.vendor_id] += 1

    buyer_lag_at_t = {
        bid: (float(sorted(xs)[len(xs) // 2]) if xs else 2.0)
        for bid, xs in buyer_lags.items()
    }

    for po in ds.purchase_orders.values():
        c_d = parse_date(po.created_at)
        if c_d >= as_of_d:
            continue
        a_d = parse_date(po.approved_at) if po.approved_at else None
        is_import = 1.0 if ds.vendors[po.vendor_id].lane == "Import" else 0.0
        for lid, lqty, recs in po_lines_pre[po.po_id]:
            ln_obj = ds.po_lines_by_id[lid]
            prom_d = parse_date(ln_obj.promised_date)
            passed_tot = sum(x[3] for x in recs)
            qc_dates = [x[1] for x in recs if x[1] is not None]
            comp_d = max(qc_dates) if (passed_tot >= 0.90 * lqty and qc_dates) else None
            pol_meta.append(
                {
                    "po_id": po.po_id,
                    "po_line_id": lid,
                    "vendor_id": po.vendor_id,
                    "buyer_id": po.buyer_id,
                    "created_d": c_d,
                    "approved_d": a_d,
                    "is_import": is_import,
                    "qty": lqty,
                    "log_qty": math.log1p(lqty),
                    "promised_pre_app": 1.0 if (a_d and prom_d < a_d) else 0.0,
                    "recs": recs,
                    "comp_d": comp_d,
                }
            )

    # Bi-weekly / weekly snapshots up to as_of_d - 8d
    start_snap = date(2026, 8, 3)
    horizons = [7, 14, 21, 30]
    X_rows: list[np.ndarray] = []
    y_rows: list[int] = []

    cur_snap = start_snap
    while cur_snap <= as_of_d - timedelta(days=8):
        v_cycles: dict[str, list[int]] = defaultdict(list)
        v_pass: dict[str, float] = defaultdict(float)
        v_rej: dict[str, float] = defaultdict(float)
        v_open: dict[str, int] = defaultdict(int)
        b_lags_s: dict[str, list[int]] = defaultdict(list)
        po_line_rec_pct_s: dict[str, dict[str, float]] = defaultdict(dict)

        for m in pol_meta:
            if m["created_d"] >= cur_snap:
                continue
            app_d = m["approved_d"] if (m["approved_d"] and m["approved_d"] < cur_snap) else None
            if app_d:
                b_lags_s[m["buyer_id"]].append(max(0, (app_d - m["created_d"]).days))
            rec_pre = 0.0
            for g_d, q_d, rq, rp, rr in m["recs"]:
                if g_d < cur_snap:
                    rec_pre += rq
                    if q_d and q_d < cur_snap:
                        v_pass[m["vendor_id"]] += rp
                        v_rej[m["vendor_id"]] += rr
                        if app_d:
                            v_cycles[m["vendor_id"]].append(max(0, (g_d - app_d).days) + max(0, (q_d - g_d).days))
            pct = min(1.0, rec_pre / m["qty"]) if m["qty"] > 0 else 0.0
            po_line_rec_pct_s[m["po_id"]][m["po_line_id"]] = pct
            if rec_pre < 0.95 * m["qty"]:
                v_open[m["vendor_id"]] += 1

        v_med_map: dict[str, float] = {}
        v_rr_map: dict[str, float] = {}
        for vid, v in ds.vendors.items():
            vc = sorted(v_cycles.get(vid, []))
            v_med_map[vid] = float(vc[len(vc) // 2]) if vc else (12.0 if v.lane == "Domestic" else 14.0)
            vp, vr = v_pass.get(vid, 0.0), v_rej.get(vid, 0.0)
            v_rr_map[vid] = (vr + 3.0) / (vp + vr + 160.0)
        b_med_map = {
            bid: (float(sorted(xs)[len(xs) // 2]) if xs else 2.0) for bid, xs in b_lags_s.items()
        }

        for m in pol_meta:
            if m["created_d"] >= cur_snap:
                continue
            if m["comp_d"] and m["comp_d"] < cur_snap:
                continue
            app_d = m["approved_d"] if (m["approved_d"] and m["approved_d"] < cur_snap) else None
            is_app = 1.0 if app_d else 0.0
            age_app = max(0, (cur_snap - app_d).days) if app_d else 0
            v_med = v_med_map[m["vendor_id"]]
            age_ratio = min(6.0, float(age_app) / max(3.0, v_med)) if is_app else 0.0

            sib_map = po_line_rec_pct_s[m["po_id"]]
            sib_vals = [v for k, v in sib_map.items() if k != m["po_line_id"]]
            sib_pct = float(sum(sib_vals) / len(sib_vals)) if sib_vals else 0.0
            self_pct = sib_map.get(m["po_line_id"], 0.0)
            has_iqc = 1.0 if any(g_d < cur_snap and (q_d is None or q_d >= cur_snap) for g_d, q_d, *_ in m["recs"]) else 0.0

            base_vec = [
                0.0,
                is_app,
                float(age_app),
                age_ratio,
                m["is_import"],
                sib_pct,
                self_pct,
                has_iqc,
                v_med,
                float(v_open.get(m["vendor_id"], 1)),
                v_rr_map[m["vendor_id"]],
                b_med_map.get(m["buyer_id"], 2.0),
                m["log_qty"],
                m["promised_pre_app"] if is_app else 0.0,
            ]

            for h in horizons:
                outcome_d = cur_snap + timedelta(days=h)
                if outcome_d >= as_of_d:
                    continue
                label = 1 if (m["comp_d"] is not None and m["comp_d"] <= outcome_d) else 0
                row = list(base_vec)
                row[0] = float(h)
                X_rows.append(np.array(row, dtype=float))
                y_rows.append(label)

        cur_snap += timedelta(days=7)

    if len(X_rows) < 60 or len(set(y_rows)) < 2:
        model = MLPOArrivalModel(
            as_of_date=as_of_date,
            ds=ds,
            lt=lt_model,
            hgb=None,
            logreg=None,
            medians=np.zeros(len(FEATURE_NAMES)),
            metrics=MLModelMetrics(len(X_rows), 0.0, 0.0, False, []),
            vendor_backlog_at_t=vendor_backlog_at_t,
            buyer_lag_at_t=buyer_lag_at_t,
        )
        _MODEL_CACHE[ck] = model
        return model

    X = np.vstack(X_rows)
    y = np.asarray(y_rows, dtype=int)
    medians = np.median(X, axis=0)

    hgb = HistGradientBoostingClassifier(
        max_depth=3,
        learning_rate=0.06,
        max_iter=90,
        min_samples_leaf=25,
        l2_regularization=3.0,
        random_state=42,
    )
    hgb.fit(X, y)

    with warnings.catch_warnings():
        warnings.simplefilter("ignore", FutureWarning)
        logreg = Pipeline(
            [
                ("scaler", StandardScaler()),
                ("clf", LogisticRegression(C=0.4, max_iter=500, random_state=42)),
            ]
        )
        logreg.fit(X, y)

    probs = 0.65 * hgb.predict_proba(X)[:, 1] + 0.35 * logreg.predict_proba(X)[:, 1]
    brier = float(np.mean((probs - y) ** 2))

    coefs = np.abs(logreg.named_steps["clf"].coef_[0])
    coef_sum = float(np.sum(coefs)) or 1.0
    feat_imp = sorted(
        [
            {
                "feature": FEATURE_NAMES[i],
                "label": FEATURE_LABELS[FEATURE_NAMES[i]],
                "weight_pct": round(float(coefs[i] / coef_sum * 100.0), 1),
            }
            for i in range(len(FEATURE_NAMES))
        ],
        key=lambda r: -r["weight_pct"],
    )[:6]

    metrics = MLModelMetrics(
        training_samples=len(X_rows),
        positive_rate=round(float(np.mean(y)), 3),
        train_brier=round(brier, 4),
        available=True,
        feature_importances=feat_imp,
    )
    model = MLPOArrivalModel(
        as_of_date=as_of_date,
        ds=ds,
        lt=lt_model,
        hgb=hgb,
        logreg=logreg,
        medians=medians,
        metrics=metrics,
        vendor_backlog_at_t=vendor_backlog_at_t,
        buyer_lag_at_t=buyer_lag_at_t,
    )
    _MODEL_CACHE[ck] = model
    return model
