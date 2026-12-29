# 開發說明

[English](development.md) | 繁體中文

## 快速開始

**環境需求：** Node.js 22 以上

```bash
# 1. 安裝套件
npm install

# 2. 啟動開發伺服器
npm run dev
```

開啟瀏覽器並登入後即可使用。想啟用 AI 學習夥伴的話，點擊右上角的設定 (⚙️) 圖示，貼上你自己的 [Gemini API 金鑰](https://aistudio.google.com/apikey) 即可 —— 金鑰不會被打包進程式碼；它會存到你的帳號，換裝置就不用重新輸入。這一步是選用的，不影響編輯器、心智圖、檔案總管等其他功能。

想啟用語音筆記功能，除了 Gemini 金鑰之外，還需要在同一個設定頁面貼上 [Groq API 金鑰](https://console.groq.com/keys)（儲存方式同上）。點擊頂欄的麥克風圖示即可開始錄音，停止後會自動上傳並轉錄成逐字稿、生成一篇新筆記。也可以直接上傳音訊或**影片**檔案，最大 500 MB（影片會由後端自動抽出音軌再轉錄，無需另外轉檔）。錄音時可以選擇同時擷取分享分頁的聲音（例如視訊會議對話）並保留畫面影像：影片中出現過的每一頁投影片會依時間放進筆記的對應段落，AI 沒放到的集中在最後的「其他畫面」（匯入影片檔也一樣，辨識全在瀏覽器裡進行）；錄好或轉錄失敗時，都能直接下載原始檔案留存。

語音筆記功能需要 `backend/` 底下的音檔處理後端服務同時執行（負責音檔正規化、切割與呼叫 Groq），本機開發時另開一個終端機執行：

```bash
cd backend
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

前端開發網址是 `http://localhost:3000`，預設會連到 `http://localhost:8000`；若後端跑在別的位置，複製一份 `.env.example` 成 `.env` 並修改 `VITE_BACKEND_URL`。正式部署時，後端可部署到 [Render](https://render.com/)（見專案根目錄的 `render.yaml`），前端則設定 `VITE_BACKEND_URL` 指向部署後的後端網址，並在後端的 `ALLOWED_ORIGINS` 設定前端的完整網址（例如 `https://mindmapnote.vercel.app`）。

錄音備份到 Google 雲端硬碟需要一個 Google OAuth 用戶端 ID（`VITE_GOOGLE_CLIENT_ID`，不是密鑰）：在 Google Cloud 啟用 Google Drive API、於 OAuth 同意畫面加入 `drive.file` 範圍，並把網站網址加進「已授權的 JavaScript 來源」。想讓使用者只需連結一次，再把同一個用戶端的密鑰設為 Vercel 環境變數 `GOOGLE_CLIENT_SECRET`（只放在 Vercel），並把同意畫面發布為正式版（測試狀態下授權 7 天就會失效）；沒有設定時，每小時要重新授權一次。AI 金鑰的加密也用它：沒有設定時，金鑰只留在使用者的裝置、不存到帳號；更換它之後，已存的金鑰會由仍保有金鑰的裝置重新存一次，雲端硬碟則要重新連結。

## 其他指令

```bash
npm run build    # 建置正式版
npm run preview  # 預覽建置後的成果
npm run typecheck  # 型別檢查
npm run screenshots  # 介面改版後，重拍介紹首頁用的畫面（public/landing）和 README 的圖（docs/images）
npm test         # 自動測試（第一次要先執行 npx playwright install chromium）
```

測試使用模擬的雲端，不會連到真正的資料庫。每次推送到 GitHub 都會自動執行型別檢查、前端測試、後端測試與資料庫規則檢查（`.github/workflows/check.yml`）。

雲端資料庫的結構與重建步驟見 [`database/README.md`](../database/README.md)。

## 技術棧

[React 19](https://react.dev/) · [TypeScript](https://www.typescriptlang.org/) · [Vite](https://vite.dev/) · [Tailwind CSS](https://tailwindcss.com/) · [D3.js](https://d3js.org/)（心智圖版面運算與互動）· [marked](https://marked.js.org/) + [DOMPurify](https://github.com/cure53/DOMPurify)（Markdown 預覽）· [@google/genai](https://ai.google.dev/)（AI 學習夥伴、語音筆記生成）· [Groq](https://groq.com/)（語音轉錄）· [Tiptap](https://tiptap.dev/)（格式化編輯）· [Neon](https://neon.tech/)（登入、雲端資料庫）· [FastAPI](https://fastapi.tiangolo.com/)（語音處理後端）· [vite-plugin-pwa](https://vite-pwa-org.netlify.app/)（可安裝、離線支援）

[← 回到 README](../README.zh-TW.md)
