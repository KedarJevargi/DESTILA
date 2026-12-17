from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.api.deps import get_cached_dataset
from app.db.ingest import init_and_ingest
from app.engine.dataset import FactoryDataset
from app.main import app


@pytest.fixture(scope="session")
def dataset() -> FactoryDataset:
    init_and_ingest(force=False)
    return get_cached_dataset()


@pytest.fixture(scope="session")
def client() -> TestClient:
    init_and_ingest(force=False)
    with TestClient(app) as c:
        yield c
