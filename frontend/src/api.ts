import {
  callMcpSnapshot,
  callMcpStockHistory,
  callMcpSync,
  getInitialMcpBundle,
  isMcpAppMode,
  type McpSnapshotBundle,
} from "./mcpBridge";
import type {
  DatesResponse,
  OptionsResponse,
  OverviewResponse,
  StockHistoryResponse,
  StocksResponse,
  SyncResponse,
} from "./types";

const isStaticMode =
  import.meta.env.MODE === "static" || import.meta.env.VITE_STATIC_MODE === "true";

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(url, init);
  if (!resp.ok) {
    let message = `請求失敗 (${resp.status})`;
    try {
      const data = await resp.json();
      if (data?.detail) message = String(data.detail);
    } catch {
      // ignore non-json error body
    }
    throw new Error(message);
  }
  return resp.json() as Promise<T>;
}

async function resolveStaticDate(date?: string): Promise<string> {
  if (date) return date;
  const datesRes = await fetchJson<DatesResponse>("./data/dates.json");
  if (!datesRes.latest_nav_date) {
    throw new Error("尚無可顯示的歷史資料");
  }
  return datesRes.latest_nav_date;
}

export const api = {
  isMcpAppMode,
  isStaticMode,
  getInitialMcpBundle,
  getMcpSnapshot: (date?: string): Promise<McpSnapshotBundle> => callMcpSnapshot(date),
  getDates: () =>
    isStaticMode
      ? fetchJson<DatesResponse>("./data/dates.json")
      : fetchJson<DatesResponse>("/api/dates"),
  getOverview: async (date?: string) =>
    isStaticMode
      ? fetchJson<OverviewResponse>(
          `./data/snapshots/${encodeURIComponent(await resolveStaticDate(date))}/overview.json`
        )
      : fetchJson<OverviewResponse>(
          date ? `/api/overview?date=${encodeURIComponent(date)}` : "/api/overview"
        ),
  getStocks: async (date?: string) =>
    isStaticMode
      ? fetchJson<StocksResponse>(
          `./data/snapshots/${encodeURIComponent(await resolveStaticDate(date))}/stocks.json`
        )
      : fetchJson<StocksResponse>(
          date ? `/api/stocks?date=${encodeURIComponent(date)}` : "/api/stocks"
        ),
  getStockHistory: (code: string) =>
    isMcpAppMode
      ? callMcpStockHistory(code)
      : isStaticMode
      ? fetchJson<StockHistoryResponse>(`./data/stocks/${encodeURIComponent(code)}.json`)
      : fetchJson<StockHistoryResponse>(`/api/stocks/${encodeURIComponent(code)}/history`),
  getOptions: async (date?: string) =>
    isStaticMode
      ? fetchJson<OptionsResponse>(
          `./data/snapshots/${encodeURIComponent(await resolveStaticDate(date))}/options.json`
        )
      : fetchJson<OptionsResponse>(
          date ? `/api/options?date=${encodeURIComponent(date)}` : "/api/options"
        ),
  triggerSync: async (days = 5): Promise<SyncResponse & { bundle?: McpSnapshotBundle }> => {
    if (isStaticMode) {
      throw new Error("公開靜態版本將於每個交易日盤後自動更新，不提供手動同步。");
    }
    if (isMcpAppMode) {
      const bundle = await callMcpSync(days);
      if (!bundle.sync) {
        throw new Error("同步回傳缺少結果摘要");
      }
      return { ...bundle.sync, bundle };
    }
    return fetchJson<SyncResponse>(`/api/sync?days=${days}`, { method: "POST" });
  },
};
