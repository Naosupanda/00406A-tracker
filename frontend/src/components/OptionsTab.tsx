import React from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { AlertCircle, Info } from "lucide-react";
import type { ContractAnalysis, OptionsResponse, StrikeRow } from "../types";
import {
  formatInt,
  formatMoneyness,
  formatNum,
  formatPct,
  formatSignedInt,
  twDeltaColor,
} from "../utils/format";
import { InferredBadge, OfficialBadge } from "./Badges";

function StrikeTooltip({ active, payload }: { active?: boolean; payload?: Array<{ payload: StrikeRow }> }) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0].payload;
  return (
    <div className="rounded-lg border border-[#E5E4DE] bg-white p-3 text-xs shadow-md tabular-nums">
      <div className="mb-1 flex items-center justify-between gap-4 border-b border-[#ECEAE4] pb-1">
        <span className="font-bold text-zinc-900">履約價 {formatInt(row.strike)}</span>
        {row.is_candidate && (
          <span className="rounded bg-[#FEF3C7] px-1.5 py-0.5 text-[10px] font-bold text-[#9A5B00]">
            集中候選
          </span>
        )}
      </div>
      <div className="space-y-0.5 text-zinc-700">
        <div>全市場 OI：<strong>{formatInt(row.open_interest)} 口</strong></div>
        <div>
          OI 日增減：<strong className={twDeltaColor(row.oi_change)}>{formatSignedInt(row.oi_change)} 口</strong>
        </div>
        <div>當日成交量：{formatInt(row.volume)} 口</div>
        <div>結算價：{row.settlement !== null ? formatNum(row.settlement, 1) : "—"}</div>
        <div>BS 估算 Delta：{row.est_delta.toFixed(3)}</div>
      </div>
    </div>
  );
}

function nearestStrike(strikes: StrikeRow[], spot: number | null): number | null {
  if (!spot || strikes.length === 0) return null;
  let best = strikes[0].strike;
  let bestDiff = Math.abs(best - spot);
  for (const s of strikes) {
    const d = Math.abs(s.strike - spot);
    if (d < bestDiff) {
      bestDiff = d;
      best = s.strike;
    }
  }
  return best;
}

const ContractSplitCard: React.FC<{ contract: ContractAnalysis; txSpot: number | null }> = ({
  contract,
  txSpot,
}) => {
  const { official: off, inferred: inf } = contract;
  const moneyness = formatMoneyness(inf.moneyness_pct);
  const atmStrike = nearestStrike(inf.chart_strikes, txSpot);

  return (
    <article className="overflow-hidden rounded-xl border border-[#E5E4DE] bg-white shadow-xs">
      <div className="grid grid-cols-1 lg:grid-cols-12">
        {/* LEFT COLUMN: OFFICIAL CONFIRMED */}
        <div className="border-b border-[#DCE5F0] bg-[#F4F7FB] p-5 lg:col-span-4 lg:border-r lg:border-b-0">
          <div className="flex items-center justify-between gap-2">
            <OfficialBadge />
            <span className="tabular-nums rounded bg-[#1E3A5F]/10 px-2 py-0.5 text-xs font-bold text-[#1E3A5F]">
              {off.taifex_contract}
            </span>
          </div>

          <h3 className="mt-3 text-base font-bold text-[#1E3A5F]">{off.name}</h3>
          <div className="mt-1 text-xs text-zinc-600 tabular-nums">
            契約代碼 {off.code} ・ {off.call_put === "C" ? "買權 (Call)" : "賣權 (Put)"} ・ 到期日{" "}
            {off.expiry_date || off.contract_ym}（剩 {off.days_to_expiry} 天）
          </div>

          <dl className="mt-4 space-y-3 border-t border-[#DCE5F0] pt-4 text-xs">
            <div className="flex items-baseline justify-between">
              <dt className="text-zinc-600">官方公布賣出口數</dt>
              <dd className="tabular-nums text-lg font-bold text-[#1E3A5F]">
                {formatInt(off.abs_qty)} 口
              </dd>
            </div>
            <div className="flex items-baseline justify-between">
              <dt className="text-zinc-600">較前日口數變化</dt>
              <dd className={`tabular-nums font-semibold ${twDeltaColor(off.qty_diff !== null ? -off.qty_diff : null)}`}>
                {off.qty_diff !== null
                  ? `${formatSignedInt(-off.qty_diff)} 口（空單淨變動）`
                  : "新契約 / 無前日部位"}
              </dd>
            </div>
            <div className="flex items-baseline justify-between">
              <dt className="text-zinc-600">官方選擇權權重 (Delta 調整後)</dt>
              <dd className="tabular-nums font-bold text-zinc-900">{formatPct(off.official_weight)}</dd>
            </div>
            <div className="flex items-baseline justify-between">
              <dt className="text-zinc-600">名目覆蓋權重 (未乘 Delta)</dt>
              <dd className="tabular-nums font-medium text-zinc-800">
                {off.nominal_weight_pct !== null ? formatPct(off.nominal_weight_pct) : "—"}
              </dd>
            </div>
            <div className="flex items-baseline justify-between">
              <dt className="text-zinc-600">官方權重反推平均 Delta</dt>
              <dd className="tabular-nums font-bold text-[#1E3A5F]">
                {off.official_implied_delta !== null ? off.official_implied_delta.toFixed(4) : "—"}
              </dd>
            </div>
          </dl>
        </div>

        {/* RIGHT COLUMN: INFERRED TAIFEX OI */}
        <div className="border-t-0 bg-[#FFFBF2] p-5 lg:col-span-8 lg:border-l-[1.5px] lg:border-dashed lg:border-[#E5B970]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <InferredBadge />
              <span className="text-xs font-semibold text-[#9A5B00]">
                期交所 {off.taifex_contract} Call 未平倉量交叉比對
              </span>
            </div>
            <span className="tabular-nums text-xs text-zinc-600">
              全市場 Call 總 OI：{formatInt(inf.total_market_oi)} 口
            </span>
          </div>

          <div className="mt-2.5 flex items-start gap-1.5 rounded-md border border-[#F2DFB8] bg-[#FEF6E6] px-3 py-2 text-[11px] text-[#854D0E]">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{inf.disclaimer}</span>
          </div>

          {inf.data_insufficient ? (
            <div className="mt-3 flex items-start gap-2 rounded-md border border-[#F8C9CE] bg-[#FDF2F2] px-3 py-2 text-xs text-[#C82333]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{inf.insufficient_reason}</span>
            </div>
          ) : inf.low_confidence && inf.confidence_reason ? (
            <div className="mt-3 flex items-start gap-2 rounded-md border border-[#F5C69A] bg-[#FFF4E8] px-3 py-2 text-xs text-[#9A4200]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{inf.confidence_reason}</span>
            </div>
          ) : null}

          {/* Strike OI Distribution Chart */}
          {inf.chart_strikes.length > 0 && (
            <div className="mt-4">
              <div className="mb-1.5 flex flex-wrap items-center justify-between text-xs text-zinc-600">
                <span>各履約價全市場 Call 未平倉分佈（深琥珀色為異常集中候選履約價）</span>
                {txSpot && (
                  <span className="tabular-nums font-medium text-zinc-800">
                    虛線：當日大台結算價 {formatInt(txSpot)}
                  </span>
                )}
              </div>
              <div className="h-[235px] w-full rounded-lg border border-[#EED9B0] bg-white p-2">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={inf.chart_strikes} margin={{ top: 24, right: 14, left: 0, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#F2EFE8" vertical={false} />
                    <XAxis
                      dataKey="strike"
                      tick={{ fontSize: 10, fill: "#52525B" }}
                      minTickGap={26}
                      interval="preserveStartEnd"
                      tickFormatter={(v: number) => `${Math.round(v / 100) / 10}k`}
                    />
                    <YAxis tick={{ fontSize: 10, fill: "#52525B" }} width={46} />
                    <Tooltip content={<StrikeTooltip />} />
                    {atmStrike !== null && (
                      <ReferenceLine
                        x={atmStrike}
                        stroke="#1E3A5F"
                        strokeDasharray="4 4"
                        label={{
                          value: "TX價位",
                          fill: "#1E3A5F",
                          fontSize: 10,
                          position: "top",
                          dy: -4,
                        }}
                      />
                    )}
                    <Bar dataKey="open_interest" radius={[3, 3, 0, 0]}>
                      {inf.chart_strikes.map((entry) => (
                        <Cell
                          key={entry.strike}
                          fill={entry.is_candidate ? "#D97706" : "#CBD5E1"}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {/* Candidate Strikes Table */}
          {inf.candidates.length > 0 && (
            <div className="mt-4 overflow-x-auto rounded-lg border border-[#EED9B0] bg-white">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#F2DFB8] bg-[#FAF6EC] text-zinc-600">
                  <tr>
                    <th className="px-3 py-2 font-semibold">候選履約價</th>
                    <th className="px-3 py-2 text-right font-semibold">全市場 OI</th>
                    <th className="px-3 py-2 text-right font-semibold">推估配置</th>
                    <th className="px-3 py-2 text-right font-semibold">日增減 ΔOI</th>
                    <th className="px-3 py-2 text-right font-semibold">成交量</th>
                    <th className="px-3 py-2 text-right font-semibold">結算價</th>
                    <th className="px-3 py-2 text-right font-semibold">推估 Delta</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F5F1E6] tabular-nums">
                  {inf.candidates.map((c) => (
                    <tr key={c.strike} className="hover:bg-[#FFFBF2]">
                      <td className="px-3 py-2 font-bold whitespace-nowrap text-[#9A5B00]">{formatInt(c.strike)}</td>
                      <td className="px-3 py-2 text-right font-semibold whitespace-nowrap text-zinc-900">
                        {formatInt(c.open_interest)} 口
                      </td>
                      <td className="px-3 py-2 text-right font-medium whitespace-nowrap text-[#1E3A5F]">
                        {c.allocated_lots !== undefined ? `${formatInt(c.allocated_lots)} 口` : "—"}
                      </td>
                      <td className={`px-3 py-2 text-right font-semibold whitespace-nowrap ${twDeltaColor(c.oi_change)}`}>
                        {formatSignedInt(c.oi_change)}
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap text-zinc-700">{formatInt(c.volume)}</td>
                      <td className="px-3 py-2 text-right whitespace-nowrap text-zinc-700">
                        {c.settlement !== null ? formatNum(c.settlement, 1) : "—"}
                      </td>
                      <td className="px-3 py-2 text-right font-medium whitespace-nowrap text-zinc-900">
                        {c.est_delta.toFixed(3)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Reconciliation Footer */}
          <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-lg border border-[#EED9B0] bg-white px-3 py-2">
              <div className="text-[11px] text-zinc-500">候選 OI 合計 vs 基金</div>
              <div className="tabular-nums text-xs font-bold whitespace-nowrap text-zinc-900">
                {formatInt(inf.candidate_oi_sum)} / {formatInt(off.abs_qty)} 口
              </div>
            </div>
            <div className="rounded-lg border border-[#EED9B0] bg-white px-3 py-2">
              <div className="text-[11px] text-zinc-500">比對差額 (市場-基金)</div>
              <div className="tabular-nums text-xs font-bold whitespace-nowrap text-[#9A5B00]">
                {formatSignedInt(inf.residual_diff)} 口
              </div>
            </div>
            <div className="rounded-lg border border-[#EED9B0] bg-white px-3 py-2">
              <div className="text-[11px] text-zinc-500">推估加權履約價</div>
              <div className="tabular-nums text-xs font-bold whitespace-nowrap text-zinc-900">
                {inf.weighted_avg_strike ? formatInt(inf.weighted_avg_strike) : "—"}
              </div>
            </div>
            <div className="rounded-lg border border-[#EED9B0] bg-white px-3 py-2">
              <div className="text-[11px] text-zinc-500">價內外 / 推估 Delta</div>
              <div className={`tabular-nums flex flex-wrap items-baseline gap-x-1 text-xs font-bold ${moneyness.tone}`}>
                <span className="whitespace-nowrap">{moneyness.label}</span>
                {inf.inferred_avg_delta !== null && (
                  <span className="whitespace-nowrap">(Δ {inf.inferred_avg_delta.toFixed(3)})</span>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </article>
  );
};

export const OptionsTab: React.FC<{ data: OptionsResponse }> = ({ data }) => {
  const { summary, contracts, tx_spot, futures_summary } = data;
  const overallMoneyness = formatMoneyness(summary.inferred_moneyness_pct);

  return (
    <div className="space-y-6">
      {/* Top comparison bar */}
      <section className="rounded-xl border border-[#E5E4DE] bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-zinc-900">
            期權部位彙總與期交所 OI 交叉對照
          </h2>
          <span className="tabular-nums text-xs text-zinc-600">
            當日大台結算價參考：{tx_spot ? formatInt(tx_spot) : "—"} 點
          </span>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-lg border border-[#C8D4E3] bg-[#F2F6FA] p-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs text-zinc-600">臺指期貨多單 (TX)</span>
              <OfficialBadge label="官方" />
            </div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="tabular-nums text-xl font-bold text-[#1E3A5F]">
                {futures_summary ? `${formatInt(futures_summary.tx_long_lots)} 口` : "—"}
              </span>
              {futures_summary?.tx_long_lots_diff !== null && futures_summary?.tx_long_lots_diff !== undefined && (
                <span className={`tabular-nums text-xs font-semibold ${twDeltaColor(futures_summary.tx_long_lots_diff)}`}>
                  {formatSignedInt(futures_summary.tx_long_lots_diff)}
                </span>
              )}
            </div>
            <div className="mt-0.5 tabular-nums text-xs text-zinc-600">
              {futures_summary ? (
                <>
                  權重 {formatPct(futures_summary.future_weight)} ・{" "}
                  {futures_summary.futures.length === 0
                    ? "無部位"
                    : futures_summary.futures.map((f, idx) => (
                        <span key={`${f.code}-${f.contract_ym}`}>
                          {idx > 0 ? " / " : ""}
                          {f.contract_ym}:{formatInt(f.qty)}
                        </span>
                      ))}
                </>
              ) : (
                "—"
              )}
            </div>
          </div>

          <div className="rounded-lg border border-[#C8D4E3] bg-[#F2F6FA] p-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs text-zinc-600">官方 Short Call 合計</span>
              <OfficialBadge label="官方" />
            </div>
            <div className="mt-1.5 tabular-nums text-xl font-bold text-[#1E3A5F]">
              {formatInt(summary.total_short_call_lots)} 口
            </div>
            <div className="mt-0.5 tabular-nums text-xs text-zinc-600">
              約當大台 {(summary.total_short_call_lots / 4).toLocaleString("en-US")} 口（上限 {formatPct(summary.taifex_50k_limit_pct, 1)}）
            </div>
          </div>

          <div className="rounded-lg border border-[#C8D4E3] bg-[#F2F6FA] p-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs text-zinc-600">官方權重 / 反推 Delta</span>
              <OfficialBadge label="官方" />
            </div>
            <div className="mt-1.5 tabular-nums text-xl font-bold text-[#1E3A5F]">
              {formatPct(summary.official_option_weight)}
            </div>
            <div className="mt-0.5 tabular-nums text-xs text-zinc-600">
              反推 Delta {summary.official_implied_delta !== null ? summary.official_implied_delta.toFixed(3) : "—"}
            </div>
          </div>

          <div className="rounded-lg border border-dashed border-[#E5B970] bg-[#FFFBF2] p-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs text-[#9A5B00]">推估加權平均履約價</span>
              <InferredBadge label="OI 推估" />
            </div>
            <div className="mt-1.5 tabular-nums text-xl font-bold text-zinc-900">
              {summary.inferred_weighted_strike ? formatInt(summary.inferred_weighted_strike) : "—"}
            </div>
            <div className={`mt-0.5 tabular-nums text-xs font-medium ${overallMoneyness.tone}`}>
              {overallMoneyness.label}
            </div>
          </div>

          <div className="rounded-lg border border-dashed border-[#E5B970] bg-[#FFFBF2] p-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs text-[#9A5B00]">OI 推估平均 Delta</span>
              <InferredBadge label="OI 推估" />
            </div>
            <div className="mt-1.5 tabular-nums text-xl font-bold text-[#9A5B00]">
              {summary.inferred_avg_delta !== null ? summary.inferred_avg_delta.toFixed(3) : "—"}
            </div>
            <div className="mt-0.5 tabular-nums text-xs text-zinc-600">
              淨有效曝險 {formatPct(summary.net_effective_exposure_pct)}
            </div>
          </div>
        </div>
      </section>

      {/* Per-contract split cards */}
      {contracts.length === 0 ? (
        <div className="rounded-xl border border-[#E5E4DE] bg-white p-10 text-center text-sm text-zinc-500">
          當日投資組合揭露無選擇權部位。
        </div>
      ) : (
        <div className="space-y-5">
          {contracts.map((c) => (
            <ContractSplitCard
              key={`${c.official.code}-${c.official.contract_ym}-${c.official.call_put}`}
              contract={c}
              txSpot={tx_spot}
            />
          ))}
        </div>
      )}
    </div>
  );
};
