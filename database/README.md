# 雲端資料庫

`schema.sql` 是登入與雲端備份用到的完整資料庫結構（不含資料）：資料表、每個人只能讀寫自己資料的權限規則、保留舊備份的觸發程序，以及「刪除帳號」的函式。

## 在新的 Neon 專案重建

1. 建立 Neon 專案，在 Console 開啟 **Neon Auth** 與 **Data API**（結構會用到它們提供的 `neon_auth`、`authenticated` 與 `auth.user_id()`）。
2. 在 SQL Editor 貼上並執行 `schema.sql`。重複執行是安全的，不會刪除資料表或資料。
3. 在 Data API 頁面重新整理 schema cache。
4. 在 Neon Auth 設定 Google 登入，並把網站網址加入信任的網域。
   （選用）自訂驗證碼信件：在 Vercel 設定 `GMAIL_USER`、`GMAIL_APP_PASSWORD` 後，把 Neon Auth 的 `send.otp` webhook 指到 `https://<網站>/api/auth-email`。
5. 前端設定 `VITE_NEON_URL`（格式見 `.env.example`）後重新部署。

這些步驟只會重建結構。筆記資料要靠 Neon 自己的還原功能，或 App 內匯出的備份檔。

## 修改結構時

- 同一個 commit 裡更新 `schema.sql`，正式資料庫也要套用同樣的修改。
- **新的資料表一定要同時開啟 row-level security 並加上規則**：Neon 預設讓所有登入的人都能讀寫新資料表。

## 測試

`test/` 會在用完即丟的 Postgres 上建立整個結構並檢查規則，每次推送程式碼都會自動執行。**不要對 Neon 執行 `test/` 裡的檔案。**

```bash
createdb mindmap_test
psql -d mindmap_test -v ON_ERROR_STOP=1 -f database/test/stubs.sql -f database/schema.sql -f database/test/check.sql
```
