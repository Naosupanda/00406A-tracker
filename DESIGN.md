# 00406A Daily Holdings & Options Tracker — Design System (`DESIGN.md`)

## 1. Design Direction & Aesthetic Tone
- **Theme**: Editorial Financial Precision (Light Mode primary). Warm alabaster paper canvas (`#F7F6F2`) paired with crisp white elevated surfaces (`#FFFFFF`) and subtle stone borders (`#E5E4DE`). Zero generic purple gradients or dark-mode neon clutter.
- **Typography**:
  - Primary UI & CJK: `"Noto Sans TC"`, `"PingFang TC"`, `"Microsoft JhengHei"`, system sans.
  - Numeric / Tabular: `"JetBrains Mono"`, `"IBM Plex Mono"`, `"Noto Sans TC"`, monospace fallback, ALWAYS with `font-variant-numeric: tabular-nums` on every financial number, percentage, lot count, price, and table column so digits align vertically.
- **Taiwan Market Color Semantics**:
  - **Increase / Gain / Positive / Inflow (紅增・紅漲)**: `#C82333` text, `#FDF2F2` tint, `#F8C9CE` border.
  - **Decrease / Reduction / Negative / Outflow (綠減・綠跌)**: `#0F7B4E` text, `#EFFAF4` tint, `#B8E5CF` border.
  - **Neutral / Unchanged**: `#52525B` text, `#F4F4F5` surface.

## 2. Core Visual Grammar: Official vs. Inferred Separation
This distinction is mandatory across every card, table, badge, and chart:
1. **官方確認 (Official Confirmed — CTBC Investments)**
   - Deep Navy / Slate-Indigo accent (`#1E3A5F`), solid border (`1px solid #C8D4E3`), soft navy tint header (`#F2F6FA`), crisp solid badge `官方確認`.
   - Used exclusively for: NAV, fund size, stock holdings, TX futures lots & weights, official short-call contracts/lots/weights, and official implied average Delta.
2. **全市場 OI 推估 (Inferred from TAIFEX Market OI)**
   - Warm Amber / Ochre accent (`#9A5B00`), **dashed border** (`1.5px dashed #E5B970`), warm cream tint (`#FFFBF2`), amber badge `全市場 OI 推估`.
   - Must always carry an explicit single-line disclaimer explaining that TAIFEX OI represents whole-market open interest rather than confirmed fund-level strikes, and clearly show reconciliation residuals or insufficient-data warnings.

## 3. Layout & Density
- **Header**: Sticky compact bar (`max-w-[1360px] mx-auto`), title `00406A 主動中信台灣收益 — 每日部位追蹤`, date selector showing `淨值日 (對應公告日)`, `立即同步` button with loading state & last-synced timestamp, and 3 crisp tabs: `總覽與風險`, `每日持股變化`, `選擇權與 OI 比對`.
- **Responsive Grids**:
  - Desktop (`>=1024px`): 2-column / 4-column balanced cards, side-by-side Official vs. Inferred split cards on Tab 3.
  - Mobile (`<768px`): Single-column stacked cards, horizontal-scrollable data tables with sticky first column (stock code/name or strike), minimum 44px touch targets on interactive tabs, buttons, and table rows.
- **Accessibility & Contrast**:
  - Body text `#18181B` on `#FFFFFF` / `#F7F6F2` (>14:1 contrast).
  - Secondary labels `#52525B` (>7:1 contrast).
  - Never rely solely on color for meaning: pair red/green with `+`/`-` signs and explicit labels (`新增`/`出清`, `加碼`/`減碼`).
