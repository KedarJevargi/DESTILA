from __future__ import annotations

from app.engine.scorer import WhatIfOverrides
from app.engine.simulator import run_what_if


def test_marking_po_arrived_improves_or_preserves_readiness(dataset):
    diff = run_what_if(
        dataset,
        as_of_date="2026-12-15",
        month="2026-12",
        overrides=WhatIfOverrides(mark_po_arrived={"PO-4804"}),
    )
    assert diff.delta_units > 0
    assert diff.delta_value_inr > 0
    assert diff.delta_var_inr < 0


def test_approving_pending_bom_unlocks_stage_transition(dataset):
    diff = run_what_if(
        dataset,
        as_of_date="2026-12-15",
        month="2027-01",
        overrides=WhatIfOverrides(approve_bom_fgs={"HB-4B-BR"}),
    )
    hb_lines = [l for l in diff.scenario.lines if l.fg_code == "HB-4B-BR"]
    assert all(l.bom_status == "approved" for l in hb_lines)
    # Even after BOM approval, missing POs keep primary stage at procurement rather than BOM gate
    assert any(l.primary_bottleneck_stage != "BOM not approved" for l in hb_lines)


def test_deferral_gaming_triggers_warning(dataset):
    dec_lines = [
        l for l in run_what_if(
            dataset, as_of_date="2026-12-15", month="2026-12", overrides=WhatIfOverrides()
        ).baseline.lines
        if l.at_risk_qty > 50 and l.readiness_pct < 20
    ]
    target = dec_lines[0]
    diff = run_what_if(
        dataset,
        as_of_date="2026-12-15",
        month="2026-12",
        overrides=WhatIfOverrides(defer_plan_lines={target.plan_line_id: "2027-01-15"}),
    )
    assert any("Deferral Gaming Alert" in w for w in diff.deferral_warnings)
    assert diff.delta_readiness_units_pct > 0  # percentage artificially ticks up when shrinking denominator
