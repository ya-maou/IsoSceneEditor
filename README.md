# 斜上俯視場景編輯器

在瀏覽器中布置 2D RPG 風格（等角 2:1 菱形格）的房間或小地圖。訪客點擊場景物件，就會看到你設定的對話或介紹。

- 純前端：HTML + Canvas + JavaScript，不需要框架或建置步驟
- 不需登入，也不使用付費 API；所有資料存在你自己的瀏覽器（IndexedDB）
- 內附一組原創示範素材（地板、牆面、家具、角色），第一次開啟就是示範房間

## 啟動

需要 [Node.js](https://nodejs.org/)（16 以上）。

```bash
cd IsoSceneEditor
npm start
```

然後用瀏覽器開啟 <http://localhost:5173/>。Windows 也可以直接雙擊 `start.bat`。

> 不能直接雙擊 `index.html`，因為瀏覽器不允許從 `file://` 載入 JavaScript 模組。
> 沒有 Node.js 的話，可以改用 Python：`python -m http.server 5173`。

## 匯入素材

1. 按素材庫的「＋ 上傳圖片」，可一次選多張 PNG、JPG 或 WebP；也可以把檔案直接拖進素材庫或地圖。PNG 和 WebP 的透明背景會保留。
2. 在右側面板設定素材的**類型**：
   - **地板**：以格子中心對齊。點選後用「繪製」工具在地圖上點擊或拖曳；「擦除」工具可選擇要擦哪一層。
   - **牆面**：圖片底部中央對齊格子前角，依前後位置和物件一起排序。
   - **物件**：從素材庫拖進地圖，放開後吸附到格子。預設以圖片底部中央對齊格子中心，可調整大小、對齊點、偏移和左右翻轉。
3. 檔名含 `floor`／`地板`、`wall`／`牆` 的圖片，上傳後會自動歸類。

圖片預設保留原比例，不做透視變形。方形的地板貼圖可以勾選「投影成菱形」。

## 設定對話

1. 用「選取」工具點選地圖上的物件，在右側填寫**標題**與**內文**。內文可換行，網址會自動變成連結。
2. 「💬 對話框版面」：直接拖曳對話框來移動，拖曳右下角可調整大小。這裡也能設定關閉按鈕的文字和位置，以及是否點擊外側或按 Esc 關閉。
3. 切到「**預覽**」：編輯工具和格線會隱藏，點擊物件就會顯示對話框。透明的部分可以點穿。

在網址後面加上 `#preview` 會直接以預覽模式開啟。加上 `#play` 則會開啟純展示畫面，不顯示上方工具列。

## 儲存與備份

- 每次修改都會自動存到這個瀏覽器，重新整理後可以繼續編輯（右上角會顯示「已儲存」）。
- **匯出備份**：下載一個 `.json` 檔，裡面包含所有圖片、地圖、物件位置與對話內容。
- **匯入備份**：選擇備份檔還原。這會取代目前的專案與素材庫，建議先匯出目前的內容。
- 清除瀏覽器資料、使用無痕視窗或換電腦時，本機資料不會跟著帶過去，請用匯出與匯入搬移。

## 發布到網路（GitHub Pages，免費）

發布的原理：網站上 `index.html` 旁邊如果有 `scene.json`，訪客打開網址就會看到這個場景。畫面是唯讀的，沒有工具列，也不能編輯，但可以點擊物件看對話。

> ⚠️ 用免費帳號發布時，倉庫（repository）必須是**公開**的，而且 `scene.json` 裡的所有圖片和文字都會公開。不要放私人資料。

### 第一步：在本機布置好場景，匯出發布檔

1. `npm start` 開啟編輯器，把場景布置好。
2. 按右上角「⋯」→「**匯出發布檔（scene.json）**」，會下載一個 `scene.json`。
3. 把 `scene.json` 放進專案資料夾，和 `index.html` 放在同一層。

> `scene.json` 會把所有圖片打包在裡面。建議整個檔案控制在 10 MB 以內，訪客才不用等太久（GitHub 網頁上傳單檔上限是 25 MB）。圖片太大的話，可以先轉成 WebP 或縮小尺寸再上傳到編輯器。

### 第二步：建立 GitHub 倉庫並上傳

**方法 A：只用瀏覽器（不需要安裝 git）**

1. 登入 [GitHub](https://github.com/) → 右上角「＋」→ **New repository**。輸入名稱（例如 `my-room`），選 **Public**，按 **Create repository**。
2. 在新倉庫頁面點 **uploading an existing file**，把專案資料夾**裡面的**檔案和資料夾都拖進去：`index.html`、`scene.json`、`css/`、`js/`、`.nojekyll`（`README.md`、`server.js` 可有可無）。**不要**上傳 `node_modules/`。
3. 按 **Commit changes**。

**方法 B：用 git 指令**

```bash
cd IsoSceneEditor
git init
git add .
git commit -m "發布場景"
git branch -M main
git remote add origin https://github.com/你的帳號/my-room.git
git push -u origin main
```

（`.gitignore` 已經排除 `node_modules/` 和測試截圖。）

### 第三步：開啟 GitHub Pages

1. 倉庫頁面 → **Settings** → 左側 **Pages**。
2. **Source** 選 **Deploy from a branch**，**Branch** 選 `main`、資料夾選 `/ (root)`，按 **Save**。
3. 等 1～2 分鐘，頁面上方會出現網址：`https://你的帳號.github.io/my-room/`。把這個網址分享給訪客即可。

### 之後要更新場景

1. 在本機編輯器修改 → 再按一次「匯出發布檔（scene.json）」。
2. 用新的 `scene.json` 取代倉庫裡的舊檔：網頁上用 **Add file → Upload files** 覆蓋，或用 git `add`、`commit`、`push`。
3. 約 1～10 分鐘後生效（GitHub 有快取）。訪客那邊如果還是舊畫面，請他重新整理。

### 網址用法

| 網址 | 顯示內容 |
| --- | --- |
| `…/my-room/` | 訪客看到已發布的場景（唯讀） |
| `…/my-room/#edit` | 開啟編輯器。這時使用的是「這台電腦、這個網址」的本機資料，跟你在 localhost 編輯的資料是分開的 |
| `…/my-room/#play` | 一律顯示已發布的場景 |

建議固定在自己電腦的 `localhost` 編輯，再匯出 `scene.json` 上傳。如果要在別台電腦編輯，先用「匯入備份」把 `scene.json` 或備份檔匯進去（兩者格式相同，都能匯入）。

## 常用操作

| 操作 | 方式 |
| --- | --- |
| 選取／繪製／擦除／平移 | `V` / `B` / `E` / `H` |
| 縮放 | 滑鼠滾輪（以游標位置為中心） |
| 平移 | 按住空白鍵，或用滑鼠中鍵或右鍵拖曳 |
| 移動物件 | 拖曳，或用方向鍵逐格移動 |
| 複製物件 | `Ctrl+D`、`Alt`＋拖曳，或 `Ctrl+C` / `Ctrl+V` |
| 刪除物件 | `Delete` |
| 復原／重做 | `Ctrl+Z` / `Ctrl+Y` |

## 自動驗收測試（選用）

```bash
npm install
npm test
```

測試會用本機的 Chrome 或 Edge 在背景執行完整流程：上傳透明 PNG → 拖到指定格子 → 設定對話 → 預覽並點開 → 重新整理後確認保留 → 匯出再匯入 → 發布模式。另外也會檢查縮放後拖曳、逐格繪製與擦除，以及對話框的拖曳和縮放。截圖會存到 `tests/output/`。測試需要 Node.js 18 以上。

## 檔案結構

```
index.html        介面
css/style.css     樣式
js/app.js         主程式（工具、拖放、面板、儲存、匯出入）
js/render.js      Canvas 繪製與前後排序
js/iso.js         等角座標換算
js/dialog.js      對話框
js/assets.js      素材載入、上傳、像素點擊判定
js/demo.js        原創示範素材與示範場景
js/db.js          IndexedDB
server.js         零依賴本機伺服器
```

授權：MIT。示範素材為本專案原創，可自由使用。
