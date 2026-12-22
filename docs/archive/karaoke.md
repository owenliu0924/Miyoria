# 線上唱 K:拿掉之前留下的經驗

> 2026-12-12 寫。線上唱 K(會員在網頁唱、算分、歌詞、編輯器、多人房間、她直播上的唱 K 場景)因為專案收斂到核心(會串流的 AI VTuber)要拿掉。這份是給以後重做的人:程式已經不在了,這裡寫它做成什麼樣子、難的地方怎麼解、哪些數字是重點、哪些沒解決。程式都在 git 的 `f7ddf556`(main 上最後一個還有它的 commit),怎麼拿回來見 §6。
>
> 寫法:能從程式、註解、測試或設計文件查到的才寫成事實,檔名和行號是 `f7ddf556` 的;只是我的推論的地方會標「(推論)」。原本的設計文件 `docs/archive/design/karaoke.md`(1,100 行,含每一步「做了什麼」)也在那個 commit 裡,細節比這份多,但它有一部分是「打算」,這份以程式為準,兩邊不一樣的地方在文中指出。

## 0. 一段話

會員在會員頁(`/karaoke`)貼連結或打歌名,唱歌 worker(`workers/sing`)把歌做成伴唱帶、主唱的音高曲線(參考)、核對過並逐字對齊的歌詞、背景影片。唱的人在自己的瀏覽器播伴奏、用 AudioWorklet 偵測音高、畫跑道和歌詞、算一個「預估」分數;正式分數由唱歌 worker 用 RMVPE 讀唱的人的聲音(單人是唱完送一份錄音,房間是唱的時候即時串流),Core 用同一份評分程式算。多人房間最多 8 個人同時唱同一首(各自的瀏覽器、對 Core 的時鐘同時開始),旁觀的人看即時排名和每個人的音高線、可以加油;她的直播(OBS 裡的 overlay)有唱 K 場景,播伴奏和最多一個人的歌聲,比唱的人晚固定 2 秒。開房付魚幣,第一名和唱完的人拿魚幣。她只是主持人:收到通知、照平常的回合講評,唱的過程沒有任何模型呼叫。

## 1. 做到哪裡

### 1.1 時間線

全部在 2026-11-18 到 2026-11-22 做的(設計 2026-11-17)。

| 步 | 日期、分支 | 內容 | 主要 commit |
|---|---|---|---|
| 設計 | 11-17 | `docs/archive/design/karaoke.md` §0–§17,owner 看過後改了三件事(見 §3.3、§3.4) | |
| 1 | 11-18 `v5p5d` | 單人網頁唱 K:worker 的 `purpose: "karaoke"`、評分模組、外掛、會員頁 | `14b9682ef` `19955f3e0` `7fe8e038b` `99f4a28e1` |
| 2 | 11-18 `v5p5h` | 歌詞核對(Qwen3-ASR)、逐字對齊、讀音、照字切音符、換調,`reference.json` 第 2 版 | `886393cd7` `ec2c3617e` |
| 3 | 11-18 `v5p5i` | KTV 樣子的畫面、背景影片、用錄音算正式分數 | `0c8f5d258` `55523f333` `3b7b563d2` `59941bc8a` `8fe7c2d61` |
| 4 | 11-18 `v5p5j` | 多人房間、即時串流算正式分數、魚幣 | `26c223504` `e5ef0bd00` `3625ac071` `ac44c3eb6` |
| 5 | 11-18 `v5p5k` | 直播的唱 K 場景、場景自己播伴奏和一個人的歌聲 | `59327d03f` `baa1f262e` `2c6dd63a1` `21c13de04` `8e1108534` |
| 6 | 11-18 `v5p5l` | 參考的編輯器 | `7421c5b6b` `603da7a92` `6c2b60dbd` `825a8f44d` |
| 之後 | 11-18 `v5p5n` | MMS 當預設對齊(`b80c073aa`)、`/me play karaoke` 和開房通知(`f68abf458`)、先開房再點歌、第一次真的房間之後的修正、直播上的跑道和 QR 碼 | `7ab5f6dab` … `1d003c2d0` |
| 之後 | 11-19 | 檔案還在傳時歌留在準備中 | `898463bf5` |
| 之後 | 11-21 `v5p5t` | 第二次實測之後:每個人的音高不靠 worker、旁觀的人加油、直播上判音符、她換語音頻道的追蹤 | `1d0e02b76` `f2f676b87` `3549e04c8` `0aa77dd95` `3f0711f97` `7cb543c7e` |
| 之後 | 11-22 | 房間屬於開房的伺服器(Space)、推送 | `94641c963` `99836850c` `d48b8c95d` |

看歷史:`git log --oneline f7ddf556 -- packages/play/karaoke apps/panel/src/pages/public/karaoke workers/sing/karaoke.py workers/sing/karaoke_stream.py apps/overlay/src/karaoke.ts`。

### 1.2 上線的狀態

- **程式都在 main 上、跟著 Core 跑**:模組 `karaoke` 在 `packages/core/src/modules.ts` 註冊,設定的預設是 `open = true`、`rooms = true`、`stream_scene = true`。
- **對會員沒有開放**:backlog「等 owner 決定」第 17 題寫「卡拉 OK 還沒對成員開放」。開關是 `[modules.karaoke] open`:`false` 時會員看到關閉,面板管理員(session 的 `tier: admin`)照樣能點歌、唱、開房、加入。live 的 `miyoria.toml` 實際是什麼這份沒有看(規定不讀 live 設定)。
- **真的用過兩次房間**:
  - 2026-11-18 第一次真的房間:唱完沒有任何人的結果交進來(原因和修正見 §3.16)。
  - 2026-11-19 第二次(兩個人、一輪):直播上沒有影片、沒有多人的即時音高;兩個人的正式分數是 1.2 和 1.4(瀏覽器估 0 和 1.7),沒有人算唱完,**原因沒查**;owner 說「流程怪」,沒說哪裡。之後 11-21 做了旁觀、加油、直播的動感。
- 文件裡每一步都寫「沒有真的人聲、真的麥克風、真的 OBS 測過」;兩次實測之後也沒有再記下真人的量測。所以**所有門檻(有聲判斷、漏音、判音符、對齊檢查)都只用合成資料調過**。

### 1.3 沒做完、沒做的

| 什麼 | 狀況 |
|---|---|
| 準的音符(GAME / ROSVOT) | 沒做。音符是「對齊過的行一個字一條,其他行只用音高切」(§3.1、§3.2) |
| 瀏覽器背景的第二層偵測(SwiftF0 / RMVPE ONNX) | 沒做;改成在唱歌 worker 上用 RMVPE 讀錄音或即時串流(§3.7)。介面 `ScoreTrackSource` 留著,兩層是同一條 |
| 導唱 `guide.m4a`(原唱的主唱) | 沒做。Core 也沒有主唱的檔,所以編輯器只能播伴唱帶加「參考音」 |
| 一個人唱時的直播場景、播聲音 | 沒做:單人沒有和 Core 對時、不即時送麥克風 |
| 導演自動切到唱 K 的 OBS 場景 | 沒做;場景出現在目前的 overlay 上 |
| 成員的 Discord 頭像 | 沒做;跑道上是名字第一個字的圓標 |
| 加油要不要花魚幣、要不要和彈幕合在一起 | owner 沒決定(S1、S2) |
| `room_max` 每個伺服器各自的上限 | 沒做,是全部伺服器加起來 |
| 一個人自己唱的講評跟著伺服器 | 沒做,還是 cluster 的講評頻道 |

### 1.4 從程式看不出來的

- live 上 `open`、`rooms`、`aligner` 實際的值,和對齊的模型是否真的在 worker 上下載、跑過(設計文件第二步寫「1.7B、w2v、MMS 都沒在 worker 裡跑過」;之後 `b80c073aa` 把預設改成 `mms`,有沒有在真的歌上跑過,程式和文件都沒寫)。
- 第二次實測 1.2 / 1.4 分的原因。
- 經 Cloudflare tunnel 的實際頻寬和延遲、OBS 的瀏覽器能不能自動播聲音和 H.264、真的手機。

## 2. 整體的樣子

### 2.1 哪台機器做什麼

| 機器 | 做什麼 |
|---|---|
| 唱的人的瀏覽器 | 播伴唱帶(Web Audio)、AudioWorklet 偵測音高、畫跑道和歌詞、算預估、錄音(單人)或即時送 µ-law 麥克風(房間)、每 250 ms 送自己的音高(房間) |
| 唱歌 worker(朋友那台優先、直播機備援,和翻唱同一批、同一套 failover) | 準備歌(下載、分離、主唱、RMVPE、歌詞核對和對齊、編碼、影片);讀錄音的音高(`/karaoke/voice`);讀房間的即時聲音(`/karaoke/stream`);換調;給 PCM 伴奏 |
| 直播機(Core) | 外掛 `karaoke`:歌、session、房間、對時、重算、作弊和漏音檢查、魚幣、她的通知;API(經 Cloudflare tunnel 給會員頁);Stage + OBS + overlay(直播的唱 K 場景,場景自己播聲音) |

### 2.2 每一塊在哪裡

| 地方 | 內容 | 只給唱 K 用? |
|---|---|---|
| `packages/play/karaoke/`(外掛,模組 id `karaoke`) | `service.ts`(歌、session、重算、錄音、編輯)、`rooms.ts`(2,758 行,房間)、`store.ts`、`schema.ts`、`migrations.ts`、`config.ts`、`module.ts`、`commands.ts`(`/me play karaoke`)、`air.ts`(播出誰的歌聲和混音)、`trend.ts`、`presence.ts`(她在哪個語音頻道)、`signing.ts`、`notes.ts`(給她的通知文字)、`synth.ts`(測試用合成歌)、`testing.ts`;子資料夾 `src/score/`、`src/lyrics/`、`src/edit/` 是不依賴 Node 和 DOM 的純 TypeScript,面板、overlay、Core 共用 | 是 |
| `apps/panel/src/pages/public/karaoke/`(約 1.2 萬行) | 會員頁:`KaraokePage`、`SongList`、`Singing`(唱的畫面)、`Calibration`、`Result`、房間(`RoomsEntry`、`RoomPage`、`RoomLobby`、`RoomStage`、`SpectatorStage`、`RoomQueue`、`RoomAir`、`RoomCheers`)、聲音(`audio.ts`、`pitch.worklet.ts`、`stream.worklet.ts`、`recorder.ts`、`mulaw.ts`、`clock.ts`、`room-clock.ts`、`latency.ts`、`take.ts`、`room-stream.ts`)、跑道(`lane.ts`、`lane-draw.ts`)、`editor/`(編輯器)、`demo.ts` 和 `demo-video.mp4`(開發用示範) | 是 |
| `apps/overlay/src/` | `karaoke.ts`、`karaoke-view.ts`、`karaoke-player.ts`、`karaoke-audio.ts`、`karaoke-demo.ts`、`karaoke-demo-video.ts`、`lanes.ts`、`lanes-view.ts`、`song-clock.ts`、`qr.ts`;`feed.ts`、`view.ts`、`main.ts`、`config.ts`、`style.css` 裡的唱 K 部分 | 前十個是 |
| `packages/stage/` | 轉送 `karaoke` / `karaoke_lyrics` / `karaoke_voice`、補送給晚連上的頁面、給 overlay 影片和伴奏的檔案(`overlay.ts`、`link/forward.ts`、`link/module.ts`、`runtime.ts`、`protocol.ts`、`index.ts`);`obs-setup.ts` 把 overlay 來源設成讓 OBS 控制音訊 | 部分 |
| `workers/sing/` | `karaoke.py`、`karaoke_stream.py`、`melody.py`、`lyricstage.py`、`lyricsync.py`、`readings.py`、`alignenv.py`、`align/`(自己的 uv 環境:`run.py`、`pyproject.toml`、`uv.lock`);`server.py`、`engine.py`、`cache.py`、`gpu.py`、`lease.py`、`service.toml` 裡的唱 K 部分 | 前八個是 |
| `packages/contracts/` | `api/src/karaoke.ts`、`api/src/karaoke-rooms.ts`、`events/src/karaoke.ts`、`workers/src/karaoke.ts`;`stage-link/src/index.ts`、`overlay/src/index.ts`、`workers/src/sing.ts`、`api/src/push.ts` 裡的部分;產生的 `schema/*.json`;Python 端 `workers/contracts.py` | 部分 |
| `packages/api/src/karaoke-routes.ts` | 不是 JSON 的路由(簽名檔案、錄音、房間的 SSE、對時、麥克風、音高、編輯器的伴唱帶);JSON 路由經 `rpc.ts` | 是 |
| `packages/economy/src/karaoke-wallet.ts` | `KaraokeWalletKey`:開房扣款、退款、獎勵 | 是 |
| `packages/types/src/karaoke.ts` | `KaraokeWorkerKey`、`KaraokeWalletKey` 的埠、帳本原因 | 是 |
| `packages/sing/src/` | worker 用戶端的 `karaokeFile` / `karaokeKey` / `karaokeVoice` / `karaokeStream`、failover 裡房間串流釘在同一台 worker、`karaokeWorker()` 提供 `KaraokeWorkerKey` | 部分 |

### 2.3 一首歌怎麼準備(唱歌 worker)

`POST /jobs {purpose: "karaoke", karaoke_lyrics?, karaoke_video?}`,`server.py` 的 `_run_karaoke`。跟翻唱共用前半段,不做轉換。階段和進度權重(`KARAOKE_WEIGHTS`,`server.py:311-313`):

| 階段 | 權重 | 做什麼 |
|---|---|---|
| resolve | 0.05 | 連結(翻唱的網站白名單)或歌名搜尋 |
| download | 0.16 | yt-dlp;最長 `SING_MAX_SECONDS`(480) |
| separate | 0.32 | MelBand RoFormer:人聲 + 伴奏(有快取) |
| lead | 0.11 | becruily BS-RoFormer:主唱 + 和聲 |
| reference | 0.08 | 主唱的 RMVPE → 響度門檻 → `clean_f0` → 50 Hz MIDI → 只用音高切音符 → 品質檢查(GPU 階段) |
| encode | 0.05 | `karaoke.m4a`:伴奏 + 和聲(KTV 的伴唱帶,和聲留著),AAC 128 kbps、48 kHz 立體聲、`+faststart`,響度 −16 LUFS、峰值 ≤ 0.89 |
| lyrics | 0.03 | 查歌詞(lrclib、網易雲;都沒有時叫模型猜歌名),和 reference 並行 |
| lyrics_asr | 0.14 | Qwen3-ASR-1.7B 逐行核對;沒歌詞或查錯歌時整首聽寫(子程序、GPU) |
| lyrics_align | 0.06 | 對得上的行強制對齊(MMS 或 w2v)、整行檢查、照字切音符(子程序、GPU) |
| video | 0 | 等翻唱那套抓來源影片(最多 `SING_VIDEO_WAIT_S` 120 秒),做 `video.mp4` |

輸出在 worker 的 `<資料夾>/_karaoke/k-<來源鍵>/`:`karaoke.m4a`、`reference.json`、`video.mp4`、`meta.json`(最後寫,有它才算做好),要的時候再做 `karaoke.k±N.m4a`(換調)和 `play_karaoke[.k±N].pcm`(直播用)。工作一律 `share_only`、不急,**不會叫語音讓出顯示卡**。品質不過時工作照樣 `done`,`quality.ok: false`,Core 不開放這首。

### 2.4 一個人唱

1. 會員 `POST /api/member/karaoke/songs {text}`。同一個連結(`url:<連結>`)或同一組字(`query:<小寫的字>`)就是同一首;新的一首算進那個人當天的 `daily_songs`(10)。
2. Core 經 `KaraokeWorkerKey` 送工作,每 3 秒(`TICK_MS`)問一次進度;好了就把 `reference.json` 和 `karaoke.m4a` 抓到 `cache_dir/<歌>/`(斷了下一輪接著抓,最多 8 次),之後才抓影片(抓不到只是沒影片)。
3. 會員先做延遲校正(每台裝置一次,§3.5),`POST .../songs/{id}/sessions {shift?}`:拿到 10 分鐘的簽名網址(伴唱帶、參考;影片的網址撐整個 session)和錄音的上限。
4. 瀏覽器播、偵測、畫、錄音(§3.4、§3.7)。
5. 唱完送音高軌(50 Hz、一格一個位元組、base64)和延遲:`POST .../sessions/{id}/result`。Core 重算,存成預估;接著送錄音 `POST .../sessions/{id}/voice?offset_ms=`,worker 讀音高,Core 換成正式分數。
6. 她收到一則通知(Observation,來源 `game.karaoke`),在講評頻道照平常的回合講一句;3 分鐘內她在那個頻道的第一句當成講評顯示在結果頁。

### 2.5 房間

```
開房(付錢) → 等人(加入、準備好、點歌排佇列) → 倒數 → 唱 → 結算中 → 結果 → 開房的人開始下一首 → … → 關房
```

- 狀態 `lobby → countdown → singing → results → countdown …`,任何時候可以 `closed`(`rooms.ts:6-7`)。佇列和成員只在記憶體;房間、輪、獎勵在資料庫。
- **只有她在那個伺服器的語音頻道時能開、能開始**;她離開就關房。房號 6 碼,字母表 `23456789ABCDEFGHJKMNPQRSTUVWXYZ`(沒有 0/O/1/I/L)。一個人同時只在一間房,`room_max`(2)是全部伺服器加起來。
- 唱的人最多 `room_singers`(8);唱到一半才進來的一律旁觀。頁面不開著超過 60 秒(`AWAY_MS`)算離開(唱到一半的不算)。
- 開始:`start_at = 現在 + room_countdown_secs`(6 秒,Core 的時鐘),每個瀏覽器換成自己的音訊時鐘(§3.6)。
- 唱:每個唱的人一個 session(單人那種加 `room_id`),即時送麥克風給 Core,Core 每 0.5 秒整間房一批轉給**同一台** worker 算正式分數(§3.7);同時每 250 ms 送自己偵測的音高(給旁觀和直播)。
- 結束:每個人的結果都進來而且正式分數都出來就結算;最晚 `start_at + 歌長 + 20 秒`(`END_GRACE_MS`)再等 90 秒(`SETTLE_WAIT_MS`)。瀏覽器 5 秒(`OWN_RESULT_GRACE_MS`)內沒交結果時 Core 用串流自己做出結果。
- 關房:開房的人關、所有人離開、等人或結果閒置 `room_idle_mins`(10)、她離開語音、`rooms` 關掉、Core 重啟。正在唱的那一首作廢、不發錢。
- 一間房最多 `room_rounds`(4)首,房費只收一次。

事件串流是 **SSE**(`GET /api/member/karaoke/rooms/:code/events`,`retry: 3000`、每 15 秒註解保持連線、落後 64 則就斷、每帳號 3 條),不是設計文件 §6.1 寫的 WebSocket;對時、聲音、音高都是普通的 POST。

### 2.6 直播

- Core 選一間房顯示(倒數或唱的優先,再來最近的結果,再來等人),有變化和唱的時候每秒發匯流排事件 `karaoke.stage`;每一輪開始發 `karaoke.stage.lyrics`(歌詞、音符、影片和伴奏在本機的路徑);混好的歌聲發 `karaoke.stage.voice`。三個都是 ambient,不寫事件紀錄。
- Stage 轉成 Stage Link 訊息 `karaoke`、`karaoke_lyrics`、`karaoke_voice`,記住最新的場景和歌詞給晚連上的頁面(位置照經過的時間往後推),`karaoke_voice` 只轉不記不寫 log;把路徑換成自己的網址 `karaoke/video?r=<房>-<輪>`、`karaoke/backing?r=…`,只給 Core 指名的那個檔。**這要 Core 和 Stage 在同一台機器**,不然影片和伴奏拿不到。
- overlay 的唱 K 場景自己是播放器(§3.9)。OBS 只混正在播出的場景。

### 2.7 `reference.json`

定義只有一份:`packages/contracts/workers/src/karaoke.ts`(zod;讀的人用 `WorkersKaraokeReferenceSchema`,第 1、2 版都收,`karaokeReferenceV2` 轉成第 2 版),Python 端是 `workers/contracts.py` 的同名 pydantic 模型。時間都是從伴唱帶開頭算的秒數。標題、歌手、歌詞來自 YouTube 和 lrclib,當不可信的資料。

| 欄位 | 內容 |
|---|---|
| `format`、`version` | `"miyoria.karaoke.reference"`、`2` |
| `id`、`title`、`artist`、`duration_s` | `k-<來源>` 和歌的資料 |
| `backing` | `karaoke.m4a` |
| `pitch` | `{hz: 50, start: 0, midi: [MIDI 兩位小數或 null]}`,主唱的曲線,`null` 是沒聲音。**評分只看它** |
| `notes` | `[{start, end, midi, source: "pitch" / "lyric", line, char}]`,畫面上的音符條,**只是導引,不影響分數** |
| `lyrics` | `{provider, source: found / heard, language: ja / zh / en / null, timing: line / char, check: {matched, uncertain, failed, verdict: kept / doubtful / wrong_song / unchecked}, lines}`;每行 `{start, end, text, source, status, similarity, heard, aligned, pieces, edited}`;`pieces` 是 `[{text, sung, start, end, reading, roman}]`,合起來就是那一行 |
| `quality` | `{ok, reason, voiced_ratio, notes, lead_split}` |
| `made` | `{pitch: "rmvpe", notes: "pitch-runs-1" / "lyric-units-1+pitch-runs-1", lyrics, asr: "qwen3-asr-1.7b", aligner: "w2v" / "mms"}`,換方法時知道哪些要重做 |

### 2.8 資料表(`packages/play/karaoke/src/migrations.ts`,外掛 `karaoke`,要 `identity`)

| migration | 內容 |
|---|---|
| 1 `init` | `karaoke_songs`(`source_key` 唯一、狀態 preparing / ready / failed、worker 的工作和歌 id、錯誤)、`karaoke_requests`(每天的上限)、`karaoke_sessions`、`karaoke_tracks`(音高軌,7 天後刪)、`karaoke_results`(四項、整份結果 JSON、`unranked` 和原因、她的講評) |
| 2 `key_and_lyrics` | `sessions.shift`、`songs.lyrics_source` |
| 3 `video_and_voice` | `results.source` / `voice_state` / `estimate_total` / `checks`、`songs.video`、`tracks.voice_frames` |
| 4 `rooms` | `karaoke_rooms`(`charge`: charging / charged / free / failed;`refund`: none / due / done)、`karaoke_room_rounds`(singing / settled / void)、`karaoke_room_payouts`(prize / finish;due / paid / capped / refused)、`sessions.room_id` |
| 5 `reference_edits` | `karaoke_references`(改過的整份參考、`pitch_shift`、`revision`、`base_hash`、`worker_hash`)、`karaoke_reference_edits`(每次存或還原一列) |
| 6 `spaces` | `karaoke_rooms.space_id REFERENCES spaces(id)`,舊房間補主要的 Space |

事件紀錄裡只有 `karaoke.scored`(唱的人的 DM 範圍、留一年);帳本原因 `karaoke_room`、`karaoke_room_refund`、`karaoke_prize`、`karaoke_finish`。「忘記我」刪那個人的 session、軌、結果、請求;歌和改過的參考不是誰的,留著。

### 2.9 設定 `[modules.karaoke]`(`config.ts`;範例檔 `miyoria.example.toml:863-919`)

| 組 | 鍵(預設) |
|---|---|
| 一般 | `utc_offset_minutes`(480)、`open`(true)、`site_url`("")、`cache_dir`("data/karaoke") |
| 歌 | `max_song_secs`(480)、`daily_songs`(10) |
| 分數 | `tolerance_cents`(50)、`voice_score`(true) |
| 講評 | `comment`(true)、`comment_channel`(`discord:<伺服器>:<頻道>`,每個 Space 一個)、`voice_wait_secs`(90) |
| 影片 | `video`(true)、`video_keep_hours`(24) |
| 歌詞 | `aligner`("mms")、`lyrics_matched`(0.75)、`lyrics_uncertain`(0.5)、`lyrics_keep_share`(0.5)、`lyrics_wrong_share`(0.2) |
| 房間 | `rooms`(true)、`room_price`(20)、`room_prize`(15)、`room_finish`(3)、`room_finish_share`(0.5)、`room_prizes_per_day`(2)、`room_finishes_per_day`(5)、`room_rounds`(4)、`room_singers`(8)、`room_max`(2)、`room_queue_per_person`(2)、`room_queue_max`(12)、`room_idle_mins`(10)、`room_countdown_secs`(6)、`room_stream`(true)、`room_announce`(true) |
| 直播 | `stream_scene`(true)、`stream_qr`(true)、`stream_qr_while_singing`(false)、`stream_backing`(true)、`stream_delay_ms`(2000,1000–8000)、`relay_solo`(true)、`relay_lead`(false)、`relay_hold_secs`(4)、`relay_fade_ms`(200)、`stream_backing_gain`(0.8)、`stream_voice_gain`(1.5)、`stream_duck_gain`(0.35) |

worker 的環境變數:`SING_KARAOKE_MIN_VOICED`(0.15)、`SING_KARAOKE_MIN_NOTES`(30)、`SING_KARAOKE_VIDEO_HEIGHT`(720)、`SING_KARAOKE_VIDEO_KBPS`(1500)、`SING_KARAOKE_VOICE_WAIT_S`(5)、`SING_KARAOKE_STREAM_WAIT_S`(0.3)、`SING_KARAOKE_STREAM_IDLE_S`(30)、`SING_KARAOKE_STREAMS_MAX`(16);對齊環境 `SING_ALIGN_PYTHON`、`SING_ALIGN_TIMEOUT_S`(900)、`SING_ALIGN`(1)。

### 2.10 路由

都在 `/api/member/karaoke` 底下(除了最後一個),要會員的 session。

| 路由 | 用途 |
|---|---|
| `GET ''`、`POST /songs {text}`、`GET /songs/{id}`、`POST /songs/{id}/sessions`、`POST /sessions/{id}/result`、`GET /sessions/{id}` | 單人(JSON、算進會員的請求上限) |
| `GET /files/:session/:name?exp=&sig=` | 簽名檔案(`reference.json`、`karaoke.m4a`、`video.mp4`、`karaoke.k±N.m4a`) |
| `POST /sessions/:id/voice?offset_ms=` | 錄音,最多 8 MiB,回 202 |
| `GET` / `PUT /songs/{id}/edit`、`POST .../edit/restore`、`GET /edit/:song/backing` | 編輯器(只有面板管理員;存和還原要 `admin.panel.write`) |
| `GET` / `POST /rooms`(`?space=`)、`/rooms/{code}` 和 `/join` `/leave` `/ready` `/queue` `/queue/{entry}`(DELETE)`/queue/{entry}/move` `/relay` `/cheer` `/start` `/close` | 房間(`GET /rooms` 不算上限,因為按鈕要輪詢) |
| `GET /rooms/:code/events`(SSE)、`POST /rooms/:code/clock`、`POST /rooms/:code/audio?at=&song_ms=&end=`、`POST /rooms/:code/pitch {from, track}` | 房間的即時路由,不算會員上限,房間自己限每人 |
| `GET /api/karaoke/results?space=` | owner 看最近的結果和標記的原因 |

被拒絕的結果、錄音、麥克風、音高在 `warn` 記路由、狀態和那句話,不記內容;同一個帳號同一種拒絕 10 秒記一次。

## 3. 難的地方和怎麼解的

### 3.1 參考旋律:主唱的音高曲線和音符條

**留下來的做法**(`workers/sing/melody.py`、共用的 `pitch.py clean_f0`):

1. 先分出主唱:MelBand RoFormer 分人聲,再用 becruily BS-RoFormer 分主唱和和聲。owner 判斷舊專案(SUMI,Demucs 只分人聲)音高抓錯「應該是當時沒有先分出主唱」。
2. RMVPE(經 `seedvc_runtime.PitchExtractor`,10 ms 一格)。
3. **響度門檻** `RMS_GATE_DB = 30`:比 RMVPE 判有聲的格的中位響度低 30 dB 的格當沒聲音。註解:分離後留下的漏音 RMVPE 還是會給音高。
4. **`clean_f0`**:40 ms 以內的無聲空隙用對數線性補;以 500 ms 的移動中位數為準,離它約 ±12 或 ±24 半音(3 半音內)的格搬回來(八度跳錯);每段有聲裡 5 格中位數濾掉突波。少於 3 格有聲就不動。
5. 100 Hz → 50 Hz:兩格取有聲的平均;MIDI = `69 + 12·log2(f/440)`,兩位小數;長度補或切到 `round(歌長 × 50)`。
6. **只用音高切音符**(`NOTES_METHOD = "pitch-runs-1"`):每段有聲先 0.1 秒中位數濾波;離目前這條音符的中位數中心超過 0.65 半音、持續 60 ms 就開新的一條;同音高的空隙 120 ms 以內接起來(子音);短於 80 ms 丟掉;長於 4 秒平均切開;音高取原始曲線的中位數。
7. **品質檢查**:主唱有聲的時間少於歌長 15%,或音符少於 30 個,`ok: false`,這首不開唱(「抓不到主旋律」)。

**為什麼這樣**:音符條在領域外的準確度只有五成上下(設計 §3.2 引 ROSVOT 論文 MIR-ST500 47.4),owner 看過舊專案切得不準(音符條起訖對不上字、一個字被切成好幾段或好幾個字黏成一條),所以決定**分數只比曲線,音符條只是導引**(§3.3)。上面第 6 步的切法就是 owner 說「不沿用」的那種,只當沒有逐字對齊時的退路。

**試過、不用的**:SOME(權重 CC BY-NC-SA,也已被 GAME 取代)、basic-pitch(為樂器調的);GAME、ROSVOT 只列為候選,沒試。`pitch.py` 的註解記了另一件:在和聲上跑 Viterbi 追蹤「試過沒有幫助」,所以改成上游先分出主唱。

### 3.2 歌詞:核對、聽寫、逐字對齊

owner 的要求:歌詞要自己聽過對過,切音符照歌詞的每個字。舊專案完全靠 WhisperX 辨識(一首日文歌 27 行有錯字),照辨識的字切時字的時間錯了出現 17 秒的音符。

**實驗**(2026-11-18,`.tmp-test/align-lab/`,不在 git;結論寫在設計文件「對齊實驗」):

| | 結果 |
|---|---|
| 驗證的指標 | 一行(正規化後)的字有多少照順序出現在辨識結果裡:matched ≥ 0.75、uncertain 0.5–0.75、failed < 0.5;拿另一首同語言的歌詞當「錯的歌詞」,三個辨識模型都是 0 行 matched |
| 辨識 | 難的歌(櫻ノ詩 237 秒,23 行)matched:Qwen3-ASR-0.6B 13、**1.7B 17**、Whisper large-v3-turbo 12(Whisper 有 7 行捏造「ご視聴ありがとうございました」之類) |
| 沒歌詞時聽寫的 CER(假名) | 櫻ノ詩 0.6B 43% / **1.7B 28%** / Whisper 80%;又三郎 20% / **18%** / 42% |
| 對齊「整行都過」 | 櫻ノ詩 Qwen3-ForcedAligner 0% / w2v 13% / **MMS 95.7%**;又三郎 11.9% / 35.7% / **64.3%** |
| 短於 60 ms 的條 | 櫻ノ詩 46.9% / 40.8% / **0.3%** |
| GPU(4070 SUPER,fp16) | 1.7B 驗證 17 秒、聽寫 45 秒、4.8 GB;MMS 一首 1.3 秒、1.8 GB(30 秒的窗 2.9 GB);w2v(只能 fp32)18 秒、2.8–3.9 GB |

**結論(owner 決定)**:辨識只用 Qwen3-ASR-1.7B;對齊預設 MMS(CC-BY-NC-4.0,只能非商業;要商用把 `aligner` 改成 Apache-2.0 的 `w2v`);Whisper 不用(幻聽)、Qwen3-ForcedAligner 不用。特殊讀法(即興劇=エチュード、詩=うた)會讓那幾行掉到 uncertain,把讀音寫進去對 MMS 幾乎沒差。

**做成的樣子**(`lyricstage.py`、`lyricsync.py`、`readings.py`、`align/run.py`):

1. **核對**(`lyrics_asr`):每一行取「開始前 0.5 秒到下一行開始後 0.3 秒、最長 12 秒」的主唱給 1.7B 聽(短於 0.3 秒的不聽)。相似度 = difflib 的 matching blocks / 行長,先正規化:中文 OpenCC 轉簡體、去標點;日文用 fugashi 轉平假名讀音;英文只留小寫字母。行:matched ≥ 0.75、uncertain ≥ 0.5,其他 failed。整首:matched 的行 ≥ 50% 用查到的(`kept`),< 20% 是查錯歌(`wrong_song`,丟掉改聽寫),中間是 `doubtful`(照用,每行留狀態;這一段 owner 沒說,是當時的假設)。四個門檻 Core 每首可以改。
2. **聽寫**(沒歌詞或查錯歌):主唱切成 20–30 秒的塊,切在最安靜的 0.1 秒(10 ms 一格的能量、10 格移動平均);對齊後在 ≥ 0.4 秒的停頓切行,超過 10 秒的行在最長的停頓再切;一行有人聲的條不到一半就丟(開頭的「はい」這類)。聽寫的行 `source: "heard"`、`status: "uncertain"`。
3. **切成片**:中文一個字一片(拼音帶聲調,pypinyin);日文一拍一片(小的假名跟前一個),漢字詞一片帶讀音(fugashi + unidic-lite,は/へ/を 讀成 わ/え/お;羅馬字 pykakasi);英文一個字一片;空白和標點是不唱的片。
4. **對齊**(`lyrics_align`,只對 matched 的行或聽寫的塊):
   - `mms`:`MahmoudAshraf/mms-300m-1130-forced-aligner`(torchaudio MMS_FA 轉成 transformers 格式的那份);輸入羅馬化(中文去聲調拼音、日文 pykakasi 的 Hepburn,單獨的っ當 `t`、ー當 `a`),字表 a–z 加 `'`;前後加 star(多一欄 log-prob 0 的 star token)。
   - `w2v`:日文 `jonatasgrosman/wav2vec2-large-xlsr-53-japanese`、中文 `jonatasgrosman/wav2vec2-large-xlsr-53-chinese-zh-cn`、英文 `facebook/wav2vec2-base-960h`;日文字表缺的假名(小的母音、ぢ、ぷ…)換最近的(ぷ→ぶ),英文後面加 `|`。
   - CTC Viterbi 自己寫(`lyricsync.ctc_align`,numpy,允許跳過 blank),不依賴 torchaudio 的版本;沒對到 token 的單位從鄰居補時間。
5. **整行檢查**(實驗那一套):每個字的條往後延伸到下一個字開始(60 ms 內的空隙接起來);每條不超過 6 秒、有聲的格至少 max(2, 四分之一);順序對(容許 20 ms);短於 60 ms 的條不超過四分之一(註解:實驗裡失敗的對齊器 30–47%、MMS 0.3–10%);第一個字離那一行的時間不到 1 秒。不過就那一行不逐字(`aligned: false`),文字照用。
6. **照字切音符**:對齊過的行一個片一條,高度是那段主唱曲線有聲格的中位數;字裡面有 2 段以上各 ≥ 0.15 秒的音(轉音)就再用第 3.1 步的切法細分(`lyric-units-1`)。其他行留著只用音高切的音符。**任何一步失敗都退回第一步的樣子**(`lyricstage.py` 註解 "Never worse than that")。

**為什麼另開一個 Python 環境**:qwen-asr 要 transformers 4.57.6,worker 的 Seed-VC 要 4.46.3。`workers/sing/align/` 是自己的 uv 專案(`uv sync --frozen`),`alignenv.run_step` 每一步開一個子程序(`run.py job.json out.json`,`HF_HUB_OFFLINE=1`、900 秒逾時),跑完程序結束顯存就還,一次只載一個模型;子程序的 OOM 轉成 `MemoryError` 讓 GPU 仲裁換別台。GPU 預估:`lyrics_asr` 5,200 MB、`lyrics_align` 4,096 MB。沒有這個環境或模型檔時,歌詞照查到的用、不核對(`unchecked`)。

**瀏覽器考慮過不用的**:kuroshiro + kuromoji(字典十幾 MB,讀音可能和對齊用的不同)、pinyin-pro、wanakana。讀音全由 worker 給,和對齊用的是同一份。

### 3.3 評分(`packages/play/karaoke/src/score/`)

**一份程式**:純 TypeScript,不 import 資料夾外的東西、沒有 DOM 也沒有 Node;面板和 overlay 經窄的路徑對應拿(vite alias `@miyoria/play/karaoke/score` 指到 `src/score/index.ts`,`tsconfig` 的 `paths` 同樣),Core 直接 import。同樣的輸入同樣的結果。

**owner 改掉原設計的地方**(2026-11-17):分數是唱的人的音高曲線**逐格對原唱主唱的曲線**,不對音符條;音符切得不準不扣分。

`scoreSinging`(`score.ts`)的步驟和常數:

| 步驟 | 做法 |
|---|---|
| 對齊 | 唱的軌重新取樣到參考的 50 Hz,往前移 `latency_ms`(裝置延遲) |
| 八度 | 每一句(歌詞的行;沒歌詞時從曲線的休止切:空隙 < 0.6 秒接起來、短於 2 秒的句併到下一句)取「唱 − 參考」的中位數,四捨五入到 12 的倍數,那一句就在那個八度比;句外用整首的。所以整句低八度和原調同分 |
| 每格的分 `frameCredit` | 差在 `tolerance_cents`(50)內 1 分,到兩倍(100 cents)線性降到 0;參考有聲而唱的人沒聲音的格算 0 |
| **音程 60** | `hit` = 參考有聲格的平均分;`ramp(hit, 0.9, 0.15)`:0.15(亂唱大約拿到的,`pitch_floor`)以下 0,0.9(`pitch_ceil`)以上滿分 |
| **安定 15** | 從參考曲線找「停在同一個音」的段落(9 格平滑後離段落平均不超過 0.6 半音、至少 0.4 秒,`heldSpans`);每段的差(cents)先 9 格移動平均(把顫音平掉)再取標準差,`ramp(wobble, 12, 60)`,以段長加權;唱不到一半的段算 0;沒有這種段時用音程的比例 |
| **節奏 15** | 參考的起音:休止 ≥ 3 格(60 ms)之後、長 ≥ 0.15 秒;±0.3 秒裡找唱的人最近的起音(前一格沒聲音、前 6 格中位數離參考 1 個半音內,八度照那一格的);差的中位數 `offset_ms` 和 1.4826 × MAD 當分散度;`0.7 × ramp(|offset|, 60, 250) + 0.3 × ramp(spread, 40, 200)`,再乘 `min(1, 找到的起音比例 / 0.7)`。**要做過延遲校正、找到至少 3 個起音才算**;不然節奏照音程的比例給,結果寫「沒有校正延遲」。`offset > 60` ms 說「偏慢」,`< −60` 說「偏快」 |
| **表現 10(加分)** | `expression.ts`:顫音(0.5 秒的窗每 0.1 秒滑一次,去掉線性趨勢後半峰峰值 15–100 cents、4.5–8 Hz 的正弦(每 0.25 Hz 試一次)要解釋六成以上的能量,而且那段要跟著參考在一個半音內)每 1.5 秒 1 分最多 4;長音(參考停 1 秒以上、九成的格在容許範圍內)每個 0.6 最多 3;しゃくり(進音前 160 ms 內從低 100 cents 以上往上滑、至少兩格,原唱自己沒有滑)每個 0.3 最多 1.5;フォール(句尾後面原唱有 3 格休止、結尾前在音上,之後 0.2 秒內往下掉到 −150 cents 以下)每個 0.3 最多 1.5;總和再乘 `min(1, hit / 0.6)`,音不準就拿不到 |
| 每一句 | 0–100(那一句的 `hit` 照同一條 ramp)、`hit`、有出聲的比例;最好和最弱的一句(參考有聲 ≥ 0.5 秒的才算,至少兩句才有最弱) |
| 給她的事實 | 總分、四項、偏快 / 偏慢多少、八度、整體偏高 / 偏低多少 cents(150 cents 內的格的中位數)、出聲的比例、最好和最弱的一句、顫音秒數、長音個數 |
| **太完美**(`too_perfect`) | 唱的人有聲的格占參考有聲的八成以上,而且九成以上離參考 ≤ 15 cents;或已經有七成五 ≤ 15 cents、至少 8 個起音、分散 < 10 ms、中位數 < 10 ms。送出的軌是四分之一半音一階(最多差 12.5 cents),所以門檻是 15。被標的照樣顯示、寫「沒有驗證」、不算最好成績,**她不會被告知** |

商用機的參考(設計 §5.1):DAM 精密採点和 JOYSOUND 分析採点都是音程占大半、其次安定和技巧、節奏比重小(粉絲對 DAM 三千多次的回歸:音程斜率 0.62、安定 0.27、表現 0.18、顫音長音 0.18、節奏 0.14,非官方)。刻意不做:こぶし(和偵測雜訊分不開)、抑揚(音量跟麥克風距離有關)、AI 感性加分(她的講評就是這個位置)。畫面寫「系統分數」,不說和哪家一樣。

**音高軌的格式**(`track.ts`):50 Hz、一格一個位元組;0 = 沒聲音,其餘 `round((midi − 24) × 4) + 1`(MIDI 24 起每四分之一半音,上限 C1–D#6);4 分鐘約 12 KB,base64 送。100 Hz → 50 Hz 是半格內有聲格的平均。

**測試釘住的**(`test/score.test.ts`,合成的歌和唱的人):好歌手 ≥ 85 而且不被標;低八度和高八度和原調差 ≤ 1 分;整首高一個半音音程 < 5、總分 < 40;晚 150 ms 有校正時節奏說「偏慢」、`offset_ms` 130–170;沒校正時節奏 = 音程比例;不出聲 0;亂數 < 15、沒有顫音;照抄參考被標;唱一半的出聲比例 0.35–0.65;瀏覽器 100 Hz 的原始軌和送出的 50 Hz 軌差 ≤ 1 分。設計文件記的實際數字:好歌手約 97、高一個半音約 31、晚 150 ms 有校正約 97、沒扣延遲但有校正約 78、照抄 97 而且被標。**沒有真的人聲量過。**

**唱的時候的數字**:

- `LiveScore`(`live.ts`):只有音程那一項(×100),每一次偵測都能算,也給畫面估唱的人的八度(每 25 格用最近 250 個差估一次)。註解:它和其他每一個分數都不一樣,可能比榜上的高或低 20 分。
- `RunningScore`:畫面上顯示的「預估」,是 `scoreSinging` 對「唱到這裡為止」(參考切在唱到的地方),和房間的榜、結果同一個算法。這是第一次實測後改的(§3.16)。
- `StreamScore`(`stream.ts`):房間的正式分數一段一段進來、後面的可能改前面的;唱的時候 = 唱到這裡的 `scoreSinging`,結束後 = 整首的。**最後的數字一定等於整首一次算的**:測試用 25 種亂數切法(大小不一、重送、倒序、先給錯的臨時值)驗證完全相等。

### 3.4 瀏覽器的音高偵測

**留下的做法**(`pitch.worklet.ts`、`pitch.ts`、`audio.ts`):

- `pitchy` 4(lock 是 4.1.0,0BSD)的 McLeod(`PitchDetector.forFloat32Array(2048)`、`findPitch`),跑在 AudioWorklet 裡;worklet 用 vite 的 `import workletUrl from "./pitch.worklet.ts?worker&url"` 連同 pitchy 打包成自己的檔。
- 窗 2048 樣本(不管取樣率),hop `round(sampleRate / 100)`(48 kHz 是 480,即 100 Hz);環形緩衝。
- 每一窗送 `{t, midi | null, clarity, rms, level, levelT}` 到主執行緒;`t` 是**窗中點的音訊時鐘時間**(`(currentFrame + 128 − 1024) / sr`),所以每個偵測的時間是準的(SUMI 用 `setInterval` 從 AnalyserNode 拿,沒有準確時間)。
- 有聲判斷:清晰度 ≥ `CLARITY_MIN` 0.9、整窗 RMS > 底噪 × 2、頻率 60–1400 Hz;**已經有聲時**清晰度 0.75 就夠、但要在前一格 1 個半音內(`voicedNext` 的遲滯)。註解:單一門檻會把一些歌聲丟掉三分之一以上,同一段聲音 RMVPE 幾乎不丟。
- 底噪:每個 hop 的 RMS 的**下四分位**(最低 0.0005)。原本取 90 百分位,但唱的畫面在歌載入時就在聽,那段可能是唱的人在講話,後面的歌聲被當成底噪丟掉。
- 麥克風 `getUserMedia({audio: {echoCancellation: false, noiseSuppression: false, autoGainControl: false}})`;`new AudioContext({latencyHint: 0})`。
- 送出前的清理(`score/clean.ts`,照 worker 清 RMVPE 的方式):500 ms 移動中位數的八度折回(3 半音內)、5 格中位數濾突波;**不補**無聲空隙(「瀏覽器的軌空隙就是空隙」)。註解:McLeod 的輸出原本兩個都沒做,每次八度跳錯就丟那一格。

**兩層偵測的結局**:owner 2026-11-17 要「畫面用快的、算分用準的」。瀏覽器只有 McLeod 一層;準的那層最後放在唱歌 worker 上用 RMVPE(單人讀錄音、房間讀即時串流,§3.7),不在瀏覽器跑神經網路。修了上面幾項之後,設計文件記「瀏覽器的偵測本來就比 RMVPE 弱,修了之後還是會比正式分數低一點」。

**看過不用的**:YIN(SUMI 自己寫的;McLeod 對歌聲的八度錯誤「應該」少一點,沒自己量)、pitchfinder(沒看到授權檔)、aubio.js / essentia.js(GPL / AGPL)、SwiftF0 ONNX(串流時 176 ms 前瞻,畫面不能等)、CREPE tiny、SPICE。

### 3.5 延遲校正(`latency.ts`、`Calibration.tsx`)

要補的是「伴奏從耳機出來 + 麥克風收進來」的延遲,節奏分要它。

- 先量 1.2 秒(`QUIET_S`)底噪,0.4 秒後開始放 8 聲(`BEEPS`)嗶,每 0.75 秒一聲(`BEEP_EVERY`);嗶是 1,320 Hz,4 ms 升到 0.35、80 ms 指數降。每聲拍手或唱「啦」。
- 起音:10 ms hop 的響度 ≥ max(底噪 × 4, 0.004)(約 12 dB)、之前降到一半以下過、離上一個起音 ≥ 0.25 秒;每聲嗶取 `[嗶 − 0.1, 嗶 + 0.6]` 裡第一個起音。
- 結果是差的中位數,8 聲至少對到 4 聲才算;分散是四分位距的一半。超過 250 ms 提醒「可能是藍牙耳機」。
- 可以手動調 −200 到 +800 ms(每格 5)。存在 `localStorage`,鍵 `miyoria.karaoke.latency:<groupId 或 deviceId>|default`,值 `{latency_ms, measured, floor, at}`;Core 只拿到數字。
- 沒量過時用瀏覽器給的 `baseLatency + outputLatency` 加 20 ms,送出時 `calibrated: false`,節奏不計分。
- **刻意不做**:拿整首的音高去對齊參考自動求延遲(設計 §6.3:會把唱得慢的人也一起校正掉,節奏就量不到)。

### 3.6 對時和同時開始(房間)

- `room-clock.ts`:`POST /rooms/{code}/clock {t0}` → `{server_ms}`,一次 8 個(一個接一個),取往返最短的那一個,`offset = server_ms − (t0 + t1) / 2`;每 10 秒再一次。全部失敗就用 0,不擋住這一輪。
- 把 Core 的 `start_at` 換成音訊時鐘:`contextTimeFor = 聽到的現在 + (start_at − offset − Date.now()) / 1000`。「聽到的現在」用 `getOutputTimestamp()`(`contextTime + (performance.now() − performanceTime) / 1000`,夾在 `[currentTime − 0.5, currentTime]`),沒有時用 `currentTime − outputLatency`(或 `baseLatency`)。所以伴奏**從耳機出來**的那一刻是 `start_at`。
- 開始太晚(離現在不到 50 ms)時從現在開始,offset 往後推同樣的量。
- 歌裡的時間由 `SongClock`(`clock.ts`)從音訊時鐘換算,偵測到的音高照**它被收進來時**正在播的那一段放,晚到的偵測不會放錯。
- 單人的結束:歌裡時間 ≥ 歌長 + 0.3 秒。

### 3.7 正式分數:先是錄音,後來是即時串流

**單人:錄音**(第三步)

1. 開始唱時 session 帶 `recording: {max_bytes: 8 MiB, max_seconds: 歌長 + 30}`(`voice_score` 關掉或沒有 worker 時是 `null`)。
2. 瀏覽器用 `MediaRecorder` 錄單聲道(麥克風經 `MediaStreamDestination`,`channelCount = 1`),格式依序試 `audio/webm;codecs=opus`、`audio/ogg;codecs=opus`、`audio/mp4`,32 kbps(4 分鐘約 1 MB),`timeslice` 1 秒;記下錄音器 `start` 事件時的歌裡時間 `offset_ms`。拿掉了「暫停」鍵,因為會打斷錄音的時間軸。
3. 唱完先送音高軌(Core 存成預估、先不告訴她),再送錄音。Core 只在記憶體、交給 worker 後 `fill(0)`;worker 存在 `_voice/`、ffmpeg 轉 16 kHz、RMVPE、和參考一樣的門檻和 `clean_f0`,回 50 Hz 的 MIDI、有聲格的中位響度 `level_db`、整段第 10 百分位 `floor_db`,回答前刪檔,殘檔 10 分鐘清。
4. **時間對齊**(`score/voice.ts placeRecording`):錄音器自己的啟動延遲不知道,所以在 `offset_ms` 前後 ±500 ms 滑動錄音的音高,找和瀏覽器自己那條音高軌(同一支麥克風)最多格對上的位置(差 50 cents 內、八度摺疊);對上的格少於 2 秒就照瀏覽器說的。測試:真的晚 0.3 秒、瀏覽器說 0.25 秒,找回來差不到一格。對齊後兩條軌在同一條時間軸上,裝置延遲照扣。
5. 同一份 `scoreSinging` 算正式分數(`source: "voice"`),預估留在 `estimate_total`。她的講評最多等 `voice_wait_secs`(90)秒,等不到就用預估告訴她,之後不再講一次。
6. **顯示卡**:worker 的工作迴圈在每個工作外面拿 `voice_lock`;錄音的請求不等鎖:拿得到就經 GPU 仲裁當一個看不見的 `reference` 階段(只用 share、5 秒排不上就改 CPU);拿不到(有工作在跑)就直接 CPU,正在跑的工作一點都不停。

**房間:即時串流**(第四步)

為什麼不用 MediaRecorder 的片段:每一段不能單獨解(WebM/Opus 要第一段的檔頭,Safari 錄的是 MP4 片段),要拼起來再解,時間也只能估;AudioWorklet 本來就在跑偵測、在同一個音訊時鐘上,每個樣本的歌裡時間是準的。代價是頻寬:16 kHz G.711 µ-law 一個樣本一個位元組 = 128 kbit/s 一個人,8 個人約 1 Mbit/s。考慮過 WebCodecs 的 `AudioEncoder`(Opus):Safari 支援不齊、Core 和 worker 要解碼,等頻寬不夠再換。

| 一段 | 做法和數字 |
|---|---|
| 瀏覽器 `stream.worklet.ts` | 多聲道平均成單聲道;48 kHz → 16 kHz 用加窗 sinc(每邊 16 taps、64 個相位、截止在輸出 Nyquist 的 90%、Blackman 窗);µ-law(BIAS 0x84、CLIP 32635);約 100 ms 一塊送到主執行緒 |
| 瀏覽器 `room-stream.ts` | 累積到 0.4 秒(6,400 樣本)送一次、一次最多 2 秒、同時只有一個請求;積壓超過 10 秒就放棄;`POST /rooms/{code}/audio?at=<串流裡第一個樣本的編號>&song_ms=<它的歌裡時間>&end=1`;Core 回 `estimate` 或出錯就停(這一首改靠錄音) |
| Core `rooms.ts` | 只在記憶體;重複的跳過、空隙補靜音(超過 2 秒就斷);每 0.5 秒(`RELAY_MS`)整間房的新聲音放進**一個**請求送給**同一台** worker(串流的狀態在那台上,不換台),2.5 秒沒回就放棄這一批;連續 3 批失敗、或 worker 回 404 / 400(舊的 worker),整間房改預估 |
| 退回預估(一個人) | 3 秒沒送聲音、落後超過 4 秒、比牆上時間快 5 秒以上、比歌長多 30 秒以上,或 worker 說 `lost`;結果頁要他送錄音 |
| worker `karaoke_stream.py` | `POST /karaoke/stream {room, chunks[≤8]{stream, at, audio, end?}, drop?}`;新的那段往前多拿 1 秒上下文跑 RMVPE,最後 0.15 秒不定案(下一批再算),一次最多定案 10 秒;回的臨時曲線從 1 秒前開始(`clean_f0` 會改前面的),只用最後約 10 秒算;`end` 那一批把整條拼好的 F0 用和 `/karaoke/voice` **同一個** `voice_pitch` 算完整曲線和響度,回 `final: true` 後忘掉。上限:請求 1 MiB、一段 4 秒、同時 16 個串流、不能比開始後經過的時間多 5 秒以上;30 秒沒新聲音就忘掉。一個請求在顯示卡上只排一次(RMVPE 一次一條,同一次排隊裡依序跑),等 0.3 秒排不上或有工作在跑就用 CPU;串流期間音高模型一直載著 |
| 正式分數 | `final` 走單人「錄音算正式分數」的路,**不滑動對齊**(樣本時間本來就準),`source: voice`。worker 的測試驗證:亂切的串流最後的曲線和響度,和整段一次跑 `voice_pitch` 逐格相同 |

即時排名每個人每 2 秒(`RUNNING_MS`)重算一次(4 分鐘的歌一次約 25 ms)。

### 3.8 喇叭漏音和作弊

瀏覽器關掉回音消除,所以用喇叭時伴奏(含和聲)會進麥克風,偵測會跟著伴奏的音高跑。做了的(`voiceChecks`,只對正式分數):

- `bleed`:參考裡 2 秒以上沒人聲的地方(合計至少 5 秒)錄音有四成以上的格有音高,說「可能是喇叭的伴奏,請戴耳機」。
- `quiet`:有聲格的中位響度低於 −48 dBFS,或只比底噪高不到 8 dB。
- 太完美(§3.3)照樣用在正式分數上:對著麥克風放原唱會被標。
- 三種都**照樣顯示分數、不算最好成績**(`unranked`),拿不到第一名獎勵;原因在 owner 的結果列表。

收軌的檢查(Core):session 是他的、開著、沒過期;軌不比歌長 5 秒以上;從開始到送出的時間不少於軌長減 5 秒(事先做好的軌來得太快);一個 session 只收一次。房間的音高:每人每秒最多 8 則(429),不能比 Core 的歌裡時間超前 1.5 秒(400)。

沒解決:伴奏和人聲混在一起分不開(沒有參考訊號相減),用喇叭又沒被抓到的,分數可能偏高或偏低;門檻都是猜的。用音源產生器對著麥克風放音高擋不掉(設計 §9:獎勵小、有上限,接受)。

### 3.9 直播:固定延遲、場景自己是播放器、播出誰的歌聲

**和原設計不一樣**(owner 2026-11-18):原本是 Core 把伴奏和歌聲混好經 voice node 播進 Discord 語音頻道;改成**直播的唱 K 場景(OBS 裡的 overlay 頁)自己播伴奏和歌聲**,經 OBS 的混音進 Go Live。她的語音頻道只有她主持的話。所以不用和翻唱、TTS 搶 voice node(一開始做過「佔住語音頻道」的介面,改設計後拿掉)。Go Live 是 OBS 推給 voice node 的 ffmpeg,音軌是 OBS 的混音;overlay 的瀏覽器來源原本 `reroute_audio: false`,`stage obs-setup` 改成兩個 overlay 來源都「透過 OBS 控制音訊」(已經有的再跑一次也會改)。

**固定延遲**:

```
唱的人唱到歌裡 t ──裝置延遲 + 約 0.4 秒一段 + 上傳──▶ Core(最晚 start_at + t + 1.5 秒要到)
Core 在 start_at + t + 1.5 秒把 t 那一段混好送出 ──匯流排、Stage Link、overlay 的 WebSocket(本機)──▶ 場景
場景在 start_at + t + 2 秒播 t:伴奏、歌聲、歌詞、排行都是這個時鐘
```

- 一首歌固定一個 `stream_delay_ms`(2,000),不跟著人變;Core 提前 `AIR_LEAD_MS`(500)送;**晚到的那一段是靜音、丟掉不等,延遲不會越拖越大**,換人時伴奏不跳。估計路徑 0.5–0.9 秒(沒量過);每一首結束 log 記每個人路徑延遲的第 90 百分位(`path_ms_p90`)和丟掉多少(`late_ms`)。
- 原設計是 1.5 秒,改成 2 秒。原本用來對齊語音頻道的 `[stage.lipsync] latency_ms` 這裡不扣(聲音和畫面都在直播裡)。

**場景是播放器**(`karaoke-player.ts`、`karaoke-audio.ts`):

- 每一輪一個 `AudioContext({latencyHint: "playback"})`;歌裡時間 `s` 在它的時鐘上是 `base + s`,`base` 從 Core 給的 `position_ms` 推;兩邊差超過 150 ms(`REANCHOR_MS`)才重對,伴奏從對的位置重開。伴奏、歌聲、歌詞、上色、影片都跟這個時鐘。瀏覽器擋自動播放時,`pointerdown` / `keydown` 才恢復(OBS 的瀏覽器來源可以出聲,一般瀏覽器要點一下)。
- **伴奏用 PCM**:Core 跟做那首歌的 worker 要 `play_karaoke.pcm`(48 kHz 單聲道 s16le,第一次被要時 ffmpeg 從 m4a 解出來),場景直接做成 AudioBuffer,不靠 OBS 的瀏覽器能不能解 AAC。舊 worker 沒有時給 m4a。4 分鐘的歌 PCM 約 23 MB、解開約 46 MB。
- **歌聲**:`karaoke_voice` 是 µ-law 16 kHz base64(一則最多 44,000 字元),帶第一個樣本的歌裡時間,排在 `base + at_ms`,一段接一段剛好接上;已經過了的只播剩下的,超過 3 秒以後的不收。
- **她講話時降音量**:overlay 本來就收到她開始 / 停止說話,唱 K 的聲音 0.2 秒降到 `stream_duck_gain`(0.35)、她停後 0.4 秒回來。音量 `stream_backing_gain` 0.8、`stream_voice_gain` 1.5。
- 歌詞超過 60 萬字元(JSON)時拿掉逐字片段只留整行(Stage Link 一則最多 1 MiB)。

**播出誰**(`air.ts` 的 `AirPicker`,一次一個人,不合唱):

- 一個人唱:他勾了「讓大家聽到我」(每一首預設不勾)、`relay_solo` 開、她認識他。
- 兩個人以上:開房的人開了「播出第一名的歌聲」(新房間預設 `relay_lead`,關)時,在沒選「不要播我的聲音」的人裡播即時分數最高的;還沒分數時播最早加入的。新的第一名要連續領先 `relay_hold_secs`(4)秒才換,同分不換;3 秒內有兩句歌詞之間 ≥ 0.3 秒的空檔就換在空檔,否則馬上換;交叉淡入淡出 `relay_fade_ms`(200)。正在播的人關掉、被切掉、3 秒沒聲音就馬上換。
- 聲音的來源就是評分本來就送到 Core 的 µ-law,用那個人的裝置延遲放到伴奏的時間上;只在記憶體,不存、不寫 log、不給她的模型。可能被播出的人,Core 的回覆帶 `relay: true`,瀏覽器就算評分改成預估也繼續送。
- 兩個人以上時唱的人收到的房間資料裡誰在播出一律是空的,換人時也不多送一次(不然看收到的時間就猜得到名次)。唱的人如果開著直播就看得到排行,所以等人時提醒把直播靜音(也會聽到晚兩秒的自己)。

### 3.10 背景影片

- **worker**(`karaoke.py make_video`):用翻唱那套抓來源影片(和聲音的階段並行),做沒有聲音的 `video.mp4`:H.264 yuv420p、最高 720p、最多 1,500 kbps、`+faststart`、GOP 60(30 fps 每 2 秒一個關鍵格,瀏覽器跳轉落得近)、剪到伴唱帶的長度。來源已經是夠小的 H.264、沒有位移就直接複製,不然 libx264(`veryfast`、`crf 23`、`maxrate 1500k`、`bufsize 3000k`)。拿不到、轉不了只是沒有影片。
- **時間軸**:聲音那一路只剪尾巴不剪頭,所以伴唱帶的 0 秒就是下載的聲音的第一個樣本。影片自己的開始時間用 ffprobe 看:第一格晚 0.1 秒以上就用第一格補(`tpad`),早就剪掉(`trim`),0.1 秒內當編碼器的 B-frame 延遲不動。**試過不用**:`-avoid_negative_ts make_zero` 會讓畫面晚約 66 ms(註解:有 B-frame 時晚一兩格,mp4 muxer 自己的 edit list 本來就讓第一格在 0)。
- **Core**:簽名網址綁 session、帳號和 cookie,有效期是整個 session(影片邊播邊用 Range 讀);Range 的解析自己寫(`byteRange`,十幾行:`range-parser` 不是這個套件的相依、不能裝新的;`@hono/node-server` 的 `serveStatic` 照資料夾給檔,不合簽名查檔)。
- **瀏覽器**(`lyrics/video-sync.ts`):`<video>` 靜音、`playsInline`、不能子母畫面,**跟著伴唱帶的音訊時鐘走**:每 250 ms 看一次,差超過 0.25 秒就跳過去;0.04 秒內不動;中間用 `playbackRate = clamp(1 − 差/2, 0.95, 1.05)`(約兩秒追上)。5 秒沒動(`VIDEO_STALL_S`)就放棄換回靜態背景。從不讓聲音跟影片。減少動態時不播影片。
- **實測的問題**:影片只能從做它的 worker 拿,幾十 MB 在朋友那條線上要十幾分鐘,直播上一直沒有影片(§5)。

### 3.11 換調

`POST /karaoke/{id}/keys {semitones: −6..6}`:worker 用 ffmpeg 的 `rubberband` 濾鏡(`pitch=<2^(n/12)>:pitchq=quality:channels=together`,長度不變,所以參考的時間不用動)做 `karaoke.k+3.m4a`,同一首同一個調只做一次。ffmpeg 沒有 Rubber Band 時退回 `asetrate + aresample + atempo`(音色跟著變)。選 Rubber Band 是因為在鼓和和弦上比相位聲碼器乾淨很多,worker 翻唱本來就用它。Core 和瀏覽器把參考曲線和音符移同樣的半音(`shiftKaraokeReference`),那個調的伴唱帶只給那個 session。

### 3.12 編輯器(只有面板管理員)

`/karaoke?edit=<歌>`;改的邏輯是一份純 TypeScript(`src/edit/`:`pieces.ts`、`ops.ts`、`validate.ts`、`compose.ts`),瀏覽器和 Core 用同一份。

- **資料**:`EditDoc = {lyrics, notes, pitch_shift}`,每一個修改是回傳新物件的純函式;時間取到 1 ms、MIDI 兩位小數。拆行、合併、刪行時音符的 `line` / `char` 跟著(行被刪的音符變成 `source: "pitch"`)。
- **改字時的片段**:字沒變的頭尾片段(時間、讀音)照留,只有改到的中間重切、沒有時間;中文一字一片、假名一拍一片、英文一字一片。worker 把日文漢字詞切成一片帶讀音,編輯器只能一個漢字一片、讀音要自己補(沒有在瀏覽器做假名轉換)。
- **時間軸**:每個字一塊,底下是伴唱帶的音量(`OfflineAudioContext` 解碼,100 Hz RMS)和主唱有聲的細線。拖邊或整塊,兩個字黏著(差 < 5 ms)一起動,最短 30 ms,不能拖出這一行或壓到隔壁;吸附 10 ms。「跟著按」:從這一行前 1.5 秒開始播,每個字唱的時候按住空白鍵(按下開始、放開結束,時間是 `<audio>.currentTime`,沒扣輸出延遲)。
- **音符**:畫在和唱的人同一條跑道上(`drawLane`,多一個不畫「現在」線的模式),點選、拖時間和整數半音、拖邊、雙擊加 0.3 秒的音符;鍵盤上下半音、Shift 八度、左右 10 ms(Shift 100 ms)。
- **播放**:`<audio>`(`preservesPitch`,0.5× / 0.75× / 1× 慢速不變調;Web Audio 的 buffer source 慢速會變調)。Core 沒有原唱主唱的檔,所以多一個「參考音」:三角波照參考曲線發聲(增益 0.12)。
- **復原**:最多 300 步,一次拖動一步;沒存就離開會先問(瀏覽器的「上一頁」不會問)。
- **存的檢查**(Core 拒絕、不幫忙改;瀏覽器存之前用同一份規則列出全部):每行有字、≤ 200 字;開始在 0 到歌長、每行比上一行晚;片段合起來等於那一行、≤ 200 片、讀音 ≤ 40 字;字的時間在那一行裡、不重疊,標成逐字的行每個要唱的字都有時間;音符 MIDI 24–96(C1–C7)、同一行不重疊;整首最多移 24 半音、移後參考還在範圍;最多 600 行、6,000 個音符、150 萬字元。worker 原本的資料也照這些檢查,所以第一次存時常要先修 worker 留下的問題(最常見:對齊的字比那一行早開始,最多可早 1 秒)。
- **存在哪裡**:worker 的 `reference.json` 不動;改過的整份存在 `karaoke_references`(版本號只增不重用;存要帶打開時的版本號,中間有人存過回 409)。`base_hash` / `worker_hash` 是 worker 那份的 SHA-256,不同時編輯器寫「這首重新準備過」。和 worker 那份不一樣的行一律標 `edited: true`。`KaraokeService.reference()` 有改過的就給它,所以單人、重算、正式分數、房間、直播全部用改過的;**已經記下的分數不重算**;正在唱的那一輪照開始時的參考唱完。
- **沒驗過**:沒有拿真的歌改過;四分鐘的歌一行一行改要多久不知道;手機上拖時間軸要滑鼠。

### 3.13 誰看得到什麼

- **唱的人**(這一首有在唱的)的事件串流只有 `room`(唱的時候沒有名次或分數)和 `trend`(自己的 `rising` / `dropping` / `holding` 和自己的累計分)。**伺服器不送 `board` 給唱的人的連線**:每個連線送什麼由 `RoomDesk` 依「這個人是不是這一首的唱的人」決定,不是頁面藏起來;服務層和路由層的測試都驗證唱的人整首收到的東西裡沒有別人的名字、`total`、`rank`。
- **趨勢**(`trend.ts`):每秒和最多 6 秒前(至少 3 秒)比,名次往前或分數多 1.5 分以上是上升;新方向要連續 2 次才換、回到「保持」要連續 3 次,所以不會閃。
- **旁觀的人**每秒收到 `board`(名次、分數、正式 / 預估、加油次數),每 250 ms 收到 `live`(每個人最後 1 秒的音高,扣掉裝置延遲放在參考上)。
- **加油**:沒在唱的成員按「加油 / 好聽 / 太強了 / 安可」,每人 1.5 秒一次、20 秒內最多 8 次、整間房每秒 6 次;被加油的人看得到名字和字,其他唱的人收不到;直播場景帶最近 6 秒的。不花魚幣、不存。

### 3.14 錢和當機(`karaoke-wallet.ts`、`rooms.ts`)

| 事件 | 帳本原因 | 冪等鍵 | 金額 |
|---|---|---|---|
| 開房 | `karaoke_room` | `karaoke_room:<房間>` | −20 |
| 一首都沒唱完就關房 | `karaoke_room_refund` | `refund:<扣款那一列的 id>` | +扣掉的全部 |
| 一首的第一名 | `karaoke_prize` | `karaoke_prize:<房間>:<第幾首>:<人>` | +15 |
| 唱完一首 | `karaoke_finish` | `karaoke_finish:<房間>:<第幾首>:<人>` | +3 |

- 唱完:有聲的地方過原唱的 `room_finish_share`(五成)而且 `hit > 0.15`(比亂唱準);太完美的人沒有。漏音、太小聲、只有預估的人**還是拿得到唱完獎勵**,只是拿不到第一名。
- 第一名:至少 2 個人唱完(不管分數是正式還是預估)、而且至少一個人是正式分數、沒被標;同分都給全額。每天上限:第一名 2 次、唱完 5 次,以帳本裡那個原因當天的列數算,不算進 `play_cap`。陌生人、被她封鎖的人不能付也拿不到;退款會退給之後才被封鎖的人。單人不給魚幣(owner)。
- **當機**:開房先寫房間(`charging`)再扣款,扣款丟例外就關房並記「欠退款」;結算時名次和要發的錢(`due`)同一個交易;關房和欠退款同一個交易。Core 啟動時還開著的房間全部關掉(正在唱的作廢),欠的退款、`due` 的獎勵重做,冪等鍵讓重做是同一筆。測試涵蓋扣款回應遺失、關房時錢包不在、結算後還沒發就當機、發了沒記到就當機、唱到一半當機。
- 房費只收一次、包四首(owner:像音樂遊戲投一次幣玩四首)。結算過一首,房費就不退。

### 3.15 隱私和版權

- 麥克風的聲音:單人只有唱完的那份錄音(worker 讀完音高就刪);房間是即時串流(Core 和 worker 只在記憶體,不存、不寫 log);存下的只有音高(50 Hz、四分之一半音)和兩個響度數字,7 天。
- 簽名網址(`signing.ts`):HMAC-SHA256 簽 `session\n檔名\n平台:帳號\n到期`,金鑰是模組啟動時的 32 個隨機位元組(Core 重啟所有連結失效),10 分鐘;還要會員的 cookie、帳號要對得上;任何錯都是同一個 404;`no-store`、沒有 `content-disposition`、`cross-origin-resource-policy: same-origin`。伴唱帶用 `fetch` + `decodeAudioData` 播,不用 `<audio>`,沒有下載鍵。owner 接受在 Discord 裡的版權風險;這只是不讓它變成公開的下載站。
- Core 上的檔一天沒人唱就刪(影片照 `video_keep_hours`),再唱時從 worker 再抓。

### 3.16 實測抓到的 bug(都修了)

| 現象 | 原因 | 修正 |
|---|---|---|
| 第一次真的房間唱完沒有任何結果 | 歌結束只在 `requestAnimationFrame` 裡發現,被隱藏或被蓋住的分頁不跑它,錄音從來沒送 | 另外用 250 ms 的計時器也檢查結束(背景分頁的計時器最慢一秒一次),一份只收一次(`b6025a28f`) |
| 同上 | Core 靠瀏覽器交結果 | 串流已經給了最後音高的人,瀏覽器 5 秒內沒交結果時 Core 用串流做出結果、走同一個 submit(`8f3209935`);停在歌結束前最後幾秒的串流算結束,不算遺失 |
| 預估比正式分數低很多 | 畫面顯示的是音程比例不是榜的算法;有聲門檻太嚴(母音的清晰度在 0.9 下面徘徊);底噪取 90 百分位;八度跳錯沒折回 | `RunningScore`、遲滯、下四分位、`clean.ts`(`a31eb0253`、`d197a2de2`) |
| 翻唱被點的人顯示成歌手 | 拿上傳者的頻道名當歌手 | 順序:採用的歌詞的歌手(lrclib `artistName`)→ yt-dlp 的 artist / creator、從標題拆的、藝人自己的頻道(`- Topic`、VEVO、Official、公式…)→ 空(`86844a026`) |
| 她已經在語音頻道了「開一間房」還是灰的 | 頁面只在載入時問一次 | 不能開時每 1.5 秒問一次、能開時 15 秒、背景不問,這個路由不算會員上限(`3f0711f97`);Core 改成每個伺服器記一個她的語音頻道(同伺服器換頻道沒有先 `left` 會留著舊的,`f2f676b87`) |
| 直播上跑道沒有音符、沒有歌詞 | 歌詞和音符要等 Core 從 worker 抓完伴奏和影片才一起送(慢的線路十幾分鐘) | 一輪開始就送(它們是 Core 自己的參考),檔案抓到再送一次;每個人的音高改用瀏覽器自己的(每 250 ms),worker 的正式分數只在沒有落後瀏覽器 4 秒以上時才用(`1d0e02b76`) |
| 測試偶爾失敗 | 假 worker 在寫完檔案前就算抓過了 | 測試改等抓的動作本身(`34a931e22`) |

## 4. 外部依賴

| 東西 | 版本 / 來源 | 授權 | 用來 |
|---|---|---|---|
| `pitchy` | `"4"`(lock 4.1.0),只有面板用 | 0BSD | 瀏覽器的 McLeod 音高偵測 |
| `uqr` | 0.1.2 | | 產生 overlay 自己寫的 QR 編碼器的測試向量(`apps/overlay/test/qr-vectors.json`)。`apps/panel/package.json` 也列著它,但 `apps/panel/src` 沒有任何地方 import |
| overlay 的 QR(`apps/overlay/src/qr.ts`) | 自己寫的,照 Nayuki 的參考編碼器:byte 模式、錯誤更正 M、版本 1–10(最多 213 位元組) | | overlay 不能加新的相依 |
| Web 平台 | AudioWorklet、`getOutputTimestamp`、`MediaRecorder`、`decodeAudioData`、`OfflineAudioContext`、SSE | | 桌面 Chrome / Edge 為主;Safari 14.1 起有 AudioWorklet |
| RMVPE | worker 已有(`seedvc_runtime.PitchExtractor`) | 程式 Apache-2.0、權重沒寫 | 參考旋律、錄音和串流的音高 |
| MelBand RoFormer | worker 已有 | 原始授權沒確認 | 人聲 / 伴奏分離 |
| becruily BS-RoFormer karaoke | `becruily/bs-roformer-karaoke`,和翻唱共用 | HF 上沒標 | 主唱 / 和聲分離 |
| Qwen3-ASR-1.7B | `Qwen/Qwen3-ASR-1.7B`,經 `qwen-asr` 0.0.6 | Apache-2.0 | 歌詞核對、聽寫 |
| MMS forced aligner | `MahmoudAshraf/mms-300m-1130-forced-aligner`(torchaudio MMS_FA 的轉換) | CC-BY-NC-4.0 | 逐字對齊(預設) |
| wav2vec2 | `jonatasgrosman/wav2vec2-large-xlsr-53-japanese`、`…-chinese-zh-cn`(作者只放 pickle,釘的是 HF bot 轉 safetensors 的 PR `refs/pr/5`)、`facebook/wav2vec2-base-960h` | Apache-2.0 | 逐字對齊(`w2v`) |
| align 環境 | `torch==2.11.0`(cu128)、`qwen-asr==0.0.6`(帶 transformers 4.57.6)、`numpy>=1.26,<2.3`、`fugashi>=1.5`、`unidic-lite>=1.0.8`、`pykakasi>=2.3`、`pypinyin>=0.55`、`opencc-python-reimplemented>=0.1.7` | | Python ≥ 3.11、< 3.14 |
| 模型檔 | `workers/sing/service.toml` 的 `[[install.files]]`(第 72–434 行,都 `optional`、有 revision 和 sha256,放在模型資料夾的 `karaoke/`);1.7B 約 4.7 GB、w2v ja / zh 各約 1.27 GB、en 0.38 GB、MMS 1.26 GB | | |
| ffmpeg | `rubberband` 濾鏡、libx264、AAC、ffprobe | | 換調、影片、編碼、解錄音 |
| yt-dlp | worker 已有 | | 下載、歌手欄位 |
| lrclib.net、網易雲 | 現有的歌詞查詢 | | 同步歌詞(行級) |
| OBS | 瀏覽器來源「透過 OBS 控制音訊」 | | 直播的唱 K 聲音 |
| Cloudflare tunnel | | | 會員頁到 Core |

**舊專案 SUMI**(owner 自己的 Tauri 2 + React 19 單人練歌室,唯讀參考):從它拿了畫面比例(跑道 10 秒寬、「現在」在 28%、至少 18 個半音、兩行歌詞 52 / 38 px 白字黑邊)和修無聲段的想法;沒拿它的 Demucs、ROSVOT、WhisperX、YIN、`setInterval` 取樣、手填延遲、不算麥克風沒開的段落。

## 5. 沒解決的、已知的問題

**從實測來的**(backlog「卡拉 OK 第二次實測留下的」,owner 說之後再修):

- 到朋友那台 worker 的線路整條只有約 0.6 Mbit/s(同時六個檔在傳;ICMP 來回 0.4–3 秒、掉 6%),壅塞在網路層,那一端的上傳為什麼這麼小不知道。
- 影片拿不到:幾十 MB 在這條線上要十幾分鐘。建議過:Core 這台自己抓原片(翻唱已經這樣)、或 worker 出一份小很多的。
- 傳檔互搶:影片、翻唱的音檔、唱 K 的檔同時傳。建議過:一次一個大檔、影片最後、有回合在唱時暫停。
- 音檔是沒壓縮的 PCM(一首翻唱 `play_mix.pcm` 加 `play_vocals.pcm` 可以到 60 MB);建議壓縮傳。
- 兩個人的正式分數 1.2 / 1.4,沒人算唱完,原因沒查。
- 「流程怪」,owner 沒說哪裡。

**設計文件列著、沒驗證的**:真的 RMVPE 串流(視窗邊緣的臨時值、拼起來的 F0 和整首再跑一次的差);每 0.5 秒排一次 GPU 租約會不會太頻繁;兩個真的瀏覽器的開始時間差、藍牙耳機、手機鎖屏時 AudioContext 會不會停;OBS 的瀏覽器能不能自動播聲音和 H.264、`reroute_audio` 要不要重新載入來源;跑道和判音符在 OBS 裡能不能 60 fps;QR 碼經 Go Live 壓縮後掃不掃得到(1080p 約 185 px);每個顯示場景的 overlay 頁都抓一份 PCM(OBS 裡不在播出的也會);結果出來時伴奏立刻停;判音符的門檻(完美 0.8、不錯 0.45、乾淨的一句 3 個音符平均 0.8)可能對真的人聲太嚴;一個人用兩個沒連結的帳號可以佔兩個位子;加油的限制只在記憶體。

**程式裡看到的小問題**:

- `workers/contracts.py` 的 `WorkersKaraokeVoicePitch` 有 `verdict` 欄位,`server.py` 的回答沒有這個鍵。
- `RoomDesk.closeAll`(`rooms.ts:2601`)沒有人呼叫。
- `open = false` 不會關掉已經開著的房間,也不擋已開的 session 交結果、錄音、講評,也不擋房間裡的 `leave` / `ready` / `relay` / `cheer` / `start` / `close`(只擋點歌、開始 session、開房、加入、排歌)。
- 房間的佇列只在記憶體,Core 重啟就沒了(房間本來也會被關掉)。
- 她講評的對應是猜的:講評頻道 3 分鐘內她的第一句。
- 檔案保留其實是 `max(24 小時, video_keep_hours)`:`video_keep_hours` 設 48 時整個資料夾都留 48 小時。

**owner 沒決定的**:S1 加油要不要花魚幣、S2 要不要和彈幕合在一起、S4 直播上放不放頭像(backlog 第 17、18 題)。

## 6. 把程式拿回來

全部在 `f7ddf556`。整個資料夾或整個檔只給唱 K 用的,可以直接拿回來:

```
git restore --source=f7ddf556 -- \
  packages/play/karaoke \
  apps/panel/src/pages/public/karaoke \
  packages/api/src/karaoke-routes.ts packages/api/test/karaoke.test.ts packages/api/test/karaoke-rooms.test.ts \
  packages/contracts/api/src/karaoke.ts packages/contracts/api/src/karaoke-rooms.ts \
  packages/contracts/events/src/karaoke.ts packages/contracts/workers/src/karaoke.ts \
  packages/economy/src/karaoke-wallet.ts packages/economy/test/karaoke-wallet.test.ts \
  packages/types/src/karaoke.ts \
  apps/overlay/src/karaoke.ts apps/overlay/src/karaoke-view.ts apps/overlay/src/karaoke-player.ts \
  apps/overlay/src/karaoke-audio.ts apps/overlay/src/karaoke-demo.ts apps/overlay/src/karaoke-demo-video.ts \
  apps/overlay/src/lanes.ts apps/overlay/src/lanes-view.ts apps/overlay/src/song-clock.ts apps/overlay/src/qr.ts \
  apps/overlay/test/karaoke.test.ts apps/overlay/test/lanes.test.ts apps/overlay/test/qr.test.ts \
  apps/overlay/test/qr-vectors.json apps/overlay/test/spectate.test.ts \
  packages/stage/test/karaoke.test.ts \
  workers/sing/karaoke.py workers/sing/karaoke_stream.py workers/sing/melody.py workers/sing/lyricstage.py \
  workers/sing/lyricsync.py workers/sing/readings.py workers/sing/alignenv.py workers/sing/align \
  workers/tests/test_sing_karaoke.py workers/tests/test_sing_karaoke_lyrics.py \
  workers/tests/test_sing_karaoke_stream.py workers/tests/test_sing_karaoke_voice.py \
  docs/archive/design/karaoke.md
```

共用的檔裡的唱 K 部分要手動搬(那些檔之後會繼續改,整個蓋回去會把別的改動弄掉);用 `git show f7ddf556:<路徑>` 看當時的樣子,用 `git log -p f7ddf556 -S karaoke -- <路徑>` 找當時加的那幾段:

| 地方 | 要搬的 |
|---|---|
| Core 接線 | `packages/core/src/modules.ts`(`new KaraokeModule`)、`config-schema.ts`(`KaraokeConfigSchema`)、`boot.ts`(`karaokeTables`)、`module-ids.ts` |
| API | `packages/api/src/server.ts`(`karaokeRoutes`)、`rpc.ts`(`karaoke`、`karaokeAdmin`、`karaokeRooms` 三組和 `karaokeRefusals`)、`push/routes.ts`(`rooms` 主題) |
| 契約 | `packages/contracts/api/src/index.ts`、`push.ts`;`events/src/bus.ts`、`index.ts`;`workers/src/index.ts`、`sing.ts`(`purpose: "karaoke"`、`karaoke_lyrics`、`karaoke_video`、結果的 `karaoke`);`stage-link/src/index.ts`(唱 K 一節和訊息聯集);`overlay/src/index.ts`;之後跑 `pnpm contracts:gen` 重產 `schema/*.json` 和 `workers/contracts.py` |
| 型別、事件 | `packages/types/src/index.ts`、`bus-events.ts`;`packages/sdk/src/events.ts`;`packages/store/src/events/types.ts`(`KARAOKE_EVENTS`)、`scripts/schema-sql.ts` |
| 經濟 | `packages/economy/src/economy.ts`(帳本原因的字)、`health.ts`(收回 / 發出的分類)、`index.ts`、`module.ts`(`KaraokeWalletKey`) |
| 唱歌用戶端 | `packages/sing/src/client.ts`、`failover.ts`(房間串流釘在同一台)、`module.ts`(`karaokeWorker`、`openSession`)、`index.ts` |
| 指令、報告 | `packages/commands/src/tree.ts`(`me karaoke` → `me play karaoke`)、`panels.ts`;`packages/brain/report/src/service.ts`、`tool.ts`;`apps/panel/src/pages/reports/labels.ts` |
| Stage | `packages/stage/src/overlay.ts`(場景快照、`karaoke/video`、`karaoke/backing` 的檔案)、`link/forward.ts`、`link/module.ts`、`runtime.ts`、`protocol.ts`、`index.ts`、`obs-setup.ts`(`reroute_audio`) |
| overlay | `apps/overlay/src/feed.ts`(三種訊息的型別和解析)、`view.ts`、`main.ts`、`config.ts`(`layout=karaoke`、`karaoke_ruby`、`show` 清單)、`style.css`(從唱 K 那一節到檔尾,`.k-*`、`.karaoke-*`)、`tsconfig.json` 和 `vite.config.ts` 的路徑對應 |
| 面板 | `apps/panel/src/app/App.tsx`(lazy 的 `KaraokePage`)、`page-transition.ts`(`isKaraokePath`、`"karaoke"` view)、`main.tsx`(`?karaoke-demo`)、`pages/public/PublicSite.tsx`(`KaraokeLink`)、`member-demo/fixtures.ts`、`tsconfig.app.json` 和 `vite.config.ts` 的路徑對應、`package.json` 的 `pitchy` |
| `packages/play` | `package.json` 的 exports `./karaoke`、`./karaoke/testing`、`./karaoke/score`、`./karaoke/lyrics`、`./karaoke/edit` |
| worker | `workers/sing/server.py`(`KARAOKE_WEIGHTS`、mock 後端、`_run_karaoke` 一節、`/karaoke*` 端點、`voice_lock`)、`engine.py`(`karaoke_f0`、`karaoke_f0_audio`、`karaoke_stream_release`)、`cache.py`(`_karaoke` 資料夾)、`gpu.py`(`lyrics_asr` / `lyrics_align` 的 VRAM 和 `share_only`)、`lease.py`、`service.toml`(模型檔);測試 `response_contract.py`、`test_sing_gpu.py`、`test_sing_stages.py` |
| 設定範例 | `miyoria.example.toml` 和 `packages/cli/templates/miyoria.example.toml` 的第 863–919 行 |

資料庫的 migration 1–6 要原樣回來(外掛名 `karaoke`)。如果拿掉時有寫「刪表」的 migration,重做時要接在它後面重建,不要假設舊表還在。

## 7. 如果再做一次

下面只寫程式、測試、設計文件或實測記錄撐得住的;標「(推論)」的是我從這些推出來的。

1. **分數比曲線,不比音符。** owner 的決定;理由有兩個實際的:領域外的音符準確度約五成,舊專案切得不準被 owner 看出來。這樣音符條錯了不扣分,換切法也不影響分數。
2. **評分寫成一份不依賴執行環境的程式,瀏覽器和伺服器共用。** 做到了:決定性、測試釘住 100 Hz 和 50 Hz 差 ≤ 1 分、串流亂切 25 種最後完全相等。重算、錄音、串流、直播的判音符都是同一份,沒有出現兩邊分數不一樣的 bug。
3. **正式分數用伺服器端的 RMVPE,瀏覽器的 McLeod 只給畫面。** 實測:瀏覽器的預估比正式分數低很多,修了四個原因(§3.16)之後還是會低一點。
4. **主唱要先分出來。** owner 判斷舊專案音高錯是沒分主唱;這次的參考是 becruily 分出的主唱加響度門檻。
5. **歌詞:先用辨識核對,再強制對齊,任何一步失敗退回上一步的樣子。** 實驗:Qwen3-ASR-1.7B 最準、Whisper 會幻聽;MMS 對齊整行通過率最高(難的歌 95.7% 對 w2v 13%),但權重 CC-BY-NC。商用要改 `w2v` 或另找。
6. **送聲音用 AudioWorklet 出的 PCM(µ-law),不用 MediaRecorder 的片段。** 片段不能單獨解、時間不準;PCM 的每個樣本都在同一個音訊時鐘上。代價是頻寬(一人 128 kbit/s)。
7. **直播用一個固定的延遲,晚到的丟掉。** 延遲不會越拖越大、換人時伴奏不跳。2 秒夠不夠沒量過。
8. **不要靠 `requestAnimationFrame` 判斷歌結束,也不要讓伺服器靠瀏覽器交結果。** 第一次真的房間就因為這兩件沒有任何結果。
9. **旁觀和直播的資料不要等 worker。** 第二次實測之後改成用瀏覽器自己的音高(每 250 ms);worker 慢時排行用預估。
10. **大檔不要經慢的線路從 worker 拿。** 實測:影片、PCM 在約 0.6 Mbit/s 的線上要十幾分鐘,直播上一直沒影片。backlog 的建議是 Core 自己抓原片、壓縮傳、一次一個大檔。(推論:重做時伴奏和影片最好在 Core 那台做或抓,worker 只回小的參考。)
11. **按鈕的狀態要跟著伺服器變,不要只在載入時問一次。** 「她已經在語音頻道了還按不了」就是這個。
12. **(推論)先拿真的人聲建一組錄音,再定門檻。** 文件每一步都寫「沒有真的人聲量過」,有聲判斷、漏音、判音符、對齊檢查、預估和正式的差全是用合成資料調的;第二次實測的 1.2 / 1.4 分到最後也沒查出原因。重做時第一件事應該是錄幾個真人(戴耳機和用喇叭)唱幾首,拿它當測試資料。
13. **(推論)範圍。** 這個功能做了約五天、四萬多行(含測試),橫跨 worker、Core、API、面板、overlay、Stage、經濟、契約;兩次實測後還有基本的問題(線路、分數、流程)沒解。如果重做,先把單人(第一步)用真人唱到分數可信,再做房間和直播。
