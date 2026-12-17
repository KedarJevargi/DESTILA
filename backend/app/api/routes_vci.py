from __future__ import annotations

from fastapi import APIRouter, Depends, Query

from app.api.deps import get_dataset
from app.engine.dataset import FactoryDataset
from app.engine.vci import query_value_chain_inbox

router = APIRouter(prefix="/api", tags=["value-chain-inbox"])


@router.get("/inbox")
def get_value_chain_inbox(
    stage: str | None = Query(None),
    owner: str | None = Query(None),
    severity: str | None = Query(None),
    customer: str | None = Query(None),
    vendor: str | None = Query(None),
    month: str | None = Query(None),
    search: str | None = Query(None),
    hide_cancelled: bool = Query(False),
    hide_false_shorts: bool = Query(False),
    ds: FactoryDataset = Depends(get_dataset),
):
    return query_value_chain_inbox(
        ds,
        stage=stage,
        owner=owner,
        severity=severity,
        customer=customer,
        vendor=vendor,
        month=month,
        search=search,
        hide_cancelled=hide_cancelled,
        hide_false_shorts=hide_false_shorts,
    )
