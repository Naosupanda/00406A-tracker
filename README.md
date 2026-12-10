# 00406A 每日持股與選擇權追蹤儀表板

追蹤 **中信台灣主動式高股息 ETF（00406A）** 每日官方揭露之成分股變化、台指期（TX）部位、賣出買權（Short Call）與台灣期交所台指選擇權（TXO）未平倉交叉比對的本地端儀表板工具。

## 主要功能

- **總覽儀表板（Overview）**：檢視每日淨值日期、成分股總市值與期權部位摘要。
- **成分股變化追蹤（Stocks）**：每日持股明細與前一日增減張數／權重變化比對，支援個股歷史持股走勢查詢。
- **期權部位分析（Options）**：追蹤 ETF 持有之台指期（TX）與賣出買權（Short Call）部位，並與 TAIFEX TXO 未平倉數據交叉比對。
- **一鍵與排程同步**：支援頁面手動「立即同步」，或透過 Windows 工作排程於每日收盤後自動抓取最新公開資料。

## 技術架構

- **後端**：Python + FastAPI + SQLite（資料儲存於本地 `data/tracker.db`）
- **前端**：React + TypeScript + Vite + Tailwind CSS + Recharts

## 環境需求

- Python 3.10+
- Node.js 18+（用於建置前端畫面）

## 快速開始

### 1. 取得專案並安裝相依套件

```bash
git clone https://github.com/dtes40603-png/00406A-tracker.git
cd 00406A-tracker

# 安裝後端 Python 套件
pip install -r requirements.txt

# 安裝並建置前端畫面
cd frontend
npm install
npm run build
cd ..
```

### 2. 啟動儀表板

- **Windows 使用者**：直接雙擊 `start.bat` 或執行 `.\start.ps1`（若尚未建置前端，`start.ps1` 會自動協助執行 `npm install` 與 `npm run build`），啟動後會自動開啟 `http://localhost:8000`（同時顯示同區網手機可連線的 Wi-Fi 網址）。
- **手動啟動**：
  ```bash
  python -m uvicorn backend.main:app --host 0.0.0.0 --port 8000
  ```

### 3. 首次同步資料

啟動後打開網頁右上角點擊「**立即同步**」，或於終端機執行：

```bash
python -m backend.sync --days 5
```

### 4. 設定每日自動排程（Windows 選用）

若希望週一至週五 `19:15` 自動同步最新資料，可在專案根目錄執行：

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\register_task.ps1
```

## 專案目錄結構

```text
00406A-tracker/
├── backend/          # FastAPI 伺服器、資料爬蟲、SQLite 資料庫與分析邏輯
├── frontend/         # React + Vite 前端儀表板
├── scripts/          # Windows 排程註冊與外掛建置腳本
├── tests/            # 後端與 MCP 外掛驗證腳本
├── DESIGN.md         # 系統設計文件
├── requirements.txt  # Python 相依套件清單
├── start.bat         # Windows 一鍵啟動批次檔
└── start.ps1         # PowerShell 啟動腳本
```

## 免責聲明

本專案所有數據皆擷取自投信與期交所等公開資訊，僅供個人數據整理與研究參考之用，**不構成任何投資建議或買賣依據**。使用者應自行評估投資風險並自負盈虧。

## License

本專案採用 [MIT License](LICENSE) 授權。
