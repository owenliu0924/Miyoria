# Miyo 現在是什麼

> 2026-12-22 寫。想知道專案現況,看這一頁就夠;要改程式再看 [ARCHITECTURE.md](ARCHITECTURE.md),要架設或維運看 [OPERATIONS.md](OPERATIONS.md)。要做的事在 [BACKLOG.md](BACKLOG.md)。東西變了就改這頁,不要另外開一份新的規劃。

**Miyo 是給朋友看的 Neuro**:一隻住在朋友 Discord 群裡的 AI VTuber。她會聊天、講話、唱歌、開台,記得每個人,也會自己做點事;做事是為了讓大家有反應,不是當誰的助理。

要不要做一件事,只問一句:**朋友們一起掛語音的那個晚上,會因為這個更好笑嗎?**

## 現在的狀態

整套服務 2026-12-22 重新開起來了(語音辨識和語音合成沒有一直開著)。12 月合併的修改(拿掉線上唱 K、看朋友直播、Threads、交易所、拍賣和下注、舊的電子遊戲、派對遊戲、每個成員自己的資料夾;加上直播畫面的聊天室;還有餵食卡片的修正)大多還沒有在線上試過,要試的在 [BACKLOG.md](BACKLOG.md) 的「要在線上試的」。

## 她有哪些部分

「上線用過」是在真的 Discord 上跑過,不代表沒有問題。

| 部分 | 做什麼 | 狀態 | 程式在哪 |
|---|---|---|---|
| 大腦 | 決定要不要說、說什麼、用什麼工具 | 上線用過;文字頻道的接話和插話時機要修 | `packages/brain` |
| 人設 | 她是誰、怎麼說話 | 上線用過 | `profiles/deepseek-chan` |
| 語音 | 聽、講、被打斷 | 上線用過;太慢(11 月量到從對方講完到她出聲,中位數 6 秒) | `packages/voice`、`apps/voice-node`、`workers/asr`、`workers/tts` |
| 唱歌 | 點歌、用她的聲音翻唱 | 上線用過;要有顯卡的電腦 | `packages/sing`、`workers/sing` |
| 開台 | Live2D、OBS、字幕、Discord Go Live | 上線用過 | `packages/stage`、`apps/overlay`、`packages/live` |
| osu! | 自己挑圖、接受點圖,邊打邊講;直播有遊戲版面 | 上線用過(直播看得到她打);還沒跟她的聲音一起試過 | `packages/play/osu`、`services/osu` |
| 她的雪原 | 她住在雪地中間的小木屋,有空就自己出去走;走到哪、碰到什麼由程式算,走不走、說什麼是她決定。朋友用魚幣送她、她收下的東西放在她家,出門時她會帶幾樣上路 | 程式寫好了,還沒有在線上用過 | `packages/play/journey`、`packages/api/src/journey-*` |
| 記憶 | 記得人、記得發生過的事、每晚反思 | 上線用過 | `packages/memory` |
| 心 | 心情、和每個人的羈絆 | 上線用過 | `packages/heart` |
| 做事 | 上網查、寫檔案、跑程式、做網頁(做好的放到一個連結上給人看);誰開口都可以,做不做她自己決定 | 上網和檔案上線過;跑程式要一台有 Docker 的電腦,還沒接上 | `packages/workspace`、`packages/brain/selfhost` |
| 圖片卡和 CG | 用魚幣抽她的圖:三星是她的日常,四星是群裡發生過的事,五星抽到才畫、只有一張;聊天時她偶爾會想把那一刻畫下來 | 程式寫好了,還沒有在線上用過 | `packages/play/cards`、`packages/play/moments`、`services/draw` |
| 畫圖工具 | 用 ComfyUI 畫別人要的圖 | 程式寫好了,沒有在線上用過;還沒選模型 | `packages/workspace/imagegen` |
| 她的房間 | 每個人在網站上單獨跟她聊 | 上線用過 | `apps/panel`、`packages/api/src/room` |
| 魚幣和餵食 | 賺魚幣、餵白飯、送禮、市集、卡片 | 上線用過;不再加新的 | `packages/economy`、`packages/play` |
| 管理面板 | 看狀態、改設定 | 上線用過;不再加新的 | `apps/panel`、`packages/api` |
| 地基 | 資料庫、多台電腦、權限、擴充 | 上線用過;不再加新的 | `packages/store`、`hostd`、`cluster`、`gate`、`plugin-host` |

## 已經拿掉的

拿掉之前學到的都寫下來了,以後要重做先看。

- 線上唱 K:[archive/karaoke.md](archive/karaoke.md)
- 以前的電子遊戲(Minecraft、Neuro SDK、舊的 osu! 擴充):[archive/games.md](archive/games.md)
- 派對遊戲(猜歌、海龜湯):[archive/party.md](archive/party.md)
- 交易所:[archive/design/exchange.md](archive/design/exchange.md)
- 看朋友的直播、Threads:沒有另外寫經驗

## 哪份文件還算數

| 文件 | 用途 |
|---|---|
| 這一頁 | 現況和方向 |
| [BACKLOG.md](BACKLOG.md) | 接下來要做的、已知壞掉的 |
| [ARCHITECTURE.md](ARCHITECTURE.md) | 程式怎麼運作 |
| [SETUP.md](SETUP.md)、[OPERATIONS.md](OPERATIONS.md)、[sing-remote-host.md](sing-remote-host.md) | 架設、維運、借別人的顯卡唱歌 |
| [DECISIONS.md](DECISIONS.md)、[TS-CONVENTIONS.md](TS-CONVENTIONS.md)、[protocols/](protocols/voice-link.md) | 當初為什麼這樣選、程式慣例、連線協定 |
| [archive/](archive/README.md) | 以前的設計。查細節用,不是待辦,也不是現在的方向 |
