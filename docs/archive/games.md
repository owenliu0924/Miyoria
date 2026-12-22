# 她玩遊戲:拿掉之前留下的經驗

> 2026-12-12 寫。「她玩電子遊戲」這一整塊(Minecraft 模組加 adapter、Neuro Game SDK 橋接、osu! 擴充、`packages/play/game` 的遊戲導演、SDK 的遊戲介面)因為專案收斂到核心(會串流的 AI VTuber)要拿掉,之後從頭重新設計。這份是給以後重做的人:程式已經不在了,這裡寫它做成什麼樣子、難的地方、哪些數字和協定是重點、哪些沒解決。程式都在 git 的 `2c398566`(main 上最後一個還有它的 commit),怎麼拿回來見 §6。
>
> 寫法:能從程式、註解、測試、設計文件或 commit 查到的才寫成事實,檔名是 `2c398566` 的;只是我的推論的地方標「(推論)」。沒有記錄的就寫沒有記錄。原本的設計和調查文件留在 `docs/archive/design/`(`minecraft-findings.md`、`minecraft-autonomy.md`、`v6-body.md`、`v4-plan.md` §11),細節比這份多。
>
> 派對遊戲(`packages/play/party`:海龜湯、猜歌)**不在**這次拿掉的範圍,它是 Discord 上的小遊戲,和這裡的「她操作一個電子遊戲」是兩條路。(2026-12-22 也拿掉了,見 [party.md](party.md)。)

## 0. 一段話

遊戲 adapter 是一個擴充(manifest 的 `kind` 有 `game-adapter`、`game = "<id>"`),在擴充主機裡註冊 `game.<id>` 的任務執行器,發 `game.<id>.*` 事件。`game start` 之後,Core 裡的遊戲導演(模組 `game`)每 `decide_secs`(20 秒,事件會提早)透過執行器 `observe` 一次,用 `game` 用途的模型(JSON 模式)要一個 `{goal, action, commentary, …}`,把動作當成一個有 id 和預算的任務開始(經過閘門,能力 `game.act`),從任務的 `done` / `failed{code}` 事件知道結果;評論經 Arbiter 變成她說的話。Minecraft 是唯一被導演真的玩過的遊戲:Fabric 客戶端模組 `miyoria-bridge` 在本機開 WebSocket,能力來自 Baritone(和可選的 AltoClef),逐幀的保命在模組的反射層。**整塊只有一場真的遊玩(2026-11-08,Minecraft),結果是「幾乎不能玩」**;之後所有修正都只在單元測試裡驗過。Neuro 橋接沒接過任何真的遊戲;osu! 只有工具和點譜佇列,導演不管它。

## 1. 做到哪裡

### 1.1 時間線

| 日期 | 內容 | 主要 commit |
|---|---|---|
| 11-01 | TypeScript 改寫時就有遊戲導演和 Minecraft adapter(更早在 Rust 版) | `1a7311e50` |
| 11-02 | 「去玩」從頭到尾通、遊戲內聊天變成自己的對話(`game.chat`);Baritone 改用 api jar;不作弊的 Baritone 設定、能合成;導演依背包一步一步玩 | `599f93896` `8eb591d0b` `8285adec6` `b269625fa` |
| 11-03 | 自己開遊戲(Prism)、反射層、`obtain` 規劃器、失敗防呆;任務執行器契約(SDK `TaskRunner`)、模組回報任務生命週期;osu! 工具擴充(PR 1);osu! 的 game adapter 當天加進來又撤掉 | `1771c4a00` `a4ddfa211` `a27606381` `419e52037` `021fdaf69` `7d3be7edd` |
| 11-06、11-07 | 開遊戲以 launch 任務結束;Arbiter 不重複同一個遊戲事實、不對空房間一直講;11-07 的事故變成重播測試;執行中的任務可以被改向 | `337775f38` `79ba10599` `5ab114a23` `f4b102911` |
| 11-08 | **唯一一場實玩**(00:08–02:21),owner 說「幾乎不能玩」,調查暫停;同天外部貢獻的 PR 5、6(生存、速通配方)開出來 | 見 §1.2 |
| 11-10 | V4 §11.2 的九項修正(有進展才算完成、食物、天黑避難、死後撿回、做法暫停、技能);Neuro SDK 橋接 | `68ba143a3` `12b1ccf46` `30d97e0fd` `61be3671e` `cae4ee104` |
| 11-12 | PR 5、6 挑過後經 #29 合進來(`drop`、岩漿倒水、窒息;配方和中文名) | `629f887f5` `ab8b7d344` `07a67b7a7` |
| 11-12 | owner 寫 `minecraft-autonomy.md`(議程層、志向、四層防線),沒有實作 | |
| 11-14、11-15 | 搬進 `packages/play/game`;事件改成有 schema 的定義;擴充協定 2 | `dff0bbe1b` `9d563e185` `76e39614d` |
| 11-19 | osu! 改成只用 vision 學生、觀眾點譜佇列 | `2ddf38f5c` `7bee8300a` |
| 11-21 | 預測可以綁在她的遊戲目標上(和海龜湯),自己結算 | `ea6217e6` |
| 11-29 | 階段 8「身體」設計(`v6-body.md`);第 0 批:遊戲 adapter 要列在 `host_game_adapters` 才跑在主機上、擴充結束時寫出原因 | `a39b0302` `ff71aafd` `4a10a503` |
| 12-12 | owner 停掉所有階段的工作;這一塊拿掉 | |

看歷史:`git log --oneline 2c398566 -- extensions/minecraft extensions/neuro extensions/osu packages/play/game packages/sdk/src/game.ts`(搬家之前的路徑是 `packages/game`)。

### 1.2 唯一的一場實玩(2026-11-08,`minecraft-findings.md` §1)

從 `log_events` 重建(`source` `game.minecraft`、`game.director`、`game.session`、`arbiter.game`,1,929 筆)。2 小時 13 分,死 5 次。

| 項目 | 值 |
|---|---|
| 目標結果(150) | precondition 52、done 41、invalid 35、timeout 7、unreachable 5、not_found 5、gave_up 3、reported 2 |
| 41 個「done」 | 真的讓背包變了的約 8 個;19 個是 `stop`、7 個是 `explore` 跑滿時間沒找到、4 個是「已經有了」 |
| 連續沒做成 | 最長 25 次;同一個錯誤碼最長連 6 次 |
| 目標間隔 | 中位數 5 秒(3–5 秒的失敗迴圈) |
| 最常見 | `stop` 64、`obtain bread` 35、`obtain fishing_rod` 19、`obtain wooden_pickaxe` 18 |
| 其他 | 受傷 36、反射 55(溺水 23、逃跑 22)、敵人靠近 57 |

經過:一進去是晚上、在水裡、8 血;一開始就用 `obtain` 要麵包、熟牛肉(只會合成,不會打獵、煮);木鎬重做花了約 22 分鐘;最後半小時漂在海上,`explore` 看不到陸地也算完成,餓到 0,第 5 次死掉。

之後的修正(§3)**沒有一項在遊戲裡跑過**。`minecraft-findings.md` §7 列著只有實玩才能確認的事,都還沒確認。

### 1.3 階段 8 停在哪裡

`v6-body.md`(11-29):六批,每批用一場真的遊玩驗收。owner 的決定:第一個遊戲是一個 Neuro SDK 相容的回合制遊戲(候選清單還沒列給他)、回合制遊戲由她自己的主迴圈決定(不是導演)、Minecraft 的 PR 30、44、45、46 等第 4 批實玩之後再決定、Wordle(PR 60)第 1 批之後再審、osu 先等。第 0 批做完(上面兩個 commit),第 1 批沒開始。那五個 PR 都沒合,內容沒有進 main,這份也沒讀它們。

## 2. 每一塊在哪裡、做什麼

### 2.1 位置

| 塊 | 路徑(`2c398566`) | 大小 |
|---|---|---|
| Fabric 模組 `miyoria-bridge`(Java 21) | `extensions/minecraft/mod` | 73 檔、約 7,500 行 |
| Minecraft adapter(擴充 `miyoria.minecraft`) | `extensions/minecraft/adapter` | 34 檔、約 7,200 行 |
| 協定、設定步驟 | `extensions/minecraft/PROTOCOL.md`、`SETUP.md`、`README.md` | |
| Neuro SDK 橋接(擴充 `miyoria.neuro`) | `extensions/neuro` | 18 檔、約 2,200 行 |
| osu! 擴充(`miyoria.osu`) | `extensions/osu` | 10 檔、約 1,000 行 |
| 遊戲導演、遊戲內聊天 | `packages/play/game`(模組 `game`、`game.chat`) | 29 檔、約 9,800 行 |
| SDK 的遊戲介面 | `packages/sdk/src/game.ts`(`registerAdapter`、`GameInfo`、`GameActionSpec`) | |
| 共用的型別 | `packages/types/src/attention.ts`(遊戲事件的 key)、`game-outcome.ts`(`GameTaskOutcome`)、`activity.ts`(`GameResume`)、`task-executors.ts` | |

接在別的模組裡的地方見 §6 的表。

### 2.2 Minecraft:模組(`PROTOCOL.md`)

- **版本**:Minecraft 1.21.1、Fabric Loader ≥ 0.16、Fabric API 0.116.17+1.21.1、Baritone 1.11.3(**`baritone-api-fabric`**,不能用 `standalone`:那個連 API 都混淆了)、AltoClef MiranCZ 分支 0.19(可選;它內建自己的 Baritone,兩個不能一起放)、Java 21。
- **連線**:`ws://127.0.0.1:7890`,token 在 `<遊戲目錄>/config/miyoria-bridge.json`(第一次啟動產生)。第一則必須是 `hello`(5 秒內、token 對),否則 close 1008;帶 `Origin` 的連線(瀏覽器)拒絕。`hello_ack.capabilities` 說有沒有 `baritone`、`altoclef`、`screenshot`、`tasks`。
- **請求**:`baritone`(goto、mine、follow、explore、farm、build、raw)、`altoclef`、`craft`、`smelt`、`place`、`chat`、`look`、`use` / `attack`、`select_slot`、`respawn`、`stop`、`screenshot`、`quit`、`drop`。錯誤碼:`not_visible`、`too_far`、`missing_items`、`needs_station`、`busy`、`reflex_active`、`game_paused`、`not_in_game`、`baritone_unavailable` 等,每個帶一句說明(adapter 轉成告訴她下一步的繁中句子)。
- **任務生命週期**(§6.1):工作請求帶 `task` id,模組自己判斷結束並送 `task_started` / `task_progress` / `task_done` / `task_failed{code}`;一次只有一個任務(她只有一個身體),新的取代舊的(`superseded`)。之前是 adapter 從 Baritone 的路徑事件猜,猜錯過(`5fd28b71a`:每段路的 `goal_reached` 被當成完成)。
- **反射層**(§7):每個 client tick,只在 adapter 連著時跑,一次一個,依優先順序可以接手:`lava`、`suffocation`、`falling_block`、`drowning`、`flee`、`fight`、`eat`、`unstuck`、`pickup`。只對她看得到的目標。反射期間移動身體的請求回 `reflex_active`。
- **不作弊**(§8):進世界後強制 `legitMine true`(只挖眼睛看得到的礦)、`freeLook false`、`smoothLook true` / `smoothLookTicks 10`、不畫路線。`goto {block}` 和 `observe` 也只用看得到的方塊。
- 暫停中查方塊掉落物會讓整個遊戲卡死(`ec8c141fa`、`daf26ea92`):暫停時 `mine` / `craft` / `smelt` 回 `game_paused`,查找改到 client thread 外。

### 2.3 Minecraft:adapter

- 21 個目標(`describe().actions`):`goto`、`mine`、`follow`、`explore`、`farm`、`build`、`obtain`、`hunt`、`shelter`、`recover`、`place`、`chat`、`stop`、`look`、`attack`、`use`、`select`、`respawn`、`drop`、`launch`、`quit`,各有 schema 和建議的 `budget_s`;加上一份進度指南 `guide`(`guide.ts`),只給導演的 prompt。
- **`obtain {item, count, strategy?}` 是拿東西的唯一入口**:`plan`(`planner.ts` + `obtain.ts`,依配方、熔爐、掉落物、鎬的等級往回推;每一步做完從真的背包重新規劃)、`altoclef`、`craft`。同一步失敗兩次就結束並說卡在哪。
- **有進展才算**(`progress.ts`):用身體的任務前後各看一次背包,`done` 帶 `data.outcome`(`GameTaskOutcome`:`progressed`、`gained`、`lost`)。
- **天黑和死掉**(`survival.ts`):從快照看出黃昏就送 `night_started`;`shelter` 有床就睡、沒有就往下挖三格封頂;`recover` 走回死掉的地方撿(6 分鐘內、同一維度)。
- **自己開遊戲**(`launcher.ts`):`prismlauncher --launch <實例> [--world <存檔>]`,detached;找 Prism 的順序和錯誤碼寫在 README §7。**這台的 Prism 從來沒被它真的開過**(README §9)。
- 設定:`[extensions."miyoria.minecraft"] minecraft_dir`(含 `config/` 的那層),每次重連重讀 token。

### 2.4 遊戲導演(`packages/play/game`)

- `director.ts`(約 2,200 行)是主體。決定的 prompt 有人設的前 600 字、觀察摘要、最近 12 個事件、這場每一步的紀錄(`record.ts`)、暫停中的做法(`methods.ts`)、學到的技能(`skills.ts`)。模型回 `{goal, goal_status, action, commentary, mood_nudge, want}`(`decision.ts`)。
- 目標有成功條件 `want: {item, count}`(背包有了才算);`max_attempts` 3、`max_goal_steps` 8、`max_goal_secs` 600。
- 做法暫停(`methods.ts`):同一個做法(`obtain:bread`)同一個碼失敗 2 次暫停 600 秒;`invalid` 整場不再用;`method_release = "changed"` 時要有東西變了才放回來。用 11-08 的紀錄重播:`obtain bread` 32 次只放行 9 次。
- 舊的低階防呆(`guard.ts`):失敗後 45 秒內不送 `goto`、`mine`、`look`、`attack`。
- 導演的決定是工作車道上同一個任務的一步一步(`director_lane`,`61be3671e`);技能存在她的技能庫(技能名 `game-minecraft`,經閘門)或設定存放(`WorkLane.keep`)。
- 評論(`narration.ts`):每件事一個穩定的 key(`game:craft:stone_pickaxe`),45 分鐘內不再要求說同一件事;危險類(受傷、敵人、反射)120 秒;一般評論至少隔 15 秒、重要的 3 秒。Arbiter 照 key 判斷能不能說。
- 遊戲內聊天(`chat.ts`,模組 `game.chat`):玩家聊天變成平台 `minecraft` 上的一個頻道,她照一般頻道回;玩家可以用 `!link <code>` 連到 Discord 帳號。遊戲的文字當成不可信的輸入。
- 指令(`commands.ts`):`/game start|stop|goal|status`;她自己的工具 `game_start`、`game_goal`、`game_stop`。

### 2.5 逾時(`timeouts.ts`,由內而外,每一層比它包住的那層晚放棄)

模組一個請求 10 秒 < 導演的一次控制呼叫 20 秒(`tool_timeout_secs`)< 主機 RPC 30 秒(`[modules.extensions] call_timeout_ms`)< 任務預算(目標建議的,否則 240 秒,不超過 600)< 主機替沒回報的任務判 `timeout`(預算 + 5 秒)< 目標上限 600 秒。開遊戲另一條:`launch` 240 秒 < ActivityManager 300 秒。模組啟動時用 `timeoutViolations` 檢查設定有沒有違反這個順序,違反只寫警告。

### 2.6 Neuro SDK 橋接(`extensions/neuro`)

照 SDK 的 `API/SPECIFICATION.md`(2026-08-21 讀的版本,SDK repo 的 commit `0cad33ac`)做的伺服器:遊戲連上來 `startup`、`context`、`actions/register|unregister`、`actions/force`,橋接送 `action`、收 `action/result`。數字:預設 `127.0.0.1:8000`(port 不是規格給的)、`serve = false` 時不綁 port、一次一個遊戲(第二個 close 1013)、兩輪 ping 沒回就放掉、`result_timeout_s` 20、強制選擇失敗重試到 `force_max_attempts` 5、說明 600 字、schema 4,000 字、最多 48 個動作。遊戲的文字全部當資料(去控制字元、模型的特殊標記,包進資料區塊)。`speech_finished` 是從逐句播放事件推的近似。

**沒接過真的遊戲**;哪些遊戲整合了這個 SDK 也沒查過。不在 `directed_games` 的預設值裡,所以 `game start neuro` 會被拒絕;`force` 不是觸發事件,要等下一次排程。線上啟動時當過;第 0 批查到 entry 載入失敗(例如 build 過期)和沒人接住的 rejection 都會讓它結束,原因現在寫進模組狀態(`4a10a503`),當掉本身的原因沒有記錄。

### 2.7 osu!(`extensions/osu`)

只轉指令,不碰遊戲:AI 本體是外部專案 osu_rl 的 vision 學生(只看畫面),坐在直播機上一個它自己 build 的 lazer fork 前面,連私人伺服器。擴充給工具(`osu_ai_status`、`osu_ai_list_rooms`、`osu_ai_join_room`、`osu_ai_leave_room`、`osu_ai_play_map`)和 `/queue osu request|list|skip|clear|status|join|leave`,打 osu_rl 的 HTTP(`queue_url` 8766、`seat_url` 8767,金鑰 `MIYORIA_OSU_TOKEN`)。導演不管它。11-17 在直播機上用 HTTP 實際點過一張譜,打完了(README 的測試一節);進房、自動準備、離開沒在真的房間測過。設定步驟在當時的 README。

### 2.8 SDK 和擴充主機

- `game.<id>.*` 的主題和 `game.` 開頭的工具只屬於 manifest 說自己是那個遊戲的 adapter,主機拒絕別人發;遊戲工具不出現在聊天回合的工具清單,她只能經閘門的能力動到遊戲。
- 沒有自己執行器的 adapter,它的 `act` 被包成一步就結束的任務。
- 11-29 之前,manifest 寫 `game-adapter` 就跑在主機上、跳過沙盒,沒有檢查是不是自家的;之後要列在 `[modules.extensions] host_game_adapters`(預設自家的三個)。

## 3. 難的地方和做過的嘗試

1. **「完成」不代表有進展。** 11-08 的 41 個 done 只有約 8 個有變化。改成任務前後比背包,沒有進展的 done 算一次失敗,`stop` 變成即時動作(不是目標)。只有單元測試。
2. **她一直換說法要同一個東西。** 70 個不同的目標文字講的是同一個問題。先後做了三種保護:低階防呆(45 秒不送移動類動作)、PR 8 的「同一個目標字串失敗兩次暫停」、`methods.ts` 的「做法 = 動作 + 物品」;合併時只留下第三種(`9ba18e478`),因為用目標字串當鍵擋不住換說法。
3. **動作的切法讓她選錯。** `obtain` 一開始只會合成,她拿它要食物(invalid + precondition 87 次)。補了打獵、熔爐、收成、`{item:"food"}`。打獵靠準心剛好對到動物:模組的 `nearby_entities` 沒有座標,這件一直沒改。
4. **叫醒她太多次。** 57 次敵人靠近和 55 次反射結束都觸發決定,讓她重新規劃還在跑的事。改成交給反射,不再觸發。
5. **多層逾時互相打架。** 寫成一份由內而外的表(§2.5)並在啟動時檢查。
6. **不作弊、看起來像人。** Baritone 預設會透視挖礦、鏡頭不動身體橫著走;模組強制 legit 設定,只用看得到的方塊。這些行為沒在遊戲裡看過(README §9 的清單)。
7. **被叫停又自己開回去。** 11-07:被叫停 Minecraft 之後幾秒內又開了。Arbiter 在她 `stop` 之後替她自己的開始擋住 `game.start`(`game-hold.test.ts`);另一層「有人說不要玩就替她寫 deny 規則」在階段 3 跟著舊回合刪掉,事故評測 `mc-owner-rule-never-written` 到拿掉時還是已知失敗。
8. **同一件事講了又講。** 11-07 大多數重複不是遊戲事件,而是決定迴圈的自由評論一直提同一件事;用 `narration.ts` 的 key 加 Arbiter 的「說過了」擋(`79ba10599`)。

## 4. 沒解決的、已知的問題

- **整塊沒有通過任何真的遊玩。** 11-08 之後沒有再玩過;§1.2 以後的修正、議程層的設計、Neuro 橋接都沒碰過真的遊戲。
- `minecraft-findings.md` §7 的清單全部沒確認:打獵打不打得到、`farm` 附近沒作物時會不會馬上閒下來、避難挖坑遇到洞穴或岩漿、`select_slot` 只找快捷列、`recover` 死在水裡或很遠、她會不會真的換做法而不是換說法、一次決定的延遲和花費。
- 模組的 `nearby_entities` 沒有座標(打獵要靠運氣)。
- adapter 用 Prism 開的是 Core 那台的遊戲,不是直播機(backlog);`miyoria add` 不管 JDK 和 mod jar(要 `miyoria update`)。
- 導演是唯一還在用縮減過的工作線(`[modules.agent.work]`)的東西;`GameControlKey` 只有測試在讀(backlog)。
- `task_together` / `played_together` 的證據沒人寫:Minecraft 沒有玩家名單(backlog)。
- 議程層(`minecraft-autonomy.md`:志向、需求值、四層防線、蓋建築、多人)只有設計;owner 沒決定的三件(志向清單和權重、多人伺服器誰算主人、AltoClef 要不要必裝)沒定。
- 外部貢獻的 PR 30、44、45、46(Minecraft,約一萬行,#46 有衝突)、60(Wordle 加直播頁,約一萬五千行,有衝突)沒合、沒審完。
- 事故評測 `mc-owner-rule-never-written`、`mc-said-back-to-minecraft-no-action` 拿掉時是已知失敗。

## 5. 外部依賴

| 東西 | 用在 | 備註 |
|---|---|---|
| Baritone 1.11.3 `baritone-api-fabric` | 模組的腳和手 | LGPL-3.0,不進版控;`./gradlew downloadBaritone` 從 GitHub Releases 抓。沒有 jar 時測試用 `src/baritoneStub` |
| AltoClef 0.19(MiranCZ 分支) | 可選的高階任務 | 方法簽名照 jar 寫的,沒實跑 |
| Fabric Loader / API、Java-WebSocket(jar-in-jar) | 模組 | JDK 21 建置 |
| Prism Launcher | 自己開遊戲 | |
| Neuro Game SDK 規格 | 橋接 | 只照規格文件,沒有用它的程式 |
| osu_rl、lazer fork | osu! | 外部專案,在直播機上 |

AIRI、Mindcraft 都用 mineflayer(無畫面的假玩家),我們是真的開客戶端,所以他們的容錯可以借、程式不能搬(`minecraft-autonomy.md`)。

## 6. 把程式拿回來

整個資料夾只給遊戲用的,可以直接拿回來:

```
git restore --source=2c398566 -- \
  extensions/minecraft extensions/neuro extensions/osu \
  packages/play/game \
  packages/sdk/src/game.ts packages/sdk/test/game.test.ts \
  packages/types/src/game-outcome.ts \
  tools/eval/src/subjects/guard.ts \
  tools/replay/test/incidents-2026-11-07.test.ts
```

共用的檔裡的遊戲部分要手動搬(那些檔之後會繼續改,整個蓋回去會把別的改動弄掉);用 `git show 2c398566:<路徑>` 看當時的樣子,`git show <拿掉的 commit> -- <路徑>` 看拿掉了哪幾段。拿掉的 commit 在分支 `cut-games` 上這份之後:擴充和 mod jar 工具(`refactor(extensions): remove the Minecraft, Neuro and osu! extensions …`)、導演和所有接線(`refactor(play): remove the game director …`)、文件;合併後的 hash 用 `git log --oneline -- packages/play/game extensions/minecraft` 找。

| 地方 | 要搬的 |
|---|---|
| Core 接線 | `packages/core/src/modules.ts`(`GameModule`、`GameChatModule`、`WorldModule` 的 `game`、OBS 設定的 `game` 場景)、`config-schema.ts`、`module-ids.ts`、`removed-config.ts`(拿掉時加的那幾行要刪);`packages/play/package.json` 的 exports `./game` |
| SDK | `packages/sdk/src/index.ts`、`extension.ts`(`ctx.game`、`registerAdapter`)、`events.ts` |
| 擴充主機 | `packages/plugin-host/ext-host/src`:`manifest.ts`(kind `game-adapter`、`game` 欄位)、`config.ts`(`host_game_adapters`、`defaultRunIn`、`runPlacement`)、`launch.ts` / `sandbox-launch.ts`(`hostDenied`)、`host.ts`、`extension.ts`(`game_` 工具、`GatedToolsKey`、任務擁有者 `game.<id>`、`initialize` 的 `extension.game`)、`events.ts`(`game.<id>.*` 的保留);`packages/plugin-host/mcp/src/bundled.ts`;`packages/gate/actions/src/gated.ts`;`docs/protocols/extension-rpc.md` 的遊戲 adapter 一節 |
| 型別、契約 | `packages/types/src`:`attention.ts`、`activity.ts`(`ActivityType` 的 `game`、`GameResume`、`ActivityRecovery`)、`task-executors.ts`、`bus-events.ts`、`bus-payloads.ts`、`arbiter.ts`、`impulse.ts`、`emergency.ts`、`live.ts`、`recent-past.ts`、`mind.ts`、`world.ts`;`packages/contracts/events/src` 的 `play.ts`、`extension.ts`、`activity.ts`(`activity.restore`)、`arbiter.ts`、`gate.ts`;`contracts/api/src` 的 `control.ts`(`/api/game/*`)、`body.ts`、`public.ts`、`room.ts`、`inner.ts`、`notebook.ts`、`mind.ts`;`contracts/ext/src/lifecycle.ts`;`contracts/stage-link`、`contracts/overlay` 的活動種類 `game`;之後重產 `packages/contracts/schema/*.json` |
| 大腦 | `packages/brain/activity/src`(`manager.ts` 的開始、停止、重啟後接回、`facts.ts`、`steer.ts`、`texts.ts`、`config.ts`)、`brain/arbiter`(來源 `game`、停了之後擋 `game.start`、`game_hold_mins`)、`brain/self/src/profiles.ts`(她的 `game_start`、`game_goal`、`game_stop`)、`brain/agent`(自我狀態的「在玩」、`signals.ts`)、`brain/selfhost`、`gate/actions/src/emergency.ts`(緊急停止的 `game` 一步) |
| 其他接收者 | 記憶的事實和重啟後的接回(`packages/memory/facts/src/bus.ts`、`recovery.ts`、`module.ts`)、`memory/world` 的「她在玩」、`heart/mind` 生活表的 `game` 列、`heart/self/src/rules.ts`(死掉、成就變成 `game_lost` / `game_won`)、`sing/src/singer.ts`(玩的時候點歌先等)、經濟的預測綁遊戲目標(`economy/src/prediction-watch.ts`、`predictions.ts`)、`commands/src/panels.ts`、`nodes.ts`(`/game start|stop|goal|status`、`game.status`、`game.suggest`;`auth/src/builtin.ts` 留著舊角色的升級)、`api/src`(`control.ts`、`public.ts`、`room/state.ts`)、`live`、`stage/src/link`(遊戲場景)和 `obs-setup.ts`、`apps/overlay`、面板(`GameCard.tsx`、`director-trace.tsx`、`live-state.tsx`、公開站的「她在玩」) |
| CLI | `packages/cli/src/stack/builds.ts`、`checks.ts`、`commands/update.ts`(建置和安裝 mod jar、`--skip-mod`、找 JDK 21) |
| 設定範例 | `miyoria.example.toml`、`packages/cli/templates/miyoria.example.toml` 的 `[modules.game]`、`[modules."game.chat"]`、`[extensions."miyoria.*"]`;`profiles/deepseek-chan/profile.toml` 的 `[llm.purposes] game` |
| 評測 | `tools/eval`(`guard` 一類、`fixtures/mc-*.json`、`game_step`、live 的 `game_start` 題目)、`tools/replay/test/incidents-2026-11-07.test.ts` 和它的 fixtures |

遊戲沒有自己的資料表:技能存在技能庫或設定存放,紀錄在 `log_events`(`source` `game.*`),這些資料都沒刪。

## 7. 如果再做一次

下面只寫文件、程式或那一場實玩撐得住的;標「(推論)」的是我從這些推出來的。

1. **先玩,再寫。** 這是 owner 和設計文件一再寫的(`v6-body.md` §3、§7:「在真的玩過之前再加遊戲功能」列為不做的)。這一塊約 28,000 行(含測試和文件,不算接在別的模組裡的部分),只玩過一場;11-08 之後的九項修正、PR 5、6、議程層的設計都是在沒有第二場的情況下加的。每一步都用一場實玩當驗收。
2. **一開始就有每一步的紀錄。** 11-08 那場要從 `log_events` 倒推,adapter 沒有自己的 log,沒有 recorder;重建出來的數字(§1.2)是整個調查唯一的依據。
3. **完成要由程式判斷,而且要看有沒有變化。** 背包前後比、`want` 成功條件;不要讓模型說完成就算完成。
4. **快慢分開。** 逐幀的保命在模組,模型只管要做什麼和怎麼講(`minecraft-autonomy.md` 的原則,也是 Mindcraft、AIRI 的做法)。不要讓事件一直叫醒模型重新規劃。
5. **擋重複要用「做法」當鍵,不要用模型的文字。** 用目標字串當鍵時,她換個說法就繞過去(§3 第 2 項)。
6. **動作的介面照 Neuro SDK 的樣子:遊戲註冊動作,失敗要附看得懂、知道下一步的說明。** 11-08 的錯誤說明其實寫得不差(`minecraft-findings.md` §1),缺的是狀態快照和換方法的規則。
7. **回合制的遊戲讓她自己決定。** owner 選的(`v6-body.md` §4):講的話和選的步是同一個腦袋,不會嘴上說 A 手上做 B。即時遊戲才需要導演或議程。
8. **(推論)先選一個已經能被程式控制、不用自己寫模組的遊戲。** Minecraft 需要 Java 模組、Baritone、啟動器、OBS 擷取、她自己的帳號,花了大部分的力氣在接線上;那場實玩暴露的問題卻在決定和狀態那一層。`v6-body.md` 的第一批也是改成先找一個 Neuro SDK 相容的回合制遊戲。
9. **(推論)不要為還沒有的第二個遊戲先做通用框架。** `v6-body.md` §7 寫著;這裡的 `game-adapter` 種類、`game.<id>.*` 主題、`directed_games`、Neuro 橋接都是在只有 Minecraft 真的接過的時候做的。
10. **擴充自稱遊戲 adapter 不能就跑在主機上。** 第 0 批補了 `host_game_adapters`;重做時從第一天就要。
