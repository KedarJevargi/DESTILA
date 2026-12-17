import type {
  BacktestResponse,
  ChaseListResponse,
  DataQualityIssue,
  HealthResponse,
  MonthScoreResponse,
  PODetailResponse,
  PlanLine,
  VCIResponse,
  WhatIfOptionsResponse,
  WhatIfRequest,
  WhatIfResponse,
} from "../types";

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`HTTP ${res.status}: ${text}`);
  }
  return res.json() as Promise<T>;
}

function qs(params: Record<string, string | boolean | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") {
      sp.set(k, String(v));
    }
  }
  return sp.toString();
}

export const api = {
  health: () => fetchJson<HealthResponse>("/api/health"),

  monthScore: (params: {
    as_of_date: string;
    month: string;
    horizon: string;
    include_cancelled: boolean;
    reconcile_missing_snapshots: boolean;
    use_ml?: boolean;
  }) => fetchJson<MonthScoreResponse>(`/api/score/month?${qs(params)}`),

  scoredLines: (params: {
    as_of_date: string;
    month: string;
    horizon: string;
    include_cancelled: boolean;
    reconcile_missing_snapshots: boolean;
    use_ml?: boolean;
    build_date?: string;
    so_id?: string;
    fg_code?: string;
  }) => fetchJson<PlanLine[]>(`/api/score/lines?${qs(params)}`),

  poDetail: (poId: string, asOfDate: string, targetDate?: string) =>
    fetchJson<PODetailResponse>(
      `/api/score/po/${encodeURIComponent(poId)}?${qs({ as_of_date: asOfDate, target_date: targetDate })}`
    ),

  chaseList: (params: {
    as_of_date: string;
    month: string;
    horizon: string;
    include_cancelled: boolean;
    reconcile_missing_snapshots: boolean;
    use_ml?: boolean;
    owner?: string;
    stage?: string;
  }) => fetchJson<ChaseListResponse>(`/api/chase?${qs(params)}`),

  whatIfOptions: (asOfDate: string, month: string) =>
    fetchJson<WhatIfOptionsResponse>(`/api/what-if/options?${qs({ as_of_date: asOfDate, month })}`),

  simulateWhatIf: (payload: WhatIfRequest) =>
    fetchJson<WhatIfResponse>("/api/what-if", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  backtest: (params: { as_of_date: string; month: string; actual_cutoff_date?: string }) =>
    fetchJson<BacktestResponse>(`/api/backtest?${qs(params)}`),

  dataQuality: () => fetchJson<DataQualityIssue[]>("/api/data-quality"),

  inbox: (params: {
    stage?: string;
    owner?: string;
    severity?: string;
    customer?: string;
    vendor?: string;
    month?: string;
    search?: string;
    hide_cancelled?: boolean;
    hide_false_shorts?: boolean;
  }) => fetchJson<VCIResponse>(`/api/inbox?${qs(params)}`),
};

export function fmtINR(val: number | null | undefined): string {
  if (val === null || val === undefined) return "Unpriced";
  const abs = Math.abs(val);
  const sign = val < 0 ? "-" : "";
  if (abs >= 1e7) return `${sign}₹${(abs / 1e7).toFixed(2)} Cr`;
  if (abs >= 1e5) return `${sign}₹${(abs / 1e5).toFixed(1)} L`;
  return `${sign}₹${Math.round(abs).toLocaleString("en-IN")}`;
}

export function fmtNum(val: number | null | undefined, digits = 0): string {
  if (val === null || val === undefined) return "—";
  return val.toLocaleString("en-IN", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function fmtPct(val: number | null | undefined): string {
  if (val === null || val === undefined) return "—";
  return `${val.toFixed(1)}%`;
}

export function monthLabel(m: string): string {
  const map: Record<string, string> = {
    "2026-10": "Oct 2026",
    "2026-11": "Nov 2026",
    "2026-12": "Dec 2026",
    "2027-01": "Jan 2027 (Draft)",
  };
  return map[m] ?? m;
}

export function downloadCsv(filename: string, headers: string[], rows: (string | number | null | undefined)[][]): void {
  const esc = (v: string | number | null | undefined) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [headers.map(esc).join(","), ...rows.map((r) => r.map(esc).join(","))].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
