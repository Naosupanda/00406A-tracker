import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from "@modelcontextprotocol/ext-apps";
import type {
  DateEntry,
  OptionsResponse,
  OverviewResponse,
  StockHistoryResponse,
  StocksResponse,
  SyncResponse,
} from "./types";

export const isMcpAppMode = import.meta.env.VITE_MCP_APP === "true";

export interface McpSnapshotBundle {
  dates: DateEntry[];
  latest_nav_date: string | null;
  last_synced_at: string | null;
  nav_date: string | null;
  overview: OverviewResponse | null;
  stocks: StocksResponse | null;
  options: OptionsResponse | null;
  sync?: SyncResponse;
}

type BundleListener = (bundle: McpSnapshotBundle) => void;

let appInstance: App | null = null;
let connectPromise: Promise<App> | null = null;
let latestBundle: McpSnapshotBundle | null = null;
let initialWaiters: Array<(bundle: McpSnapshotBundle) => void> = [];
const bundleListeners = new Set<BundleListener>();

function extractPayload<T>(result: {
  isError?: boolean;
  structuredContent?: unknown;
  content?: Array<{ type: string; text?: string }>;
}): T {
  if (result.isError) {
    const errText =
      result.content?.find((c) => c.type === "text")?.text || "MCP 工具呼叫失敗";
    throw new Error(errText);
  }
  if (result.structuredContent && typeof result.structuredContent === "object") {
    return result.structuredContent as T;
  }
  const text = result.content?.find((c) => c.type === "text")?.text;
  if (text) {
    return JSON.parse(text) as T;
  }
  throw new Error("MCP 回傳內容缺少 structuredContent");
}

function notifyBundle(bundle: McpSnapshotBundle) {
  latestBundle = bundle;
  for (const resolve of initialWaiters) {
    resolve(bundle);
  }
  initialWaiters = [];
  for (const listener of bundleListeners) {
    listener(bundle);
  }
}

export async function ensureMcpConnected(): Promise<App> {
  if (appInstance) return appInstance;
  if (connectPromise) return connectPromise;

  connectPromise = (async () => {
    const app = new App({ name: "00406a-tracker", version: "1.0.0" }, {});

    // Register handlers BEFORE connect() so no notification is missed
    app.ontoolinput = () => {
      // Loading indicator handled in React state
    };

    app.ontoolresult = (result) => {
      try {
        const bundle = extractPayload<McpSnapshotBundle>(result);
        if (bundle && "dates" in bundle) {
          notifyBundle(bundle);
        }
      } catch {
        // Ignore non-bundle tool results
      }
    };

    app.onhostcontextchanged = (ctx) => {
      if (ctx.theme) applyDocumentTheme(ctx.theme);
      if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
    };

    await app.connect();
    const ctx = app.getHostContext();
    if (ctx?.theme) applyDocumentTheme(ctx.theme);
    if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);

    appInstance = app;
    return app;
  })();

  return connectPromise;
}

export function subscribeToBundles(listener: BundleListener): () => void {
  bundleListeners.add(listener);
  return () => {
    bundleListeners.delete(listener);
  };
}

export async function getInitialMcpBundle(): Promise<McpSnapshotBundle> {
  const app = await ensureMcpConnected();
  if (latestBundle) return latestBundle;

  const fromToolResult = await new Promise<McpSnapshotBundle | null>((resolve) => {
    const timer = window.setTimeout(() => {
      initialWaiters = initialWaiters.filter((fn) => fn !== onResult);
      resolve(null);
    }, 450);

    const onResult = (bundle: McpSnapshotBundle) => {
      window.clearTimeout(timer);
      resolve(bundle);
    };
    initialWaiters.push(onResult);
  });

  if (fromToolResult) return fromToolResult;

  const res = await app.callServerTool({
    name: "get_00406a_snapshot",
    arguments: {},
  });
  const bundle = extractPayload<McpSnapshotBundle>(res);
  latestBundle = bundle;
  return bundle;
}

export async function callMcpSnapshot(date?: string): Promise<McpSnapshotBundle> {
  const app = await ensureMcpConnected();
  const res = await app.callServerTool({
    name: "get_00406a_snapshot",
    arguments: date ? { date } : {},
  });
  const bundle = extractPayload<McpSnapshotBundle>(res);
  latestBundle = bundle;
  return bundle;
}

export async function callMcpStockHistory(code: string): Promise<StockHistoryResponse> {
  const app = await ensureMcpConnected();
  const res = await app.callServerTool({
    name: "get_00406a_stock_history",
    arguments: { code },
  });
  return extractPayload<StockHistoryResponse>(res);
}

export async function callMcpSync(days = 5): Promise<McpSnapshotBundle> {
  const app = await ensureMcpConnected();
  const res = await app.callServerTool({
    name: "sync_00406a_data",
    arguments: { days },
  });
  const bundle = extractPayload<McpSnapshotBundle>(res);
  latestBundle = bundle;
  return bundle;
}
