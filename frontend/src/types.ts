export interface DateEntry {
  nav_date: string;
  announce_date: string;
  nav_per_unit: number;
  nav_total: number;
  synced_at: string;
}

export interface DatesResponse {
  dates: DateEntry[];
  latest_nav_date: string | null;
  last_synced_at: string | null;
  pending_nav_date?: string | null;
}

export interface FuturesPosition {
  code: string;
  name: string;
  contract_ym: string;
  qty: number;
  weight: number;
  amount: number;
  price: number;
}

export interface RiskSummary {
  total_short_call_lots: number;
  taifex_50k_limit: number;
  taifex_50k_limit_pct: number;
  official_option_weight: number;
  prospectus_delta_cap_pct: number;
  delta_cap_usage_pct: number;
  nominal_coverage_pct: number | null;
  official_implied_delta: number | null;
  inferred_weighted_strike: number | null;
  inferred_moneyness_pct: number | null;
  inferred_avg_delta: number | null;
  delta_gap?: number | null;
  low_confidence?: boolean;
  net_effective_exposure_pct: number;
}

export interface StressScenario {
  shock_pct: number;
  shocked_spot: number;
  est_call_delta: number;
  est_option_weight_pct: number;
  est_net_exposure_pct: number;
}

export interface TrendPoint {
  nav_date: string;
  announce_date: string;
  nav_total_billion: number;
  nav_per_unit: number;
  stock_weight: number;
  future_weight: number;
  option_weight: number;
  abs_option_weight: number;
  tx_long_lots: number;
  short_call_lots: number;
  taifex_50k_limit_pct: number;
  net_effective_exposure_pct: number;
}

export interface OverviewResponse {
  nav_date: string;
  prev_nav_date: string | null;
  announce_date: string;
  synced_at: string;
  official: {
    nav_total: number;
    nav_total_billion: number;
    nav_total_diff_billion: number | null;
    nav_per_unit: number;
    nav_per_unit_diff: number | null;
    units_outstanding: number;
    units_diff: number;
    stock_weight: number;
    stock_weight_diff: number | null;
    stock_count: number;
    future_weight: number;
    tx_long_lots: number;
    tx_long_lots_diff: number | null;
    futures: FuturesPosition[];
    option_weight: number;
    margin_amount: number;
    margin_weight: number;
    tx_spot: number | null;
  };
  risk_summary: RiskSummary;
  stress_scenarios: StressScenario[];
  trends: TrendPoint[];
}

export interface StockDiffRow {
  code: string;
  name: string;
  tagline?: string;
  qty: number;
  weight: number;
  amount: number;
  price: number;
  prev_qty: number;
  prev_weight: number;
  qty_diff: number;
  weight_diff: number;
  est_trade_value: number;
  status: "new" | "removed" | "up" | "down" | "flat";
}

export interface StocksResponse {
  nav_date: string;
  prev_date: string | null;
  total_count: number;
  top10_weight: number;
  added: StockDiffRow[];
  removed: StockDiffRow[];
  top_increases_weight: StockDiffRow[];
  top_decreases_weight: StockDiffRow[];
  top_increases_value: StockDiffRow[];
  top_decreases_value: StockDiffRow[];
  holdings: StockDiffRow[];
}

export interface StockHistoryResponse {
  code: string;
  name: string;
  tagline?: string;
  history: Array<{
    nav_date: string;
    name: string;
    qty: number;
    weight: number;
    price: number;
    amount: number;
  }>;
}

export interface StrikeRow {
  strike: number;
  open_interest: number;
  oi_change: number | null;
  volume: number;
  settlement: number | null;
  iv: number;
  est_delta: number;
  est_gamma: number;
  is_candidate: boolean;
  allocated_lots?: number;
}

export interface ContractAnalysis {
  official: {
    code: string;
    name: string;
    call_put: string;
    contract_ym: string;
    taifex_contract: string;
    expiry_date: string | null;
    days_to_expiry: number;
    qty: number;
    abs_qty: number;
    qty_diff: number | null;
    official_weight: number;
    nominal_weight_pct: number | null;
    official_implied_delta: number | null;
  };
  inferred: {
    disclaimer: string;
    data_insufficient: boolean;
    insufficient_reason: string;
    delta_gap?: number | null;
    low_confidence?: boolean;
    confidence_reason?: string;
    total_market_oi: number;
    candidate_oi_sum: number;
    residual_diff: number | null;
    weighted_avg_strike: number | null;
    moneyness_pct: number | null;
    inferred_avg_delta: number | null;
    candidates: StrikeRow[];
    chart_strikes: StrikeRow[];
  };
}

export interface OptionsResponse {
  nav_date: string;
  prev_nav_date: string | null;
  tx_spot: number | null;
  futures_summary?: {
    tx_long_lots: number;
    tx_long_lots_diff: number | null;
    future_weight: number;
    futures: FuturesPosition[];
  };
  summary: RiskSummary;
  stress_scenarios: StressScenario[];
  contracts: ContractAnalysis[];
}

export interface SyncResponse {
  status: string;
  synced_at: string;
  synced_nav_dates: string[];
  taifex_opt_rows: number;
  taifex_fut_rows: number;
  errors: string[];
}
