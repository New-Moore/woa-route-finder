# WoA 航線利潤查詢 · WoA Route Profit Finder

[English](#english) · [開發筆記](docs/NOTES.md)

《World of Airports》的航線利潤查詢網站。選出發機場、目的地和機型，就能看到每條航線的往返淨利、每小時淨利，以及玩家實測的數字。

**網站：** https://new-moore.github.io/woa-route-finder/

## 功能

- 19 個可玩機場、120 多種機型、約 28 萬條航線
- 依目的地（代碼、城市或國家，中英文都可以）、機型、製造商、客機／貨機、尺寸等級、距離篩選
- 只看有玩家實測的航線
- 點欄位標題排序，預設依每小時淨利排序
- 點任一航線，可以看到利潤細節、同一條航線上所有機型的比較，以及機型規格
- 篩選條件會寫進網址，複製連結就能分享同樣的查詢結果
- 匯出 CSV（Excel 可直接開啟）
- 繁體中文／英文介面，右上角切換（網址加 `lang=en` 直接開英文版）
- 支援手機，跟隨系統的深色／淺色模式

## 資料來源

航線與機型資料**全部來自社群整理**：

- [WoA - Airliner Routes and Profits](https://docs.google.com/spreadsheets/d/1xPZPF4k-sLj20lAuRMT21fLLYmIyF7JqoBsyEC1a8R4)（ARPA），由 Geoball_TA 與數十位玩家實測、維護
- [Airport and Aircraft Information](https://docs.google.com/spreadsheets/d/1V04Q9GKeIygvsvf3liABDgYxv-Rd5RHDGXCSCMLd_x4)，機型規格資料

本專案只負責下載、整理和呈現這些資料，資料的功勞屬於原作者與所有貢獻者。如果發現數字有誤，請到原始試算表留言回報。

## 自動更新

GitHub Actions（[`.github/workflows/update-and-deploy.yml`](.github/workflows/update-and-deploy.yml)）每週一會自動做三件事：

1. 下載最新的社群試算表
2. 用 [`scripts/build_data.py`](scripts/build_data.py) 整理成網站用的 JSON
3. 發布到 GitHub Pages

也可以在 GitHub 的 **Actions → Build data and deploy → Run workflow** 手動觸發更新。資料不存進 repo，每次發布時都會重新產生。

## 在自己電腦上執行

```bash
pip install -r requirements.txt
python scripts/build_data.py            # 下載資料，產生 site/data/
python -m http.server 8000 --directory site
```

然後打開 http://localhost:8000 。

## 專案結構

```
scripts/build_data.py     下載社群試算表並轉成 JSON
site/index.html           網頁
site/css/style.css        樣式
site/js/app.js            篩選、排序、詳情、匯出
site/js/i18n.js           中英文介面文字
docs/NOTES.md             開發筆記
site/data/                產生出來的資料（不進版控）
```

## 授權

程式碼採用 [MIT 授權](LICENSE)。資料不在 MIT 授權範圍內，歸原始試算表的作者與貢獻者所有。

本站並非 World of Airports 官方網站。

---

## English

A route profit finder for *World of Airports*. Pick a departure airport, destination and aircraft to see each route's net round-trip profit, profit per hour and player-tested numbers.

**Site:** https://new-moore.github.io/woa-route-finder/#lang=en

- 19 playable airports, 120+ aircraft, about 280,000 routes
- Filter by destination, aircraft, manufacturer, passenger/cargo, size class, distance, or tested routes only
- Click a route for profit details, every aircraft on the same route, and aircraft specs
- Shareable URLs, CSV export, mobile layout, dark/light themes, Traditional Chinese and English UI

All route and aircraft data comes from the community-maintained [WoA - Airliner Routes and Profits](https://docs.google.com/spreadsheets/d/1xPZPF4k-sLj20lAuRMT21fLLYmIyF7JqoBsyEC1a8R4) spreadsheet by Geoball_TA and contributors. A GitHub Actions workflow rebuilds the data every Monday and deploys the site. The code is MIT licensed; the data belongs to its contributors. Not an official World of Airports site.
