from __future__ import annotations

from functools import lru_cache

from fastapi import Depends
from sqlalchemy.orm import Session

from app.db.session import SessionLocal, get_db
from app.engine.chase import ChaseAction, build_chase_list
from app.engine.dataset import FactoryDataset, load_dataset
from app.engine.scorer import ScoringResult, score_month


@lru_cache(maxsize=1)
def get_cached_dataset() -> FactoryDataset:
    with SessionLocal() as db:
        return load_dataset(db)


def reset_dataset_cache() -> None:
    get_cached_dataset.cache_clear()
    _cached_score_month.cache_clear()
    _cached_chase_list.cache_clear()


@lru_cache(maxsize=64)
def _cached_score_month(
    as_of_date: str,
    month: str,
    horizon: str,
    include_cancelled: bool,
    reconcile_missing_snapshots: bool,
    naive_mode: bool,
) -> ScoringResult:
    ds = get_cached_dataset()
    return score_month(
        ds,
        as_of_date=as_of_date,
        month=month,
        horizon=horizon,
        include_cancelled=include_cancelled,
        reconcile_missing_snapshots=reconcile_missing_snapshots,
        naive_mode=naive_mode,
    )


@lru_cache(maxsize=32)
def _cached_chase_list(
    as_of_date: str,
    month: str,
    horizon: str,
    include_cancelled: bool,
    reconcile_missing_snapshots: bool,
) -> list[ChaseAction]:
    ds = get_cached_dataset()
    res = _cached_score_month(
        as_of_date, month, horizon, include_cancelled, reconcile_missing_snapshots, False
    )
    return build_chase_list(ds, res, compute_exact_unlock_top_n=25)


def get_dataset(db: Session = Depends(get_db)) -> FactoryDataset:
    # Support isolated test overrides when tests inject a custom DB session
    if db.bind is not SessionLocal.kw.get("bind"):
        return load_dataset(db)
    return get_cached_dataset()


def get_score_result(
    ds: FactoryDataset,
    *,
    as_of_date: str,
    month: str,
    horizon: str = "within_month",
    include_cancelled: bool = False,
    reconcile_missing_snapshots: bool = True,
    naive_mode: bool = False,
) -> ScoringResult:
    if ds is get_cached_dataset():
        return _cached_score_month(
            as_of_date, month, horizon, include_cancelled, reconcile_missing_snapshots, naive_mode
        )
    return score_month(
        ds,
        as_of_date=as_of_date,
        month=month,
        horizon=horizon,
        include_cancelled=include_cancelled,
        reconcile_missing_snapshots=reconcile_missing_snapshots,
        naive_mode=naive_mode,
    )


def get_chase_actions(
    ds: FactoryDataset,
    res: ScoringResult,
) -> list[ChaseAction]:
    if ds is get_cached_dataset() and res.model_mode == "calibrated_v2":
        return _cached_chase_list(
            res.as_of_date,
            res.month,
            res.horizon,
            res.include_cancelled,
            res.reconcile_missing_snapshots,
        )
    return build_chase_list(ds, res, compute_exact_unlock_top_n=25)
