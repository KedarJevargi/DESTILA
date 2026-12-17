from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.api.deps import get_dataset
from app.api.routes_backtest import router as backtest_router
from app.api.routes_quality import router as quality_router
from app.api.routes_score import router as score_router
from app.api.routes_vci import router as vci_router
from app.config import settings
from app.db.ingest import init_and_ingest
from app.db.session import engine
from app.engine.dataset import FactoryDataset
from app.schemas.api import HealthResponse


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Ensure database schema and CSVs are ingested automatically on fresh start
    init_and_ingest(force=False)
    yield


app = FastAPI(
    title="Destila Plan Readiness API",
    version="1.0.0",
    description="Factory Plan Readiness Score, Chase List, What-If Simulator, Back-test, and Value Chain Inbox.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(score_router)
app.include_router(backtest_router)
app.include_router(quality_router)
app.include_router(vci_router)


@app.get("/api/health", response_model=HealthResponse)
def health(ds: FactoryDataset = Depends(get_dataset)):
    months = sorted({pl.build_date[:7] for pl in ds.plan_lines})
    return HealthResponse(
        status="ok",
        database_dialect=engine.dialect.name,
        default_as_of_date=settings.default_as_of_date,
        available_months=months,
        counts={
            "customers": len(ds.customers),
            "vendors": len(ds.vendors),
            "products": len(ds.products),
            "sales_orders": len(ds.sales_orders),
            "plan_lines": len(ds.plan_lines),
            "purchase_orders": len(ds.purchase_orders),
            "purchase_order_lines": len(ds.po_lines),
            "receipts": len(ds.receipts),
            "quality_checks": len(ds.qc_by_receipt),
            "value_chain_inbox": len(ds.vci_items),
            "data_quality_issues": len(ds.dq_issues),
        },
    )


# Optional static frontend hosting for local ./run.sh without separate Vite server
if settings.serve_static_dir:
    static_root = Path(settings.serve_static_dir)
    if static_root.exists():
        assets_dir = static_root / "assets"
        if assets_dir.exists():
            app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

        @app.get("/{full_path:path}")
        def spa_fallback(full_path: str):
            target = static_root / full_path
            if full_path and target.is_file():
                return FileResponse(target)
            return FileResponse(static_root / "index.html")
