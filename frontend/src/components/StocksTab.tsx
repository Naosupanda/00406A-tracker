import React, { useEffect, useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ArrowDownRight, ArrowUpRight, Search, X } from "lucide-react";
import { api } from "../api";
import type { StockDiffRow, StockHistoryResponse, StocksResponse } from "../types";
import {
  formatMoneyYiOrWan,
  formatNum,
  formatPct,
  formatSharesInLots,
  formatSignedLots,
  twDeltaBadge,
  twDeltaColor,
} from "../utils/format";
import { OfficialBadge } from "./Badges";

type RankMode = "weight" | "value";
type FilterMode = "all" | "changed" | "up" | "down";

export const StocksTab: React.FC<{ data: StocksResponse }> = ({ data }) => {
  const [rankMode, setRankMode] = useState<RankMode>("weight");
  const [filterMode, setFilterMode] = useState<FilterMode>("all");
  const [search, setSearch] = useState("");
  const [selectedCode, setSelectedCode] = useState<string | null>(null);
  const [historyData, setHistoryData] = useState<StockHistoryResponse | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);

  useEffect(() => {
    if (!selectedCode) {
      setHistoryData(null);
      return;
    }
    let active = true;
    setHistoryLoading(true);
    api
      .getStockHistory(selectedCode)
      .then((res) => {
        if (active) setHistoryData(res);
      })
      .catch(() => {
        if (active) setHistoryData(null);
      })
      .finally(() => {
        if (active) setHistoryLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedCode]);

  const topIncreases = rankMode === "weight" ? data.top_increases_weight : data.top_increases_value;
  const topDecreases = rankMode === "weight" ? data.top_decreases_weight : data.top_decreases_value;

  const filteredHoldings = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.holdings.filter((h) => {
      if (filterMode === "changed" && h.qty_diff === 0) return false;
      if (filterMode === "up" && h.qty_diff <= 0) return false;
      if (filterMode === "down" && h.qty_diff >= 0) return false;
      if (
        q &&
        !h.code.toLowerCase().includes(q) &&
        !h.name.toLowerCase().includes(q) &&
        !(h.tagline || "").toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [data.holdings, filterMode, search]);

  const renderRankTable = (title: string, rows: StockDiffRow[], isUp: boolean) => (
    <div className="rounded-xl border border-[#E5E4DE] bg-white shadow-xs">
      <div className="flex items-center justify-between border-b border-[#ECEAE4] px-4 py-3">
        <div className="flex items-center gap-2">
          {isUp ? (
            <ArrowUpRight className="h-4 w-4 text-[#C82333]" />
          ) : (
            <ArrowDownRight className="h-4 w-4 text-[#0F7B4E]" />
          )}
          <h3 className="text-sm font-bold text-zinc-900">{title}</h3>
        </div>
        <span className="text-xs text-zinc-500">
          {data.prev_date ? `對比 ${data.prev_date}` : "無前日資料"}
        </span>
      </div>
      {!data.prev_date ? (
        <div className="p-6 text-center text-xs text-zinc-500">
          目前選取的是資料庫最早日期，尚無前一交易日可供比對。
        </div>
      ) : rows.length === 0 ? (
        <div className="p-6 text-center text-xs text-zinc-500">
          當日無{isUp ? "加碼" : "減碼"}變動持股。
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#ECEAE4] bg-[#FAF9F6] text-zinc-500">
              <tr>
                <th className="px-4 py-2.5 font-medium">股票</th>
                <th className="px-3 py-2.5 text-right font-medium">增減張數</th>
                <th className="px-3 py-2.5 text-right font-medium">權重變動</th>
                <th className="px-4 py-2.5 text-right font-medium">估算金額</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F2F1EC] tabular-nums">
              {rows.map((r) => (
                <tr
                  key={r.code}
                  title={r.tagline || undefined}
                  onClick={() => setSelectedCode(r.code)}
                  className="cursor-pointer transition-colors hover:bg-[#F7F6F2]"
                >
                  <td className="px-4 py-2.5 whitespace-nowrap">
                    <span className="font-semibold text-zinc-900">{r.code}</span>{" "}
                    <span className="text-zinc-600">{r.name}</span>
                  </td>
                  <td className={`px-3 py-2.5 text-right font-semibold whitespace-nowrap ${twDeltaColor(r.qty_diff)}`}>
                    {formatSignedLots(r.qty_diff)}
                  </td>
                  <td className={`px-3 py-2.5 text-right font-semibold whitespace-nowrap ${twDeltaColor(r.weight_diff)}`}>
                    {formatPct(r.weight_diff, 2, true)}
                  </td>
                  <td className={`px-4 py-2.5 text-right whitespace-nowrap ${twDeltaColor(r.est_trade_value)}`}>
                    {formatMoneyYiOrWan(r.est_trade_value, true)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Header summary & Added/Removed */}
      <section className="rounded-xl border border-[#C8D4E3] bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <OfficialBadge />
            <h2 className="text-base font-bold text-[#1E3A5F]">每日台股持股變化明細</h2>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-600 tabular-nums">
            <span>
              持股檔數：<strong className="text-zinc-900">{data.total_count} 檔</strong>
            </span>
            <span>
              前十大集中度：<strong className="text-zinc-900">{formatPct(data.top10_weight)}</strong>
            </span>
            {data.prev_date && <span>比對基準：{data.prev_date}</span>}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          {/* Added */}
          <div className="rounded-lg border border-[#F8C9CE] bg-[#FDF2F2]/60 p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#C82333]">今日新納入持股</span>
              <span className="tabular-nums text-xs font-semibold text-[#C82333]">
                {data.added.length} 檔
              </span>
            </div>
            {data.added.length === 0 ? (
              <p className="mt-2 text-xs text-zinc-500">
                {data.prev_date ? "當日無新納入個股" : "尚無前日資料可判斷新納入"}
              </p>
            ) : (
              <div className="mt-2.5 flex flex-wrap gap-2">
                {data.added.map((s) => (
                  <button
                    key={s.code}
                    type="button"
                    title={s.tagline || undefined}
                    onClick={() => setSelectedCode(s.code)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-[#F8C9CE] bg-white px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-[#FDF2F2]"
                  >
                    <span className="font-bold text-[#C82333]">{s.code}</span>
                    <span>{s.name}</span>
                    <span className="tabular-nums text-zinc-500">({formatPct(s.weight)})</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Removed */}
          <div className="rounded-lg border border-[#B8E5CF] bg-[#EFFAF4]/60 p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#0F7B4E]">今日全數出清持股</span>
              <span className="tabular-nums text-xs font-semibold text-[#0F7B4E]">
                {data.removed.length} 檔
              </span>
            </div>
            {data.removed.length === 0 ? (
              <p className="mt-2 text-xs text-zinc-500">
                {data.prev_date ? "當日無全數出清個股" : "尚無前日資料可判斷出清"}
              </p>
            ) : (
              <div className="mt-2.5 flex flex-wrap gap-2">
                {data.removed.map((s) => (
                  <button
                    key={s.code}
                    type="button"
                    title={s.tagline || undefined}
                    onClick={() => setSelectedCode(s.code)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-[#B8E5CF] bg-white px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-[#EFFAF4]"
                  >
                    <span className="font-bold text-[#0F7B4E]">{s.code}</span>
                    <span>{s.name}</span>
                    <span className="tabular-nums text-zinc-500">(原 {formatPct(s.prev_weight)})</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Top 10 Increases / Decreases */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-zinc-800">前十大加碼 / 減碼排行（點擊個股看近兩週軌跡）</h3>
          <div className="inline-flex rounded-lg border border-[#E5E4DE] bg-white p-0.5">
            <button
              type="button"
              onClick={() => setRankMode("weight")}
              className={`min-h-[38px] rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                rankMode === "weight" ? "bg-[#1E3A5F] text-white" : "text-zinc-600 hover:text-zinc-900"
              }`}
            >
              依權重變動排序
            </button>
            <button
              type="button"
              onClick={() => setRankMode("value")}
              className={`min-h-[38px] rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                rankMode === "value" ? "bg-[#1E3A5F] text-white" : "text-zinc-600 hover:text-zinc-900"
              }`}
            >
              依估算交易金額排序
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {renderRankTable("Top 10 加碼持股", topIncreases, true)}
          {renderRankTable("Top 10 減碼持股", topDecreases, false)}
        </div>
      </section>

      {/* Full Holdings Table */}
      <section className="rounded-xl border border-[#E5E4DE] bg-white shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#ECEAE4] px-5 py-4">
          <h3 className="text-sm font-bold text-zinc-900">
            完整持股明細 ({filteredHoldings.length} / {data.holdings.length} 檔)
          </h3>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-zinc-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜尋代號、股名或題材特色..."
                className="min-h-[36px] rounded-lg border border-[#E5E4DE] bg-[#F7F6F2] py-1.5 pr-3 pl-8 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-[#1E3A5F] focus:bg-white focus:outline-none"
              />
            </div>
            <div className="flex flex-wrap gap-1">
              {(
                [
                  ["all", "全部"],
                  ["changed", "有異動"],
                  ["up", "加碼"],
                  ["down", "減碼"],
                ] as Array<[FilterMode, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilterMode(key)}
                  className={`min-h-[40px] rounded-lg px-3.5 py-1.5 text-xs font-medium ${
                    filterMode === key
                      ? "bg-[#1E3A5F] text-white"
                      : "border border-[#E5E4DE] bg-[#F7F6F2] text-zinc-700 hover:bg-zinc-200/60"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E5E4DE] bg-[#FAF9F6] text-zinc-600">
              <tr>
                <th className="sticky left-0 z-10 max-w-[175px] bg-[#FAF9F6] px-3 py-3 font-semibold shadow-[2px_0_6px_-2px_rgba(0,0,0,0.08)] sm:min-w-[260px] sm:max-w-[360px] sm:px-4 sm:shadow-none">
                  代號 / 名稱與特色
                </th>
                <th className="px-3 py-3 text-right font-semibold whitespace-nowrap">權重</th>
                <th className="px-3 py-3 text-right font-semibold whitespace-nowrap">權重變化</th>
                <th className="px-3 py-3 text-right font-semibold whitespace-nowrap">持有張數</th>
                <th className="px-3 py-3 text-right font-semibold whitespace-nowrap">張數變化</th>
                <th className="px-3 py-3 text-right font-semibold whitespace-nowrap">參考股價</th>
                <th className="px-4 py-3 text-right font-semibold whitespace-nowrap">市值</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0EFEA] tabular-nums">
              {filteredHoldings.map((h) => (
                <tr
                  key={h.code}
                  onClick={() => setSelectedCode(h.code)}
                  className="group cursor-pointer transition-colors hover:bg-[#F7F6F2]"
                >
                  <td className="sticky left-0 z-10 max-w-[175px] bg-white px-3 py-2.5 shadow-[2px_0_6px_-2px_rgba(0,0,0,0.08)] transition-colors group-hover:bg-[#F7F6F2] sm:min-w-[260px] sm:max-w-[360px] sm:px-4 sm:shadow-none">
                    <div className="flex items-center gap-1.5 truncate">
                      <span className="shrink-0 font-bold text-[#1E3A5F]">{h.code}</span>
                      <span className="truncate font-medium text-zinc-800">{h.name}</span>
                      {h.status === "new" && (
                        <span className="shrink-0 rounded border border-[#F8C9CE] bg-[#FDF2F2] px-1.5 py-0.5 text-[10px] font-bold text-[#C82333]">
                          新納入
                        </span>
                      )}
                    </div>
                    {h.tagline && (
                      <div
                        className="mt-0.5 truncate text-[11px] font-normal text-zinc-500 sm:whitespace-normal sm:leading-snug"
                        title={h.tagline}
                      >
                        {h.tagline}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right font-semibold whitespace-nowrap text-zinc-900">
                    {formatPct(h.weight)}
                  </td>
                  <td className="px-3 py-2.5 text-right whitespace-nowrap">
                    <span className={`inline-block rounded border px-1.5 py-0.5 text-[11px] font-medium ${twDeltaBadge(h.weight_diff)}`}>
                      {data.prev_date ? formatPct(h.weight_diff, 2, true) : "—"}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-right whitespace-nowrap text-zinc-800">
                    {formatSharesInLots(h.qty)}
                  </td>
                  <td className={`px-3 py-2.5 text-right font-semibold whitespace-nowrap ${twDeltaColor(h.qty_diff)}`}>
                    {data.prev_date ? formatSignedLots(h.qty_diff) : "—"}
                  </td>
                  <td className="px-3 py-2.5 text-right whitespace-nowrap text-zinc-700">{formatNum(h.price, 2)}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap text-zinc-700">{formatMoneyYiOrWan(h.amount)}</td>
                </tr>
              ))}
              {filteredHoldings.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-xs text-zinc-500">
                    沒有符合搜尋或篩選條件的持股。
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Stock History Drawer / Modal */}
      {selectedCode && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setSelectedCode(null)}
        >
          <div
            className="w-full max-w-2xl rounded-xl border border-[#E5E4DE] bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#ECEAE4] pb-3">
              <div>
                <div className="text-xs font-medium text-zinc-500">個股持股變化軌跡</div>
                <h3 className="text-lg font-bold text-[#1E3A5F]">
                  {selectedCode} {historyData?.name || ""}
                </h3>
                {(() => {
                  const selectedTagline =
                    historyData?.tagline ||
                    data.holdings.find((h) => h.code === selectedCode)?.tagline ||
                    data.removed.find((h) => h.code === selectedCode)?.tagline ||
                    "";
                  return selectedTagline ? (
                    <p className="mt-1 text-xs text-zinc-600">{selectedTagline}</p>
                  ) : null;
                })()}
              </div>
              <button
                type="button"
                onClick={() => setSelectedCode(null)}
                aria-label="關閉視窗"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#E5E4DE] text-zinc-600 hover:bg-zinc-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {historyLoading ? (
              <div className="py-16 text-center text-xs text-zinc-500">載入歷史軌跡中...</div>
            ) : !historyData || historyData.history.length === 0 ? (
              <div className="py-16 text-center text-xs text-zinc-500">查無該個股歷史資料</div>
            ) : (
              <div className="mt-4 space-y-4">
                <div className="h-[220px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={historyData.history.map((r) => ({
                        ...r,
                        lots: Math.round(r.qty / 1000),
                      }))}
                      margin={{ top: 10, right: 16, left: 0, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#ECEAE4" />
                      <XAxis dataKey="nav_date" tick={{ fontSize: 11 }} tickFormatter={(v: string) => v.slice(5)} />
                      <YAxis tick={{ fontSize: 11 }} width={52} />
                      <Tooltip />
                      <Area
                        type="monotone"
                        dataKey="lots"
                        name="持有張數 (張)"
                        stroke="#1E3A5F"
                        fill="#DCE5F0"
                        strokeWidth={2}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
                <div className="max-h-48 overflow-y-auto rounded-lg border border-[#ECEAE4]">
                  <table className="w-full text-left text-xs tabular-nums">
                    <thead className="sticky top-0 bg-[#FAF9F6] text-zinc-500">
                      <tr>
                        <th className="px-3 py-2">淨值日</th>
                        <th className="px-3 py-2 text-right">持有張數</th>
                        <th className="px-3 py-2 text-right">權重</th>
                        <th className="px-3 py-2 text-right">收盤價</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F0EFEA]">
                      {[...historyData.history].reverse().map((r) => (
                        <tr key={r.nav_date}>
                          <td className="px-3 py-1.5 whitespace-nowrap text-zinc-700">{r.nav_date}</td>
                          <td className="px-3 py-1.5 text-right font-medium whitespace-nowrap">{formatSharesInLots(r.qty)}</td>
                          <td className="px-3 py-1.5 text-right whitespace-nowrap">{formatPct(r.weight)}</td>
                          <td className="px-3 py-1.5 text-right whitespace-nowrap">{formatNum(r.price, 2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
