<p align="center">
  <img src="public/favicon.svg" width="72" height="72" alt="">
</p>

<h1 align="center">MindMapNote</h1>

<p align="center"><strong>把錄音整理成筆記和心智圖。</strong></p>

<p align="center">
  <a href="https://mindmapnote.vercel.app"><b>開始使用</b></a> ·
  <a href="docs/guide.zh-TW.md">使用說明</a> ·
  <a href="docs/data.zh-TW.md">資料與隱私</a> ·
  <a href="docs/development.zh-TW.md">開發說明</a>
</p>

<p align="center"><a href="README.md">English</a> · <b>繁體中文</b></p>

<p align="center">
  <a href="https://github.com/chienchitung/mind-map-note/actions/workflows/check.yml"><img alt="自動檢查狀態" src="https://github.com/chienchitung/mind-map-note/actions/workflows/check.yml/badge.svg?branch=main"></a>
  <a href="LICENSE"><img alt="MIT 授權" src="https://img.shields.io/badge/license-MIT-blue.svg"></a>
</p>

<p align="center">
  <a href="https://mindmapnote.vercel.app"><img src="docs/images/home-zh.webp" alt="首頁畫面：從錄音、逐字稿、筆記、並排心智圖到 AI 待辦" width="100%"></a>
</p>

上課、開會錄下來，AI 幫你寫成有標題、有重點的筆記。同一篇筆記也是一張心智圖，沒聽懂的地方，點逐字稿就能從那一句重聽。你也可以自己從頭寫，筆記會跟著帳號同步到每台裝置。

## 功能

- 🎙️ **錄音變筆記**：直接在瀏覽器錄音，或匯入音檔、影片，每個最大 500 MB。
- 🗺️ **一份內容，兩種看法**：標題和列點會即時變成心智圖，改其中一邊，另一邊就跟著改。有心智圖、邏輯圖、組織圖、樹狀圖四種版面。
- 🔁 **逐字稿可以重聽**：點時間，就從那一句開始播放。
- ✨ **AI 助手**：針對一篇筆記或整個資料夾摘要、出題、答疑，問資料夾時會附上出自哪一篇。
- ✍️ **格式化編輯或 Markdown**：支援圖片、數學公式和程式碼上色。
- ✅ **待辦可以打勾**：在筆記或心智圖上都能勾，心智圖會顯示完成幾項；會議整理出來的待辦會自動附上勾選框。
- 📖 **沉浸閱讀**：一鍵收起其他介面，只留下筆記。
- ☁️ **跨裝置同步**：兩台裝置同時改會自動合併，登入後直接打開上次看的筆記。
- 📴 **離線可用**：可以安裝到手機或電腦，沒有網路也能繼續寫。
- 🔍 **全文搜尋**：按 `⌘K`，只記得幾個字也找得到。
- 📤 **隨時帶走**：匯出成 Markdown、PDF 或 JPG，也能把全部筆記備份成一個檔案。

完整功能和鍵盤快捷鍵見[使用說明](docs/guide.zh-TW.md)。

## 快速開始

1. 打開 [mindmapnote.vercel.app](https://mindmapnote.vercel.app)，用 Google 或 Email 註冊，就能寫筆記、看心智圖。
2. 想用 AI 和錄音，要填入你自己的金鑰，第一次按麥克風時會帶你設定，兩個都有免費額度：
   - [Gemini](https://aistudio.google.com/apikey)：整理筆記、回答問題。
   - [Groq](https://console.groq.com/keys)：把錄音轉成文字。
3. 按麥克風開始錄音，停止後就會自動產生筆記。

MindMapNote 目前免費。

## 畫面

### 口語變成重點

會議上講的一段話，和整理出來的筆記。

<p align="center">
  <img src="docs/images/compare-zh.webp" alt="左邊是劃掉贅字的口語內容，右邊是整理成三件待辦的筆記" width="720">
</p>

### 當成筆記寫

像 Word 一樣按按鈕設定格式，也可以切換成 Markdown。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/landing/write-zh-dark.webp">
    <img src="public/landing/write-zh-light.webp" alt="筆記編輯畫面，有標題、列點和待辦" width="720">
  </picture>
</p>

### 並排查看筆記與心智圖

在電腦上，一邊編輯筆記，一邊從心智圖看整場會議的脈絡。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/landing/split-zh-dark.webp">
    <img src="public/landing/split-zh-light.webp" alt="會議筆記與心智圖並排顯示" width="720">
  </picture>
</p>

### 換成心智圖看

標題和列點會變成分支，改其中一邊，另一邊就跟著改。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/landing/map-zh-dark.webp">
    <img src="public/landing/map-zh-light.webp" alt="一篇會議筆記的心智圖" width="720">
  </picture>
</p>

### 哪一句都能重聽

逐字稿會標出正在播放的句子，並跟著捲動。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/landing/voice-zh-dark.webp">
    <img src="public/landing/voice-zh-light.webp" alt="逐字稿畫面，正在播放的那一句有標示，下方是播放器" width="720">
  </picture>
</p>

### 針對筆記發問

考試前叫它出題考你，開完會叫它列出待辦。當待辦能對應到逐字稿中的唯一一句話時，點選時間就能重聽當時的討論。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/landing/ai-zh-dark.webp">
    <img src="public/landing/ai-zh-light.webp" alt="筆記旁的 AI 助手，依照筆記列出還沒完成的待辦" width="720">
  </picture>
</p>

### 手機上也好讀

打開筆記時是閱讀狀態，不會誤觸改到內容，按「編輯」才開始改。點一下就能切換成心智圖，用由上往下讀的樹狀圖呈現。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/landing/phone-zh-dark.webp">
    <img src="public/landing/phone-zh-light.webp" alt="手機上閱讀筆記的畫面" width="220">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/landing/phone-map-zh-dark.webp">
    <img src="public/landing/phone-map-zh-light.webp" alt="同一篇筆記在手機上的樹狀圖" width="220">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/landing/phone-ai-zh-dark.webp">
    <img src="public/landing/phone-ai-zh-light.webp" alt="手機上的 AI 助手" width="220">
  </picture>
</p>

## 你的資料

筆記存在你的瀏覽器和雲端帳號，權限規則會擋下其他帳號，但筆記沒有另外加密。錄音檔保存在你錄音的那個瀏覽器，除非你連結自己的 Google 雲端硬碟來備份。

使用 AI 功能時，內容才會送到 Google Gemini 和 Groq。錄音會先經過本專案的伺服器再送到 Groq，處理完就刪除。詳見[資料說明](docs/data.zh-TW.md)和[隱私權政策](https://mindmapnote.vercel.app/privacy.html)。

## 在本機執行

需要 Node.js 22 以上。

```bash
git clone https://github.com/chienchitung/mind-map-note.git
cd mind-map-note
npm install
npm run dev
```

開啟 `http://localhost:3000`。錄音功能還需要執行 `backend/` 的音檔服務，做法和部署、測試一起寫在[開發說明](docs/development.zh-TW.md)。

使用 React、TypeScript、Vite、Tailwind CSS、D3、Tiptap、Neon 和 FastAPI 開發。

## 參與

發現問題或有想法，歡迎[開 issue](https://github.com/chienchitung/mind-map-note/issues)。送出 pull request 前，請先執行 `npm run typecheck` 和 `npm test`。

## 授權

[MIT](LICENSE)
