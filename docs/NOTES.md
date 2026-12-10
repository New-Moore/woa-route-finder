# WoA 航線利潤查詢：資料更新與網站重製筆記

2026-12-10

## 總覽

航線資料原本停在 2026-05-23 的快照，現在更新到遊戲 3.8.4 版。專案也重製成自己的雙語網站，每週自動同步社群資料。

| 項目 | 結果 |
| --- | --- |
| 網站 | [new-moore.github.io/woa-route-finder](https://new-moore.github.io/woa-route-finder/) |
| Repo（公開，MIT） | [New-Moore/woa-route-finder](https://github.com/New-Moore/woa-route-finder) |
| 介面語言 | 繁體中文、English（右上角切換） |
| 網站資料量 | 280,169 條有利潤數據的航線、19 個出發機場、124 種機型 |
| 舊桌面版 | 換上新資料的 exe，原版留作 `ARPA_Route_Finder_v4.0_舊資料.exe` |
| 本機位置 | 舊專案 `D:\ARPA_Route_Finder`；新網站 `D:\ARPA_Route_Finder\woa-route-finder` |

## 原本的 ARPA Route Finder

原版把資料打包在 exe 裡，`git pull` 只會更新程式碼，所以資料一直停在 2026-05-23。

- 原專案：[hjtr7mymht-dot/ARPA-FOR-WOA](https://github.com/hjtr7mymht-dot/ARPA-FOR-WOA)，最新發行版是 v4.0，作者 2026-05-24 之後就沒再更新。
- 本機 exe 和 v4.0 發行版的 SHA-256 完全相同。也就是說程式已經是最新版，但資料是舊的。
- 執行 exe 時，程式只讀 exe 自己解壓到暫存資料夾（`sys._MEIPASS`）的資料庫，所以放在 exe 旁邊的新資料庫不會被讀到。
- 舊資料：227,020 條航線、17 個出發機場、102 種機型；內嵌的 Excel 建立於 2026-05-23。
- 程式裡的「狀態」欄，存的其實是社群回報者的名字。
- 授權有矛盾：LICENSE 檔是 GPL-3.0，README 卻寫 MIT。

## 資料來源：ARPA 社群試算表

ARPA 是「Airliner Routes and Profits」的縮寫，由 Geoball_TA（Discord：geoball_ta）和 65 位玩家共同維護，目前對應遊戲 3.8.4 版。

| 試算表 | 內容 | 連結 |
| --- | --- | --- |
| WoA 3.8.4 - Airliner Routes and Profits | 主表；Home Page 頁連到各機型系列表 | [開啟](https://docs.google.com/spreadsheets/d/1xPZPF4k-sLj20lAuRMT21fLLYmIyF7JqoBsyEC1a8R4) |
| ARP - 〈機型系列〉（27 份） | 每個機型一頁，列出所有航線與利潤 | 從主表 Home Page 連過去 |
| WoA 3.8.4 - Airport and Aircraft Information | 機型規格（Aircraft Data 頁） | [開啟](https://docs.google.com/spreadsheets/d/1V04Q9GKeIygvsvf3liABDgYxv-Rd5RHDGXCSCMLd_x4) |

**怎麼找到的**：在 [WoA 官方論壇](https://forum.worldofairports.com/) 搜尋 profit sheet，再比對貢獻者的名字確認是同一份資料。

**怎麼下載**：在試算表網址後面接 `/export?format=xlsx`。下載下來的檔名就帶有遊戲版本號。

每個機型分頁的欄位和意思：

| 試算表欄位 | 意思 |
| --- | --- |
| Status | 回報者名字（空白表示還沒有實測） |
| From / To / Destination / Country | 出發、到達、城市、國家 |
| Distance、Roundtrip Time | 距離（NM）、往返時間 |
| E / B / F（貨機為 C / B / F） | 最佳座位配置；貨機的 C 是載貨量（kg） |
| Lower Bound | 遊戲內顯示的預估利潤（下限） |
| Revenue、Profit、Profit Per Hour | 校正後的往返營收、往返淨利、每小時淨利 |
| Revenue 1–4、Mean Revenue、Mean Profit | 玩家四次實測的營收，以及平均值 |

處理規則：

- 跳過標「(Pre-3.x.x)」的分頁，那是遊戲改版前的舊數字。
- 跳過 Playsheet、Aircraft Data 這類不是機型的分頁。
- 網站版不收沒有 Profit 的航線，大約 7 萬條，是社群還沒算出來的。

## 舊桌面版的更新

舊桌面版換上了新資料：352,052 條航線、131 種機型，新增 YVR、ZRH 兩個出發機場。改動在本機分支 `update-arpa-data`（commit `603b39b`），沒有推到 GitHub。

| 檔案 | 改動 |
| --- | --- |
| `tools/build_database.py` | 新增；下載試算表並重建 `arpa_database.db`，沿用原程式的資料表結構 |
| `arpa_route_finder.py` | 優先讀 exe 旁邊的 `arpa_database.db`；狀態列顯示資料更新日期 |
| `arpa_route_finder.spec` | Excel 備用檔存在時才打包，exe 從 80 MB 變成 58 MB |
| `README.md` | 補上更新資料的步驟 |

注意：

- `main` 分支保持跟原作者一致。要拿作者的更新時，先在 `main` 執行 `git pull`，再合併進 `update-arpa-data`。
- `.venv`、資料庫、exe 和下載暫存都列在 `.git/info/exclude` 裡，不進版控。
- 新 exe 沒有直接打開驗證過。我是用 Python 執行同一份程式測試的，也確認了 exe 裡確實包含新資料庫。

## 新網站 woa-route-finder

新網站是從頭重寫的靜態網頁，沒有沿用原作者的任何程式碼，程式碼採用 MIT 授權。

功能：

- 介面有繁體中文和英文兩種，右上角切換。網站會記住你的選擇，網址加上 `lang=en` 可以直接開英文版。
- 篩選條件：出發機場、目的地（代碼、城市或國家，中英文都可以）、機型、製造商、客機／貨機、尺寸等級、距離、只看實測。
- 點欄位標題排序，預設依每小時淨利排序。
- 點任一條航線會打開側邊欄，顯示利潤細節、同航線所有機型的比較，以及機型規格。
- 篩選條件會寫進網址，可以直接分享；可以匯出 CSV；支援手機，也跟隨系統的深色／淺色模式。

| 檔案 | 用途 |
| --- | --- |
| `scripts/build_data.py` | 下載社群試算表，轉成網站用的 JSON |
| `site/index.html` | 頁面結構 |
| `site/css/style.css` | 樣式 |
| `site/js/app.js` | 篩選、排序、詳情、匯出 |
| `site/js/i18n.js` | 中英文介面文字 |
| `site/data/` | 產生出來的資料，不進版控 |
| `.github/workflows/update-and-deploy.yml` | 自動更新與部署 |

資料格式：

- `meta.json`：建置時間、遊戲版本、機場名稱與國家代碼、機型規格、貢獻者名單，大約 105 KB。
- `routes/<出發機場>.json`：每個機場一個檔，平均大約 1 MB。網頁只會載入你選的那個機場。

來源標示：網頁頁尾、README 和 LICENSE 都寫明資料來自 Geoball_TA 與社群貢獻者，資料本身不在 MIT 授權範圍內。

## 自動更新與部署

GitHub Actions 每週一會自動重建資料並發布網站。資料不存進 repo，每次發布都會重新產生。

```mermaid
flowchart LR
    A["觸發<br/>每週一 03:00 UTC<br/>或手動、push main"] --> B["下載試算表<br/>主表＋27 份系列表<br/>＋機型規格表"]
    B --> C["轉換資料<br/>build_data.py<br/>輸出 site/data JSON"]
    C --> D["發布網站<br/>GitHub Pages<br/>全程約 9 分鐘"]
    B -- 失敗 --> F["本次發布失敗<br/>上一版網站照常運作<br/>GitHub 寄信通知"]
    C -- 失敗 --> F
```

下載或轉換失敗時，這次發布會中止，網站維持上一版。最常見的原因是社群改了試算表的結構。

踩過的坑：

- 第一次發布失敗，原因是 `upload-pages-artifact@v3` 和 `deploy-pages@v4` 版本太舊，部署步驟找不到上傳的檔案。把所有 action 升到最新的主版本後就解決了：checkout v7、setup-python v7、configure-pages v6、upload-pages-artifact v5、deploy-pages v5。
- 要先在 repo 設定裡啟用 Pages（來源選 GitHub Actions），部署才會成功。

## 常用指令速查

| 想做的事 | 怎麼做 |
| --- | --- |
| 馬上更新網站資料 | GitHub repo → Actions → Build data and deploy → Run workflow |
| 在本機預覽網站 | 在 `woa-route-finder` 執行 `python scripts/build_data.py`，再執行 `python -m http.server 8000 --directory site` |
| 發布網站修改 | 在 `woa-route-finder` 改好後 commit，`git push` 到 `main` |
| 更新桌面版資料 | `D:\ARPA_Route_Finder\.venv\Scripts\python D:\ARPA_Route_Finder\tools\build_database.py` |
| 重新打包桌面版 exe | 在 `D:\ARPA_Route_Finder` 執行 `.venv\Scripts\pyinstaller arpa_route_finder.spec --clean --noconfirm` |
| 拿原作者的程式更新 | 在 `D:\ARPA_Route_Finder` 切到 `main` 執行 `git pull`，再合併進 `update-arpa-data` |
