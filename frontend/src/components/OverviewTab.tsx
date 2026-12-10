import React, { useState } from "react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AlertTriangle, TrendingUp } from "lucide-react";
import type { OverviewResponse } from "../types";
import {
  formatInt,
  formatMoneyness,
  formatNum,
  formatPct,
  formatSignedInt,
  twDeltaColor,
} from "../utils/format";
import { InferredBadge, OfficialBadge } from "./Badges";

type TrendMetricKey = "nav" | "short_call" | "option_weight" | "exposure";

const TREND_TABS: Array<{ key: TrendMetricKey; label: string }> = [
  { key: "short_call", label: "Short Call 口數 vs 50,000 上限" },
  { key: "option_weight", label: "選擇權 Delta 權重 vs 25% 上限" },
  { key: "nav", label: "基金規模 (億元) & 淨值" },
  { key: "exposure", label: "大台多單 & 淨有效曝險" },
];

function GaugeBar({
  title,
  subtitle,
  valueLabel,
  pct,
  warnAt = 70,
  dangerAt = 85,
}: {
  title: string;
  subtitle: string;
  valueLabel: string;
  pct: number;
  warnAt?: number;
  dangerAt?: number;
}) {
  const clamped = Math.max(0, Math.min(100, pct));
  const barColor =
    pct >= dangerAt ? "bg-[#C82333]" : pct >= warnAt ? "bg-amber-500" : "bg-[#1E3A5F]";

  return (
    <div className="rounded-lg border border-[#D8E1EC] bg-[#F8FAFC] p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <div className="text-sm font-semibold text-zinc-900">{title}</div>
          <div className="text-xs text-zinc-500">{subtitle}</div>
        </div>
        <div className="tabular-nums text-sm font-bold text-[#1E3A5F]">{valueLabel}</div>
      </div>
      <div className="relative mt-3 h-2.5 w-full overflow-hidden rounded-full bg-zinc-200">
        <div
          className={`h-full rounded-full transition-all duration-300 ${barColor}`}
          style={{ width: `${clamped}%` }}
        />
        <div
          className="absolute top-0 bottom-0 w-0.5 bg-amber-600/60"
          style={{ left: `${warnAt}%` }}
          title={`警戒線 ${warnAt}%`}
        />
        <div
          className="absolute top-0 bottom-0 w-0.5 bg-[#C82333]/80"
          style={{ left: `${dangerAt}%` }}
          title={`高水位線 ${dangerAt}%`}
        />
      </div>
      <div className="mt-1.5 flex justify-between text-[11px] text-zinc-500 tabular-nums">
        <span>0%</span>
        <span>警戒 {warnAt}% / 高水位 {dangerAt}%</span>
        <span>100%</span>
      </div>
    </div>
  );
}

export const OverviewTab: React.FC<{ data: OverviewResponse }> = ({ data }) => {
  const [trendMetric, setTrendMetric] = useState<TrendMetricKey>("short_call");
  const { official, risk_summary: risk, stress_scenarios: stress, trends } = data;
  const moneyness = formatMoneyness(risk.inferred_moneyness_pct);

  return (
    <div className="space-y-6">
      {/* PINNED TOP BANNER: NET EFFECTIVE EXPOSURE */}
      <section className="rounded-xl border border-[#C8D4E3] bg-gradient-to-r from-[#1E3A5F] via-[#244773] to-[#1E3A5F] p-5 text-white shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="rounded bg-white/15 px-2 py-0.5 text-[11px] font-semibold tracking-wide text-blue-100">
                淨有效曝險比例
              </span>
              <span className="text-xs text-blue-100/80 tabular-nums">
                淨值日 {data.nav_date}
              </span>
            </div>
            <div className="mt-1.5 flex items-baseline gap-3">
              <span className="tabular-nums text-3xl font-extrabold tracking-tight sm:text-4xl">
                {formatPct(risk.net_effective_exposure_pct)}
              </span>
              <span className="text-xs text-blue-100/90">
                股 + 期 + 權（Delta 調整後）
              </span>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
            <div className="rounded-lg bg-white/10 px-3 py-2 backdrop-blur-xs">
              <div className="text-[11px] text-blue-100/80">股票持股</div>
              <div className="mt-0.5 tabular-nums text-sm font-bold text-white sm:text-base">
                +{formatPct(official.stock_weight)}
              </div>
            </div>
            <div className="rounded-lg bg-white/10 px-3 py-2 backdrop-blur-xs">
              <div className="text-[11px] text-blue-100/80">臺指期多單</div>
              <div className="mt-0.5 tabular-nums text-sm font-bold text-emerald-200 sm:text-base">
                {official.future_weight >= 0 ? "+" : ""}
                {formatPct(official.future_weight)}
              </div>
            </div>
            <div className="rounded-lg bg-white/10 px-3 py-2 backdrop-blur-xs">
              <div className="text-[11px] text-blue-100/80">選擇權 Delta</div>
              <div className="mt-0.5 tabular-nums text-sm font-bold text-amber-200 sm:text-base">
                {formatPct(official.option_weight)}
              </div>
            </div>
          </div>
        </div>

        {/* Visual Exposure Composition Bar */}
        <div className="mt-4">
          <div className="flex h-2 w-full overflow-hidden rounded-full bg-white/15">
            <div
              className="h-full bg-sky-300 transition-all duration-300"
              style={{ width: `${Math.max(0, Math.min(100, official.stock_weight))}%` }}
              title={`股票持股 ${formatPct(official.stock_weight)}`}
            />
            <div
              className="h-full bg-emerald-300 transition-all duration-300"
              style={{
                width: `${Math.max(
                  0,
                  Math.min(100 - Math.max(0, official.stock_weight), official.future_weight)
                )}%`,
              }}
              title={`臺指期多單 ${formatPct(official.future_weight)}`}
            />
          </div>
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-blue-100/80 tabular-nums">
            <span>
              計算公式：{formatPct(official.stock_weight)}（股）
              {official.future_weight >= 0 ? " + " : " "}
              {formatPct(official.future_weight)}（期）
              {official.option_weight >= 0 ? " + " : " - "}
              {formatPct(Math.abs(official.option_weight))}（賣出買權）＝{" "}
              <strong className="text-white">{formatPct(risk.net_effective_exposure_pct)}</strong>
            </span>
            <span>大台多單 {formatInt(official.tx_long_lots)} 口 ・ Short Call {formatInt(risk.total_short_call_lots)} 口</span>
          </div>
        </div>
      </section>

      {/* SECTION 1: OFFICIAL CONFIRMED */}
      <section className="rounded-xl border border-[#C8D4E3] bg-white shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-t-xl border-b border-[#DCE5F0] bg-[#F2F6FA] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <OfficialBadge />
            <h2 className="text-base font-bold text-[#1E3A5F]">
              中信投信每日投資組合總覽
            </h2>
          </div>
          <div className="text-xs text-zinc-600 tabular-nums">
            淨值日 {data.nav_date} ・ 對應公告日 {data.announce_date}
            {data.prev_nav_date ? ` ・ 對比前日 ${data.prev_nav_date}` : ""}
          </div>
        </div>

        <div className="p-5">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            {/* KPI 1 */}
            <div className="rounded-lg border border-[#E5E4DE] bg-[#FCFBF9] p-4">
              <div className="text-xs font-medium text-zinc-500">基金資產總淨值</div>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span className="tabular-nums text-2xl font-bold text-zinc-900">
                  {official.nav_total_billion.toLocaleString("en-US", { minimumFractionDigits: 2 })} 億
                </span>
                {official.nav_total_diff_billion !== null && (
                  <span className={`tabular-nums text-xs font-semibold ${twDeltaColor(official.nav_total_diff_billion)}`}>
                    {formatNum(official.nav_total_diff_billion, 2, true)} 億
                  </span>
                )}
              </div>
              <div className="mt-1 text-xs text-zinc-500 tabular-nums">
                在外單位 {Math.round(official.units_outstanding / 1000).toLocaleString("en-US")} 張（單日申贖{" "}
                <span className={twDeltaColor(official.units_diff)}>
                  {formatSignedInt(official.units_diff / 1000)} 張
                </span>
                ）
              </div>
            </div>

            {/* KPI 2 */}
            <div className="rounded-lg border border-[#E5E4DE] bg-[#FCFBF9] p-4">
              <div className="text-xs font-medium text-zinc-500">每單位淨值 (NAV)</div>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span className="tabular-nums text-2xl font-bold text-zinc-900">
                  {official.nav_per_unit.toFixed(2)} 元
                </span>
                {official.nav_per_unit_diff !== null && (
                  <span className={`tabular-nums text-xs font-semibold ${twDeltaColor(official.nav_per_unit_diff)}`}>
                    {formatNum(official.nav_per_unit_diff, 2, true)}
                  </span>
                )}
              </div>
              <div className="mt-1 text-xs text-zinc-500 tabular-nums">
                保證金 {formatNum(official.margin_amount / 1e8, 2)} 億（權重 {formatPct(official.margin_weight)}）
              </div>
            </div>

            {/* KPI 3 */}
            <div className="rounded-lg border border-[#E5E4DE] bg-[#FCFBF9] p-4">
              <div className="text-xs font-medium text-zinc-500">股票投資比重</div>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span className="tabular-nums text-2xl font-bold text-zinc-900">
                  {formatPct(official.stock_weight)}
                </span>
                {official.stock_weight_diff !== null && (
                  <span className={`tabular-nums text-xs font-semibold ${twDeltaColor(official.stock_weight_diff)}`}>
                    {formatPct(official.stock_weight_diff, 2, true)}
                  </span>
                )}
              </div>
              <div className="mt-1 text-xs text-zinc-500 tabular-nums">
                共 {official.stock_count} 檔台股成分股
              </div>
            </div>

            {/* KPI 4 */}
            <div className="rounded-lg border border-[#E5E4DE] bg-[#FCFBF9] p-4">
              <div className="text-xs font-medium text-zinc-500">臺指期貨多單 (TX)</div>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span className="tabular-nums text-2xl font-bold text-zinc-900">
                  {formatInt(official.tx_long_lots)} 口
                </span>
                {official.tx_long_lots_diff !== null && (
                  <span className={`tabular-nums text-xs font-semibold ${twDeltaColor(official.tx_long_lots_diff)}`}>
                    {formatSignedInt(official.tx_long_lots_diff)} 口
                  </span>
                )}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-zinc-500 tabular-nums">
                <span>期貨權重 {formatPct(official.future_weight)} ・</span>
                {official.futures.length === 0 ? (
                  <span>無部位</span>
                ) : (
                  official.futures.map((f, idx) => (
                    <span key={`${f.code}-${f.contract_ym}`} className="whitespace-nowrap">
                      {idx > 0 ? "/ " : ""}
                      {f.contract_ym}:{formatInt(f.qty)}
                    </span>
                  ))
                )}
              </div>
            </div>

            {/* KPI 5 */}
            <div className="rounded-lg border border-[#E5E4DE] bg-[#FCFBF9] p-4">
              <div className="text-xs font-medium text-zinc-500">賣出買權總口數 (Short Call)</div>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span className="tabular-nums text-2xl font-bold text-[#1E3A5F]">
                  {formatInt(risk.total_short_call_lots)} 口
                </span>
                {risk.nominal_coverage_pct !== null && (
                  <span className="tabular-nums text-xs font-medium text-zinc-600">
                    名目覆蓋 {formatPct(risk.nominal_coverage_pct)}
                  </span>
                )}
              </div>
              <div className="mt-1 text-xs text-zinc-500 tabular-nums">
                約當大台 {(risk.total_short_call_lots / 4).toLocaleString("en-US")} 口（TX:TXO = 1:4）
              </div>
            </div>

            {/* KPI 6 */}
            <div className="rounded-lg border border-[#E5E4DE] bg-[#FCFBF9] p-4">
              <div className="text-xs font-medium text-zinc-500">官方選擇權 Delta 權重</div>
              <div className="mt-1.5 flex items-baseline gap-2">
                <span className="tabular-nums text-2xl font-bold text-zinc-900">
                  {formatPct(official.option_weight)}
                </span>
                {risk.official_implied_delta !== null && (
                  <span className="tabular-nums text-xs font-medium text-[#1E3A5F]">
                    反推 Delta {risk.official_implied_delta.toFixed(3)}
                  </span>
                )}
              </div>
              <div className="mt-1 text-xs text-zinc-500 tabular-nums">
                官方淨有效曝險 {formatPct(risk.net_effective_exposure_pct)}（股+期+權）
              </div>
            </div>
          </div>

          {/* Capacity & Risk Gauges */}
          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
            <GaugeBar
              title="期交所一般法人 TXO 部位上限使用率"
              subtitle="2026/12/17 起一般法人上限由 65,000 口調降至 50,000 口"
              valueLabel={`${formatInt(risk.total_short_call_lots)} / 50,000 口 (${formatPct(risk.taifex_50k_limit_pct, 1)})`}
              pct={risk.taifex_50k_limit_pct}
              warnAt={65}
              dangerAt={80}
            />
            <GaugeBar
              title="公開說明書選擇權 Delta 調整後上限"
              subtitle="法定／公開說明書規範上限 25.00%（以官方選擇權權重絕對值計算）"
              valueLabel={`${formatPct(Math.abs(risk.official_option_weight))} / 25.00% (${formatPct(risk.delta_cap_usage_pct, 1)})`}
              pct={risk.delta_cap_usage_pct}
              warnAt={80}
              dangerAt={92}
            />
          </div>
        </div>
      </section>

      {/* SECTION 2: INFERRED TAIFEX OI & SHORT GAMMA STRESS */}
      <section className="rounded-xl border-[1.5px] border-dashed border-[#E5B970] bg-[#FFFBF2] shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-t-xl border-b border-[#F2DFB8] bg-[#FEF6E6] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <InferredBadge />
            <h2 className="text-base font-bold text-[#9A5B00]">
              期交所 OI 交叉比對推估與 Short Gamma 壓力模擬
            </h2>
          </div>
          <span className="text-xs font-medium text-[#9A5B00]">
            以下皆為市場 OI 推估，非投信官方持倉明細
          </span>
        </div>

        <div className="p-5">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border border-[#EED9B0] bg-white/90 p-3.5">
              <div className="text-xs text-zinc-500">推估加權平均履約價</div>
              <div className="mt-1 tabular-nums text-xl font-bold text-zinc-900">
                {risk.inferred_weighted_strike ? formatInt(risk.inferred_weighted_strike) : "資料不足"}
              </div>
              <div className="mt-1 text-xs text-zinc-500 tabular-nums">
                參考大台結算價 {official.tx_spot ? formatInt(official.tx_spot) : "—"}
              </div>
            </div>

            <div className="rounded-lg border border-[#EED9B0] bg-white/90 p-3.5">
              <div className="text-xs text-zinc-500">推估價內外幅度</div>
              <div className={`mt-1 tabular-nums text-xl font-bold ${moneyness.tone}`}>
                {moneyness.label}
              </div>
              <div className="mt-1 text-xs text-zinc-500">
                以大台結算價減推估履約價計算
              </div>
            </div>

            <div className="rounded-lg border border-[#EED9B0] bg-white/90 p-3.5">
              <div className="text-xs text-zinc-500">OI 推估 Delta vs 官方反推</div>
              <div className="mt-1 flex items-baseline gap-2 tabular-nums">
                <span className="text-xl font-bold text-[#9A5B00]">
                  {risk.inferred_avg_delta !== null ? risk.inferred_avg_delta.toFixed(3) : "—"}
                </span>
                <span className="text-xs text-zinc-500">
                  / 官方 {risk.official_implied_delta !== null ? risk.official_implied_delta.toFixed(3) : "—"}
                </span>
              </div>
              <div className="mt-1 text-xs text-zinc-500">
                兩者越接近代表 OI 集中猜測越貼近實際
              </div>
            </div>

            <div className="rounded-lg border border-[#EED9B0] bg-white/90 p-3.5">
              <div className="text-xs text-zinc-500">淨有效曝險（大盤中性下）</div>
              <div className="mt-1 tabular-nums text-xl font-bold text-zinc-900">
                {formatPct(risk.net_effective_exposure_pct)}
              </div>
              <div className="mt-1 text-xs text-zinc-500 tabular-nums">
                股 {formatPct(official.stock_weight, 1)} + 期 {formatPct(official.future_weight, 1)} + 權 {formatPct(official.option_weight, 1)}
              </div>
            </div>
          </div>

          {/* Short Gamma Stress Table */}
          {stress.length > 0 && (
            <div className="mt-4 overflow-x-auto rounded-lg border border-[#EED9B0] bg-white">
              <div className="flex items-center gap-2 border-b border-[#F2DFB8] bg-[#FFFDF8] px-4 py-2.5 text-xs font-semibold text-[#9A5B00]">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                Short Gamma 情境推估：急跌時賣出 Call Delta 縮小（空方保護消退），但大台多單 Delta 維持 1.0，導致下檔曝險上升
              </div>
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E5E4DE] bg-[#FAF8F3] text-zinc-600">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">大盤情境</th>
                    <th className="px-4 py-2.5 font-semibold">推估大台點位</th>
                    <th className="px-4 py-2.5 font-semibold">模擬 Call Delta</th>
                    <th className="px-4 py-2.5 font-semibold">模擬選擇權 Delta 權重</th>
                    <th className="px-4 py-2.5 font-semibold">模擬淨有效曝險</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0EFEA] tabular-nums">
                  {stress.map((row) => {
                    const isBase = row.shock_pct === 0;
                    return (
                      <tr key={row.shock_pct} className={isBase ? "bg-[#FEF9EC] font-semibold" : "hover:bg-zinc-50/70"}>
                        <td className={`px-4 py-2 ${twDeltaColor(row.shock_pct)}`}>
                          {row.shock_pct === 0 ? "目前基準 (0%)" : `${row.shock_pct > 0 ? "+" : ""}${row.shock_pct}%`}
                        </td>
                        <td className="px-4 py-2 text-zinc-800">{formatInt(row.shocked_spot)}</td>
                        <td className="px-4 py-2 text-zinc-800">{row.est_call_delta.toFixed(3)}</td>
                        <td className="px-4 py-2 text-zinc-800">{formatPct(row.est_option_weight_pct)}</td>
                        <td className="px-4 py-2 font-semibold text-zinc-900">{formatPct(row.est_net_exposure_pct)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {/* SECTION 3: TREND CHART */}
      <section className="rounded-xl border border-[#E5E4DE] bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-[#1E3A5F]" />
            <h2 className="text-base font-bold text-zinc-900">近兩週歷史變化趨勢</h2>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {TREND_TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setTrendMetric(t.key)}
                className={`min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  trendMetric === t.key
                    ? "bg-[#1E3A5F] text-white"
                    : "border border-[#E5E4DE] bg-[#F7F6F2] text-zinc-700 hover:bg-zinc-200/70"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 h-[300px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={trends} margin={{ top: 16, right: trendMetric === "nav" ? 12 : 20, left: 4, bottom: 5 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#ECEAE4" />
              <XAxis dataKey="nav_date" tick={{ fontSize: 11, fill: "#52525B" }} tickFormatter={(v: string) => v.slice(5)} />
              <YAxis
                yAxisId="left"
                tick={{ fontSize: 11, fill: "#52525B" }}
                width={56}
                domain={
                  trendMetric === "short_call"
                    ? [0, (dataMax: number) => Math.max(dataMax, 55000)]
                    : trendMetric === "option_weight"
                    ? [0, (dataMax: number) => Math.max(dataMax, 28)]
                    : ["auto", "auto"]
                }
              />
              {trendMetric === "nav" && (
                <YAxis
                  yAxisId="right"
                  orientation="right"
                  tick={{ fontSize: 11, fill: "#9A5B00" }}
                  width={44}
                  domain={["auto", "auto"]}
                />
              )}
              <Tooltip
                contentStyle={{
                  backgroundColor: "#FFFFFF",
                  borderColor: "#E5E4DE",
                  borderRadius: "8px",
                  fontSize: "12px",
                }}
              />
              <Legend wrapperStyle={{ fontSize: "12px" }} />
              {trendMetric === "short_call" && (
                <>
                  <ReferenceLine
                    yAxisId="left"
                    y={50000}
                    stroke="#C82333"
                    strokeDasharray="4 4"
                    label={{ value: "50,000 口上限", fill: "#C82333", fontSize: 11, position: "insideTopRight" }}
                  />
                  <Line yAxisId="left" type="monotone" dataKey="short_call_lots" name="Short Call 總口數" stroke="#1E3A5F" strokeWidth={2.5} dot={{ r: 3 }} />
                </>
              )}
              {trendMetric === "option_weight" && (
                <>
                  <ReferenceLine
                    yAxisId="left"
                    y={25}
                    stroke="#C82333"
                    strokeDasharray="4 4"
                    label={{ value: "25% 上限", fill: "#C82333", fontSize: 11, position: "insideTopRight" }}
                  />
                  <Line yAxisId="left" type="monotone" dataKey="abs_option_weight" name="|選擇權 Delta 權重| (%)" stroke="#9A5B00" strokeWidth={2.5} dot={{ r: 3 }} />
                </>
              )}
              {trendMetric === "nav" && (
                <>
                  <Line yAxisId="left" type="monotone" dataKey="nav_total_billion" name="基金規模 (億元)" stroke="#1E3A5F" strokeWidth={2.5} dot={{ r: 3 }} />
                  <Line yAxisId="right" type="monotone" dataKey="nav_per_unit" name="每單位淨值 (元)" stroke="#9A5B00" strokeWidth={2} dot={{ r: 3 }} />
                </>
              )}
              {trendMetric === "exposure" && (
                <>
                  <Line yAxisId="left" type="monotone" dataKey="net_effective_exposure_pct" name="淨有效曝險 (%)" stroke="#1E3A5F" strokeWidth={2.5} dot={{ r: 3 }} />
                  <Line yAxisId="left" type="monotone" dataKey="stock_weight" name="股票權重 (%)" stroke="#0F7B4E" strokeWidth={2} dot={{ r: 2 }} />
                  <Line yAxisId="left" type="monotone" dataKey="future_weight" name="大台期貨權重 (%)" stroke="#9A5B00" strokeWidth={2} dot={{ r: 2 }} />
                </>
              )}
            </LineChart>
          </ResponsiveContainer>
        </div>
      </section>
    </div>
  );
};
