<div align="center">

<img src="public/favicon.svg" width="64" height="64" alt="MindMapNote logo" />

# MindMapNote

**用 Markdown 寫筆記，自動整理成心智圖。**

一款極簡的筆記工具：你只管寫，階層結構會即時長成可互動的心智圖 —— 不需要額外拖拉節點、不需要學新語法。用 Google 或 Email 登入後，筆記會跟著帳號同步到每台裝置。

<img src="docs/screenshot-mindmap.png" alt="MindMapNote screenshot" width="100%" />

</div>

## 特色功能

- **Markdown 即心智圖** — 用標題 (`#`) 和列表 (`-`) 撰寫筆記，畫面即時轉換成階層式心智圖，三種版面（心智圖 / 邏輯圖 / 組織圖）可切換。
- **雙向編輯** — 在編輯器改文字，或直接在心智圖上雙擊節點重新命名，兩邊即時同步。
- **檔案總管 + 大綱** — 合併成同一個側邊欄，用頁籤切換：瀏覽所有筆記，或依標題層級瀏覽目前筆記的大綱並跳轉到對應行，任何檢視模式下都能使用。
- **響應式 / 行動裝置友善** — 手機上頂欄只有一排，閱讀時往下捲會自動收起；打字時格式按鈕會出現在鍵盤上方，其他功能收在「⋯」選單。
- **全文搜尋** — 跨所有筆記搜尋，依日期分組並顯示比對片段，一鍵跳轉 (`⌘K`)。
- **圖片支援** — 貼上或拖曳圖片直接插入筆記與心智圖節點。
- **匯出** — 筆記匯出成 `.md`，心智圖匯出成高解析度 `.jpg`。
- **復原 / 重做** — 完整的編輯歷史，`⌘Z` / `⌘⇧Z`。
- **深色模式與語言** — 預設自動跟隨裝置的深淺色與語言，也可以在設定中固定。
- **AI 學習夥伴（選用）** — 串接 Google Gemini，針對目前筆記內容摘要、出題、答疑。使用你自己的金鑰，也可以完全不用。
- **語音筆記（選用）** — 用麥克風錄音，或直接上傳音檔／影片（最大 500 MB），交由後端（`backend/`）處理音檔並透過 Groq 轉成逐字稿，再由 Gemini 自動整理成一篇結構化筆記。面板可以縮小到背景，轉錄與生成完成後會自動建立筆記並提示，不需要一直盯著等待。原始錄音與逐字稿會完整保留在本機瀏覽器（IndexedDB）裡以便日後核對，「錄音」分頁可查看目前佔用空間並隨時清除；在一台裝置刪除，其他裝置也會一起刪除。
- **登入與跨裝置同步** — 需要登入才能使用（Google 或 Email，忘記密碼可用信箱驗證碼重設）。筆記會自動備份到雲端並同步到其他裝置；登出時會清除這台裝置上的筆記。兩台裝置同時編輯會自動合併；同一篇都改過時，兩個版本都會保留。雲端另外保留最近 30 份較早的備份，也可以隨時在 App 內刪除帳號與所有雲端資料。
- **備份與還原** — 在「帳號與備份」一鍵把整個工作區（所有筆記、資料夾、圖片）匯出成單一 JSON 檔，換裝置、重灌瀏覽器前都能先備份，也能隨時匯入還原。
- **可安裝、支援離線** — 支援加入手機主畫面或電腦桌面當作獨立 App 開啟，離線時也能繼續編輯筆記。

## 你的資料存在哪裡

| | 這個瀏覽器 | 雲端資料庫 |
| --- | --- | --- |
| 筆記、資料夾、圖片 | ✓ | ✓ |
| 語音筆記的逐字稿 | ✓ | ✓ |
| Gemini、Groq 金鑰 | ✓ | ✓（加密） |
| 外觀（自動、淺色、深色） | ✓ | ✓ |
| 語音筆記的錄音檔 | ✓ | —（可備份到使用者自己的 Google 雲端硬碟） |
| 每篇筆記的版本紀錄 | ✓ | — |

登出時，這個瀏覽器裡的資料會全部清除，再次登入時從雲端取回。版本紀錄和沒有備份到 Google 雲端硬碟的錄音檔無法取回，登出前若有這類錄音檔會先提醒。登出或刪除帳號只清除目前這台裝置，其他裝置上的資料要在那台裝置登出才會清除。

雲端資料庫（[Neon](https://neon.tech/)）設有權限規則，每個帳號只能讀寫自己的資料。金鑰會先由網站伺服器加密再存入（`api/settings.ts`），只看資料庫無法還原；加密用的密鑰只在 Vercel，所以同時管理網站伺服器的人技術上仍能解開。筆記**沒有**另外加密，管理資料庫的人技術上看得到。

錄音檔的備份是選用的：連結後由瀏覽器直接上傳到使用者自己的 Google 雲端硬碟，只申請 `drive.file` 權限（只能存取本 App 建立的檔案）。不連結的話，錄音檔只存在瀏覽器。

使用 AI 功能時，資料也會送到以下服務，不用這些功能就不會送出：

- **AI 學習夥伴**：目前的筆記內容與你的提問，由瀏覽器直接送到 Google Gemini。
- **語音筆記**：音檔與 Groq 金鑰會送到本專案的後端，由後端轉交 Groq 轉成逐字稿，處理完即刪除、不留存；逐字稿再由瀏覽器送到 Google Gemini 整理。

網站使用 Vercel Analytics 統計瀏覽量。

## 技術棧

[React 19](https://react.dev/) · [TypeScript](https://www.typescriptlang.org/) · [Vite](https://vite.dev/) · [Tailwind CSS](https://tailwindcss.com/) · [D3.js](https://d3js.org/)（心智圖版面運算與互動）· [marked](https://marked.js.org/) + [DOMPurify](https://github.com/cure53/DOMPurify)（Markdown 預覽）· [@google/genai](https://ai.google.dev/)（AI 學習夥伴、語音筆記生成）· [Groq](https://groq.com/)（語音轉錄）· [Tiptap](https://tiptap.dev/)（格式化編輯）· [Neon](https://neon.tech/)（登入、雲端資料庫）· [FastAPI](https://fastapi.tiangolo.com/)（語音處理後端）· [vite-plugin-pwa](https://vite-pwa-org.netlify.app/)（可安裝、離線支援）

## 快速開始

**環境需求：** Node.js 22 以上

```bash
# 1. 安裝套件
npm install

# 2. 啟動開發伺服器
npm run dev
```

開啟瀏覽器並登入後即可使用。想啟用 AI 學習夥伴的話，點擊右上角的設定 (⚙️) 圖示，貼上你自己的 [Gemini API 金鑰](https://aistudio.google.com/apikey) 即可 —— 金鑰不會被打包進程式碼；它會存到你的帳號，換裝置就不用重新輸入。這一步是選用的，不影響編輯器、心智圖、檔案總管等其他功能。

想啟用語音筆記功能，除了 Gemini 金鑰之外，還需要在同一個設定頁面貼上 [Groq API 金鑰](https://console.groq.com/keys)（儲存方式同上）。點擊頂欄的麥克風圖示即可開始錄音，停止後會自動上傳並轉錄成逐字稿、生成一篇新筆記。也可以直接上傳音訊或**影片**檔案，最大 500 MB（影片會由後端自動抽出音軌再轉錄，無需另外轉檔）。錄音時可以選擇同時擷取分享分頁的聲音（例如視訊會議對話）並保留畫面影像；錄好或轉錄失敗時，都能直接下載原始檔案留存。

語音筆記功能需要 `backend/` 底下的音檔處理後端服務同時執行（負責音檔正規化、切割與呼叫 Groq），本機開發時另開一個終端機執行：

```bash
cd backend
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

前端開發網址是 `http://localhost:3000`，預設會連到 `http://localhost:8000`；若後端跑在別的位置，複製一份 `.env.example` 成 `.env` 並修改 `VITE_BACKEND_URL`。正式部署時，後端可部署到 [Render](https://render.com/)（見專案根目錄的 `render.yaml`），前端則設定 `VITE_BACKEND_URL` 指向部署後的後端網址，並在後端的 `ALLOWED_ORIGINS` 設定前端的完整網址（例如 `https://mindmapnote.vercel.app`）。

錄音備份到 Google 雲端硬碟需要一個 Google OAuth 用戶端 ID（`VITE_GOOGLE_CLIENT_ID`，不是密鑰）：在 Google Cloud 啟用 Google Drive API、於 OAuth 同意畫面加入 `drive.file` 範圍，並把網站網址加進「已授權的 JavaScript 來源」。想讓使用者只需連結一次，再把同一個用戶端的密鑰設為 Vercel 環境變數 `GOOGLE_CLIENT_SECRET`（只放在 Vercel），並把同意畫面發布為正式版（測試狀態下授權 7 天就會失效）；沒有設定時，每小時要重新授權一次。AI 金鑰的加密也用它：沒有設定時，金鑰只留在使用者的裝置、不存到帳號；更換它之後，已存的金鑰會由仍保有金鑰的裝置重新存一次，雲端硬碟則要重新連結。

### 其他指令

```bash
npm run build    # 建置正式版
npm run preview  # 預覽建置後的成果
npm run typecheck  # 型別檢查
npm test         # 自動測試（第一次要先執行 npx playwright install chromium）
```

測試使用模擬的雲端，不會連到真正的資料庫。每次推送到 GitHub 都會自動執行型別檢查、前端測試、後端測試與資料庫規則檢查（`.github/workflows/check.yml`）。

雲端資料庫的結構與重建步驟見 [`database/README.md`](database/README.md)。

## 鍵盤快捷鍵

| 功能 | 快捷鍵 |
| --- | --- |
| 切換編輯 / 預覽 / 心智圖視圖 | `⌘1` / `⌘2` / `⌘3` |
| 搜尋筆記 | `⌘K` |
| 在目前筆記中尋找與取代 | `⌘⌥F`（Windows：`Ctrl+H`） |
| 復原 / 重做 | `⌘Z` / `⌘⇧Z` |
| 心智圖：導航節點 | `↑` `↓` `←` `→` |
| 心智圖：編輯選定節點 | `Enter` |
| 心智圖：展開 / 折疊節點 | `Space` |
| 心智圖：縮放 | `⌘+` / `⌘-` / `⌘0` |

應用程式內按 `?` 可隨時打開完整的快捷鍵說明。

## License

本專案採用 [MIT License](LICENSE) 授權。
