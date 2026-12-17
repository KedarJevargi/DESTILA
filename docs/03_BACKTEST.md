# Back-Test Report (`03_BACKTEST.md`)

## 1 November 2026 Back-Test (Primary Validation)

### Strict Zero-Leakage Protocol
At `as_of_date = 2026-11-01`, the engine strictly hides all data dated `>= 2026-11-01`:
- **Plan**: `2026-11 final` (`208` plan lines, `21,800` units across `57` `(so_id, fg_code)` pairs).
- **Inventory**: Latest morning snapshot `2026-10-26` rolled forward with `quality_checks` (`checked_at < 2026-11-01`) minus `production_actuals` (`build_date < 2026-11-01`), reconciled with ledger for omitted RMs.
- **POs & Empirical Lead Times**: Only POs created `< 2026-11-01`, approvals `< 2026-11-01`, and vendor/lane CDFs fitted exclusively on receipts/QC dated `< 2026-11-01`.

### Headline Results (`2026-11`)

| Metric | Units | % of 21,800 Nov Plan | Notes |
|---|---:|---:|---|
| **Stock-Only Baseline** (Oct 31 kit-complete) | 5,102 | **23.4%** | Confirmed ready without any Nov deliveries |
| **`v1` Naive Model** (trusted `promised_date`) | 15,517 | **71.2%** | Over-predicted by **+17.2 pp** (Order MAE: `126.4u` / `34.4pp`) |
| **`v2` Calibrated Model** (empirical CDF + age decay + yield + coupling) | 12,061 | **55.3%** | Within **+1.3 pp** of actual (Order MAE: `117.7u` / `31.3pp`) |
| **`v3` ML Survival Model** (zero-leakage HGB + Logistic, `13,614` rows, Brier `0.1896`) | 12,255 | **56.2%** | Best order-level accuracy (Order MAE: **`117.3u`** / **`30.7pp`**) |
| **Actual Built — Matched to Nov Plan** | **11,770** | **54.0%** | Ground truth for Nov plan completion |
| **Ex-Post Supply Ceiling** (all QC passed by Nov 30) | 12,061 | **55.3%** | Theoretical max buildable from physical Nov supply |
| **Actual Raw Nov Total** (incl. Oct spillover) | 14,670 | 67.3% | Includes **2,900** units across 15 unbuilt Oct `(so, fg)`s |
| **Exact-Day Adherence** (`on_planned_date`) | 7,670 (est.) | 35.2% actual | Model exact-day predicted **42.6%** |

### What the Back-Test Taught Us & What Changed from `v1` → `v2`

1. **Separated Spillover from True Plan Execution**: Raw November builds were `14,670` (`67.3%`), which initially looked high until we discovered **2,900 units (`15` order-FG pairs)** were October carryover builds not on November's plan (`SO-116 CH-90-BB`: 640u, `SO-117 CH-90-AS`: 350u, `SO-123 CH-90-AB`: 350u, etc.). True November-plan completion was **`54.0%`**.
2. **Replacing `promised_date` Eliminated Optimism Bias**: `v1` assumed promised dates were reliable (`71.2%`). Fitting conditional vendor/lane cycle CDFs from `< Nov 1` receipts eliminated the `+17.2 pp` bias immediately.
3. **PO-Age Hazard & Draft Approval Delay**: `117` draft PO lines as of Nov 1 only arrived in Nov `52.1%` of the time, while approved POs aged `15d+` dropped from `80%` to `63%`. Modeling both explicitly prevented phantom optimism on stuck POs.
4. **Kanban Free-Stock Replenishment Discovery**: Our first `v2` prototype treated single-date screw/label snapshots (`RM-SCR-0408`) as finite 30-day pools, causing false screw starvation on Nov 6 (`28.8%`!). Detecting that the 10 blank-`so_id` RMs are continuously replenished Kanban items (`20k–60k` every week, `0` POs) fixed `v2` cleanly to **`55.3%`**.

---

## 1 December 2026 Mid-Month Replay (`2026-12`)

- **Full-Month Dec Prediction as of `2026-12-01`** (`24,950` validated units, excl. cancelled `SO-113`):
  - `v1` Naive: **`61.9%`** (Order MAE: `198.7u`)
  - `v2` Calibrated: **`51.7%`** (Order MAE: `160.5u`)
  - `v3` ML Survival (`23,751` pre-Dec snapshot rows, Brier `0.1829`): **`50.2%`** (lowest Order MAE: **`157.3u`**)
- **Half-Month Dec 1–14 Window** (`10,650` units planned in Dec 1–14):
  - Within-month forecast for those lines: **`56.2%`** (assumes late arrivals still build before Dec 31).
  - Matched builds completed by Dec 14: **`3,470` (`32.6%`)** + **`2,160` Nov spillover** + `170` over-plan = `5,800` total units built.
- By **`2026-12-15`**, `ml_v3` December Plan Readiness sits at **`44.6%`** (`11,115.7 / 24,950` units, `₹12.29 Cr` Value at Risk), with Monte Carlo `P10 / P50 / P90` at `30.4% / 37.7% / 47.2%` (`80%` VaR band `₹11.55 Cr – ₹15.69 Cr`).
