import React from "react";
import { ShieldCheck, Sparkles } from "lucide-react";

export const OfficialBadge: React.FC<{ label?: string }> = ({ label = "官方確認" }) => (
  <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[#1E3A5F] px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-white">
    <ShieldCheck className="h-3 w-3 shrink-0" />
    {label}
  </span>
);

export const InferredBadge: React.FC<{ label?: string }> = ({ label = "全市場 OI 推估" }) => (
  <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[#E5B970] bg-[#FEF3C7] px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-[#9A5B00]">
    <Sparkles className="h-3 w-3 shrink-0" />
    {label}
  </span>
);
