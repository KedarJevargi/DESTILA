from __future__ import annotations

import json

from fastapi import APIRouter, Depends

from app.api.deps import get_dataset
from app.engine.dataset import FactoryDataset
from app.schemas.api import DataQualityIssueSchema

router = APIRouter(prefix="/api", tags=["data-quality"])


@router.get("/data-quality", response_model=list[DataQualityIssueSchema])
def list_data_quality_issues(ds: FactoryDataset = Depends(get_dataset)):
    return [
        DataQualityIssueSchema(
            id=iss.id,
            category=iss.category,
            title=iss.title,
            severity=iss.severity,
            table_name=iss.table_name,
            affected_count=iss.affected_count,
            summary=iss.summary,
            handling_rule=iss.handling_rule,
            examples=json.loads(iss.examples_json) if iss.examples_json else [],
        )
        for iss in ds.dq_issues
    ]
