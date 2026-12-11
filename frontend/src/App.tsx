import { useCallback, useEffect, useState } from "react";
import { Calendar, RefreshCw } from "lucide-react";
import { api } from "./api";
import { subscribeToBundles, type McpSnapshotBundle } from "./mcpBridge";
import { OptionsTab } from "./components/OptionsTab";
import { OverviewTab } from "./components/OverviewTab";
import { StocksTab } from "./components/StocksTab";
import type {
  DateEntry,
  OptionsResponse,
  OverviewResponse,
  StocksResponse,
} from "./types";

type ActiveTab = "overview" | "stocks" | "options";

const TABS: Array<{ id: ActiveTab; label: string }> = [
  { id: "overview", label: "總覽與風險" },
  { id: "stocks", label: "每日持股變化" },
  { id: "options", label: "選擇權與 OI 比對" },
];

function taipeiWeekdayAfterCutoff(): string | null {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date()).map(({type, value}) => [type, value]));
  const day = parts.year + "-" + parts.month + "-" + parts.day;
  const weekday = new Date(day + "T00:00:00Z").getUTCDay();
  return weekday > 0 && weekday < 6 && parts.hour + parts.minute >= "1430" ? day : null;
}

export function App() {
  const [dates, setDates] = useState<DateEntry[]>([]);
  const [selectedDate, setSelectedDate] = useState<string>("");
  const [activeTab, setActiveTab] = useState<ActiveTab>("overview");
  const [pendingDate, setPendingDate] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [stocks, setStocks] = useState<StocksResponse | null>(null);
  const [options, setOptions] = useState<OptionsResponse | null>(null);

  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const applyMcpBundle = useCallback((bundle: McpSnapshotBundle) => {
    setDates(bundle.dates);
    setLastSyncedAt(bundle.last_synced_at);
    setSelectedDate(bundle.nav_date || bundle.latest_nav_date || "");
    setOverview(bundle.overview);
    setStocks(bundle.stocks);
    setOptions(bundle.options);
    setErrorMsg(null);
    setLoading(false);
  }, []);

  const loadSnapshotData = useCallback(async (targetDate: string) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      if (api.isMcpAppMode) {
        const bundle = await api.getMcpSnapshot(targetDate);
        applyMcpBundle(bundle);
        return;
      }
      const [ov, st, op] = await Promise.all([
        api.getOverview(targetDate),
        api.getStocks(targetDate),
        api.getOptions(targetDate),
      ]);
      setOverview(ov);
      setStocks(st);
      setOptions(op);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "載入資料失敗");
    } finally {
      setLoading(false);
    }
  }, [applyMcpBundle]);

  const loadDatesAndLatest = useCallback(
    async (preferDate?: string) => {
      try {
        if (api.isMcpAppMode) {
          const bundle = await api.getInitialMcpBundle();
          if (preferDate && bundle.nav_date !== preferDate) {
            const next = await api.getMcpSnapshot(preferDate);
            applyMcpBundle(next);
          } else {
            applyMcpBundle(bundle);
          }
          return;
        }
        const res = await api.getDates();
        setDates(res.dates);
        setPendingDate(res.pending_nav_date ?? null);
        setLastSyncedAt(res.last_synced_at);
        const nextDate =
          preferDate && res.dates.some((d) => d.nav_date === preferDate)
            ? preferDate
            : res.latest_nav_date || "";
        setSelectedDate(nextDate);
        if (nextDate) {
          await loadSnapshotData(nextDate);
        } else {
          setLoading(false);
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "無法連線到後端伺服器");
        setLoading(false);
      }
    },
    [applyMcpBundle, loadSnapshotData]
  );

  useEffect(() => {
    void loadDatesAndLatest();
    if (!api.isMcpAppMode) return;
    return subscribeToBundles((bundle) => {
      applyMcpBundle(bundle);
    });
  }, [applyMcpBundle, loadDatesAndLatest]);

  const handleDateChange = (newDate: string) => {
    setSelectedDate(newDate);
    void loadSnapshotData(newDate);
  };

  const handleSync = async () => {
    setSyncing(true);
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const res = await api.triggerSync(5);
      const count = res.synced_nav_dates.length;
      setStatusMsg(
        count > 0
          ? `同步完成：已更新 ${count} 個交易日資料（最新淨值日 ${res.synced_nav_dates[count - 1]}）`
          : "同步完成：官方目前尚無更新交易日"
      );
      if (res.bundle) {
        applyMcpBundle(res.bundle);
      } else {
        await loadDatesAndLatest();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "同步失敗");
    } finally {
      setSyncing(false);
    }
  };

  const latest = dates[0]?.nav_date;
  const expected = taipeiWeekdayAfterCutoff();
  const waiting = pendingDate || (expected && latest && latest < expected ? expected : null);
  return (
    <div className="min-h-screen bg-[#F7F6F2] text-[#18181B]">
      {/* Top Header (sticky on desktop, natural scroll on mobile for reading space) */}
      <header className="border-b border-[#E5E4DE] bg-white/95 backdrop-blur-sm md:sticky md:top-0 md:z-30">
        <div className="mx-auto max-w-[1360px] px-4 py-3 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="rounded bg-[#1E3A5F] px-2 py-0.5 text-xs font-bold tracking-wider text-white tabular-nums">
                  00406A
                </span>
                <h1 className="text-base font-bold text-zinc-900 sm:text-lg">
                  00406A Tracker
                </h1>
              </div>
              <p className="mt-0.5 text-xs text-zinc-600">
                每日追蹤 00406A 的持股和期權變化
                {lastSyncedAt && (
                  <span className="ml-2 text-[11px] text-zinc-400 tabular-nums">
                    ・最後同步 {lastSyncedAt.replace("T", " ").replace("+08:00", "")}
                  </span>
                )}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#E5E4DE] bg-[#F7F6F2] px-2.5 py-1.5">
                <Calendar className="h-4 w-4 shrink-0 text-[#1E3A5F]" />
                <select
                  aria-label="選擇淨值日期"
                  value={selectedDate}
                  onChange={(e) => handleDateChange(e.target.value)}
                  disabled={dates.length === 0 || loading}
                  className="min-h-[28px] bg-transparent text-xs font-semibold text-zinc-900 focus:outline-none tabular-nums"
                >
                  {dates.map((d) => (
                    <option key={d.nav_date} value={d.nav_date}>
                      淨值日 {d.nav_date}（公告 {d.announce_date.slice(5)}）
                    </option>
                  ))}
                </select>
              </div>

              {api.isStaticMode ? (
                <span className="inline-flex min-h-[40px] items-center rounded-lg border border-[#D8E1EC] bg-[#F2F6FA] px-3 py-1.5 text-xs font-medium text-[#1E3A5F]">
                  公開唯讀版・盤後自動更新
                </span>
              ) : (
                <button
                  type="button"
                  onClick={handleSync}
                  disabled={syncing}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#1E3A5F] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#162C49] disabled:opacity-60"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
                  {syncing ? "同步中..." : "立即同步"}
                </button>
              )}
            </div>
          </div>

          {api.isStaticMode && latest && (
            <p role="status" className="mt-2 text-xs text-zinc-700">
              最新完整資料：{latest}
              {waiting && <span className="ml-2 text-amber-800">等待 {waiting} 完整資料（休市則不更新）</span>}
            </p>
          )}
          {/* Navigation Tabs */}
          <nav className="mt-3 flex gap-1.5 overflow-x-auto pb-0.5" aria-label="主要分頁">
            {TABS.map((t) => {
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`min-h-[44px] shrink-0 rounded-lg px-4 py-2 text-xs font-semibold transition-colors sm:text-sm ${
                    active
                      ? "bg-[#1E3A5F] text-white shadow-xs"
                      : "text-zinc-600 hover:bg-[#F2F1EC] hover:text-zinc-900"
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-[1360px] px-4 py-6 sm:px-6">
        {statusMsg && (
          <div className="mb-4 rounded-lg border border-[#B8E5CF] bg-[#EFFAF4] px-4 py-2.5 text-xs font-medium text-[#0F7B4E]">
            {statusMsg}
          </div>
        )}
        {errorMsg && (
          <div className="mb-4 rounded-lg border border-[#F8C9CE] bg-[#FDF2F2] px-4 py-2.5 text-xs font-medium text-[#C82333]">
            {errorMsg}
          </div>
        )}

        {loading ? (
          <div className="rounded-xl border border-[#E5E4DE] bg-white p-16 text-center text-sm text-zinc-500">
            資料載入中...
          </div>
        ) : !overview || !stocks || !options ? (
          <div className="rounded-xl border border-[#E5E4DE] bg-white p-16 text-center text-sm text-zinc-500">
            尚無資料，請點擊右上角「立即同步」取得最新官方投資組合與期交所資料。
          </div>
        ) : (
          <>
            {activeTab === "overview" && <OverviewTab data={overview} />}
            {activeTab === "stocks" && <StocksTab data={stocks} />}
            {activeTab === "options" && <OptionsTab data={options} />}
          </>
        )}
      </main>
    </div>
  );
}

export default App;
