export function formatInt(v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  return Math.round(v).toLocaleString("en-US");
}

export function formatSignedInt(v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  const rounded = Math.round(v);
  if (rounded === 0) return "0";
  return `${rounded > 0 ? "+" : ""}${rounded.toLocaleString("en-US")}`;
}

export function formatSharesInLots(shares: number | null | undefined): string {
  if (shares === null || shares === undefined || Number.isNaN(shares)) return "—";
  const lots = Math.round(shares / 1000);
  return `${lots.toLocaleString("en-US")} 張`;
}

export function formatSignedLots(shares: number | null | undefined): string {
  if (shares === null || shares === undefined || Number.isNaN(shares)) return "—";
  const lots = Math.round(shares / 1000);
  if (lots === 0) return "0 張";
  return `${lots > 0 ? "+" : ""}${lots.toLocaleString("en-US")} 張`;
}

export function formatPct(v: number | null | undefined, digits = 2, signed = false): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  const prefix = signed && v > 0 ? "+" : "";
  return `${prefix}${v.toFixed(digits)}%`;
}

export function formatNum(v: number | null | undefined, digits = 2, signed = false): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "—";
  const prefix = signed && v > 0 ? "+" : "";
  return `${prefix}${v.toFixed(digits)}`;
}

export function formatMoneyYiOrWan(twd: number | null | undefined, signed = false): string {
  if (twd === null || twd === undefined || Number.isNaN(twd)) return "—";
  const abs = Math.abs(twd);
  const sign = signed && twd > 0 ? "+" : twd < 0 ? "-" : "";
  if (abs >= 1e8) {
    return `${sign}${(abs / 1e8).toFixed(2)} 億`;
  }
  if (abs >= 1e4) {
    return `${sign}${Math.round(abs / 1e4).toLocaleString("en-US")} 萬`;
  }
  return `${sign}${Math.round(abs).toLocaleString("en-US")} 元`;
}

/** Taiwan market convention: positive = red (#C82333), negative = green (#0F7B4E). */
export function twDeltaColor(v: number | null | undefined): string {
  if (v === null || v === undefined || v === 0) return "text-zinc-600";
  return v > 0 ? "text-[#C82333]" : "text-[#0F7B4E]";
}

export function twDeltaBadge(v: number | null | undefined): string {
  if (v === null || v === undefined || v === 0) {
    return "bg-zinc-100 text-zinc-700 border-zinc-200";
  }
  return v > 0
    ? "bg-[#FDF2F2] text-[#C82333] border-[#F8C9CE]"
    : "bg-[#EFFAF4] text-[#0F7B4E] border-[#B8E5CF]";
}

export function formatMoneyness(pct: number | null | undefined): { label: string; tone: string } {
  if (pct === null || pct === undefined || Number.isNaN(pct)) {
    return { label: "—", tone: "text-zinc-500" };
  }
  if (Math.abs(pct) < 0.2) {
    return { label: `價平 (${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%)`, tone: "text-amber-700" };
  }
  if (pct > 0) {
    return { label: `價內 ${pct.toFixed(2)}%`, tone: "text-[#C82333]" };
  }
  return { label: `價外 ${Math.abs(pct).toFixed(2)}%`, tone: "text-[#0F7B4E]" };
}
