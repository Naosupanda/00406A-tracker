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

export const api = {
  isMcpAppMode,
  getInitialMcpBundle,
  getMcpSnapshot: (date?: string): Promise<McpSnapshotBundle> => callMcpSnapshot(date),
  getDates: () => fetchJson<DatesResponse>("/api/dates"),
  getOverview: (date?: string) =>
    fetchJson<OverviewResponse>(date ? `/api/overview?date=${encodeURIComponent(date)}` : "/api/overview"),
  getStocks: (date?: string) =>
    fetchJson<StocksResponse>(date ? `/api/stocks?date=${encodeURIComponent(date)}` : "/api/stocks"),
  getStockHistory: (code: string) =>
    isMcpAppMode
      ? callMcpStockHistory(code)
      : fetchJson<StockHistoryResponse>(`/api/stocks/${encodeURIComponent(code)}/history`),
  getOptions: (date?: string) =>
    fetchJson<OptionsResponse>(date ? `/api/options?date=${encodeURIComponent(date)}` : "/api/options"),
  triggerSync: async (days = 5): Promise<SyncResponse & { bundle?: McpSnapshotBundle }> => {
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
