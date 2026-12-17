# AI Usage Log (`04_AI_USAGE.md`)

## Tools Used
- **Antigravity (Gemini 4 Hydrogen)** inside the workspace IDE: used for upfront dataset profiling, architecture planning, backend FastAPI + scoring engine scaffolding, pytest verification suite, React/TypeScript UI generation, and documentation drafting.

## My 3–5 Most Important Prompts (Summary / Exact Prompts)
1. **Prompt 1 — Data-grounded implementation planning**:
   > *"Generate a detailed plan to implement this completely @[/Users/kedarjevargi/Downloads/Destila_FullStack_Takehome]"*
   - *Outcome*: Generated comprehensive data profiling scripts before designing a single line of code, uncovering 11 concrete data anomalies (`RM-MTB-75`/`RM-ICH-0001`/`RM-BKP-60` missing from snapshots, `SO-113` cancelled on plan, `SO-128 / CH-60-BB` missing price, 5 duplicate `po_line_id`s, `2,900` Oct spillover in Nov actuals, 4.3% same-truck rate on multi-line POs).
2. **Prompt 2 — Zero-leakage point-in-time engine & empirical hypothesis tests**:
   > Empirical testing of PO age buckets (`0–14d` vs `15d+`), draft PO arrival rates (`52.1%`), and Kanban free-stock behavior before finalizing `lead_time.py` and `scorer.py`.
   - *Outcome*: Verified `v2` calibrated November back-test (`55.3%` vs `54.0%` actual) vs `v1` naive (`71.2%`).
3. **Prompt 3 — Full-stack FastAPI + React/TypeScript UI + Bonus Value Chain Inbox**:
   > End-to-end build of `Month Command`, `Drill-Down`, `Chase List`, `What-If`, `Back-test`, `Data Health`, and dual-mode CEO/Buyer `Value Chain Inbox`.

## Times the AI / Initial Logic Was Wrong, and How We Caught It
1. **Kanban Screw Starvation Bug (`378` vs `5,102` stock-ready units)**:
   - *What happened*: The first iteration of the FIFO allocator treated `free_stock` (`inventory_snapshots` rows with empty `so_id`, e.g., `RM-SCR-0408` = 37,860 screws) as a static non-replenished cap for the entire month. Because each unit uses 8–16 screws, the allocator drained screws to `0` by Nov 6 and falsely dropped November's predicted readiness to `28.8%` (and January's `v1` to `0.0%`).
   - *How it was caught*: Cross-checking `(so_id, fg_code)` stock capacity (`5,272` units) against line-level `stock_kit` (`378` units) immediately flagged `RM-SCR-0408`, and inspecting all 12 snapshots proved all 10 blank-`so_id` RMs oscillate between `20,070` and `59,472` via continuous Kanban replenishment with 0 POs and 0 Value Chain Inbox blockers.
2. **Multi-Line PO Unlock Over-Counting in Chase List**:
   - *What happened*: Initially, Chase actions passed `po_id` (`PO-4827`) into `mark_po_arrived`, causing single-RM unlock (`₹46.0L`) to exceed the exposed value of that RM (`₹29.3L`) because `PO-4827` carried multiple RM lines.
   - *How it was caught*: Inspecting top Chase outputs revealed `standalone_unlock > exposed_value`; fixed by targeting `po_line_id` (`primary_po_line_id`) for single-RM chase presets.
3. **Test Expectation on `2026-11-01` Actuals**:
   - *What happened*: `test_nov1_cutoff_has_zero_future_leakage` initially asserted `actual_built_in_month_pre_t == {}`, overlooking that October actuals (`2026-10`) legitimately occurred before `2026-11-01`. Updated the assertion to strictly enforce `month < "2026-11"` and `build_date < "2026-11-01"`.

## Roughly How Much Was AI-Written vs Reviewed / Directed / Edited by Me
- Architecture, empirical hypothesis testing, calibration review, and acceptance verification directed step-by-step; ~80% boilerplate/implementation generated via Antigravity under strict verification gates (`pytest`, empirical back-test checks, build checks, and live UI QA).

## What I Would Prompt Differently Next Time
- Run a schema + cross-table reconciliation script in the very first step (before writing any allocator code) specifically checking Kanban free-stock replenishment behavior and multi-line POs so those domain invariants are encoded upfront.
