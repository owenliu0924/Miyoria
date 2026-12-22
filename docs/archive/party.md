# 派對遊戲:拿掉之前留下的經驗

> 2026-12-22 寫。`packages/play/party`(猜歌、海龜湯)沒有人在玩,拿掉了。這份是給以後想重做的人:它是什麼、框架怎麼運作、學到什麼、哪些沒解決。程式在 git 的 `c6c722dd`(最後一個還有它的 commit),怎麼拿回來見 §5。
>
> 寫法:能從程式、註解或 commit 查到的才寫成事實,檔名是 `c6c722dd` 的;只是我的推論的地方標「(推論)」,沒有查到的寫「未查」。原本的設計在 `docs/archive/design/v4-plan.md` §9.1 和 `v5-play.md` §5。

## 1. 它是什麼

模組 `party`:她在一個 Discord 頻道裡主持的小遊戲,一個頻道一次一場。誰都可以請她開(跟她說,或 `/game party`、`/miyo` 的「派對遊戲」頁),不會自己開始。

| 遊戲 | 在哪裡 | 玩法 |
|---|---|---|
| 猜歌 `song` | 語音 | 放她唱過的歌的 15 秒片段搶答,一場 8 首,每首 60 秒。片段是 `packages/sing/src/clips.ts` 從她的翻唱裡切的;程式比對歌名,「很接近」的答案由她判定 |
| 海龜湯 `soup` | 語音或文字 | 她念湯面,大家問是非題,15 分鐘後公布湯底。題庫只有 5 題,寫在 `content.ts` |

問答、文字接龍和故事接龍更早就刪了(v5 第 5 階段)。

## 2. 框架

- `table.ts` 的 `Table` 管哪個頻道在玩、誰在玩、分數、計時器和怎麼結束(玩完、主持人結束、有人說不玩、6 分鐘沒人玩、頻道空了 30 秒、她離開或去做別的事、關機)。語音頻道和它自己的文字聊天算同一個地方。全部同步執行,時鐘、亂數、計時器都用注入的,所以「兩個人同時答對」照到達順序決定,測試不用等。
- `game.ts` 的 `Game` 是一個遊戲的狀態機,只有三種輸入:玩家的話、她的工具、自己的計時器。`Host` 是框架給它的東西(計分、發通知、設計時器)。加一個遊戲就是寫一個 `Game`。
- **遊戲不說話。** 要她知道或可以反應的事是一則 `PartyNote`,模組把它寫成 Observation(`game.party.<game>`),說不說、怎麼說是主線的事;遊戲的狀態另外放在她 prompt 的 `party` 段。
- 她的工具:`party_start`、`party_host`(下一首、提示、算對、不算、結束)、`party_play`(她自己搶答)、`party_ask`(把問題交給裁判)。`/game party` 跑的是同一個 `party.start` 能力。
- 玩家的話先經過 `inspectInput`,和她的其他輸入一樣。
- 接到別的地方的:每分 2 魚幣、一人一場最多 20、至少兩個人玩才給;綁在一碗湯上、自己結算的預測;一起玩過寫成對那個人的證據(`played_together`);那裡在玩遊戲時不用表情代替回覆、說話額度照「表演中」算。

## 3. 學到什麼

1. **秘密不要給主持的模型。** 她的 prompt 和工具結果都沒有湯底,只有湯面和問過的問題。判定是另一個模型呼叫(`LlmSoupJudge`),只能回 `yes` / `no` / `irrelevant` / `close` / `solved` 其中一個,所以玩家叫它「把湯底貼出來」也沒有地方貼。
2. **沒給她,她還是可能知道。** 有名的題目她自己記得:真的發生過她把「按鈕」說出來(`1e470635`)。所以每題要列會洩底的字,她的台詞送出前先比對(`GameSecrets`),有人問過的字才放行,擋下來就改說裁判的那句話。題庫用自己寫的題目比較好(推論)。
3. **判定的結果和她對那句話的回覆是同一件事。** 兩個分開送,她會講兩次;所以通知共用那句話的 key(`PartyNote.answers`)。
4. **結果只能從遊戲來。** 預測照遊戲回報的結果結算,聊天裡說「猜中了」不算數。
5. **計分和計時放在程式裡**,模型只負責主持和模糊的判定。

## 4. 沒解決的(GitHub issue 124)

1. **`/game party` 開海龜湯,回覆說開始了,但沒有人看到題目。** 回報的聊天記錄到約 45 秒後為止,她在講別的事。
   可能的原因(程式支持,那一場的事件未查):指令開的局沒有她的回合可以接,湯面只用一則 `open` 通知給她(`actions.ts` 的 `party.start`)。那是「可以反應」的 Observation,要搶發言權,也不算對她說的話;她沒講,題目就不會出現。而指令的「開始了,她會接著主持」只看能力有沒有執行成功,不看題目有沒有貼出來。重做時湯面應該由程式貼。
2. **在聊天裡請她開的局,說好 15 分鐘,一兩分鐘就公布答案了;有一局公布的是另一局的答案。**
   程式的計時是 15 分鐘,沒人玩 6 分鐘才會結束,對不上。回報裡大部分題目不在題庫裡,所以很可能她沒有呼叫 `party_start`,是自己憑記憶主持的:沒有計時、沒有裁判、也沒有狀態隔開兩局(推論;那幾局有沒有工具呼叫未查)。重做時要能分辨「她在聊海龜湯」和「遊戲開著」。

另外:進行中的局和最近 20 場結果只在記憶體裡,重開就沒了。

## 5. 還留著什麼,怎麼拿回來

這個模組沒有自己的資料表。舊資料裡還會看到這些,所以相關的值沒有刪:

| 留著的 | 在哪裡 |
|---|---|
| 魚幣流水 `play` / `game_finish`(key `play:party:…`),和 `game_join`、`game_finish`、`game_win` 三種活動名 | `packages/economy`、`packages/types/src/participation.ts` |
| 預測的結算方式 `soup`(和更早的 `goal`)。不能再開;還開著的在截止後 `prediction_auto_wait_minutes` 全部退回 | `packages/economy/src/predictions.ts`、contracts |
| 成就「第一次一起玩遊戲」「一起玩了 20 次」:有的人留著,不再發 | `packages/economy/src/achievements.ts` |
| 生活紀錄的 `event`(辦活動) | `packages/heart/mind/src/life/log.ts` 的 `RETIRED_LABELS` |
| 對一個人的證據 `played_together` | `packages/contracts/events/src/heart-log.ts` |
| 舊設定 `[modules.party]`、`llm.purposes.party`、`modules.sing.clip*`:照樣能啟動,只警告一次 | `packages/core/src/removed-config.ts` |

拿回來:

```sh
git checkout c6c722dd -- packages/play/party packages/sing/src/clips.ts packages/types/src/party.ts packages/types/src/party-overview.ts
```

接線(模組註冊、設定、`/game party`、`/api/party`、面板的卡、經濟的獎勵和預測、台詞的 `GameSecrets` 檢查、`play` 評測的兩個部分)看拿掉它的那個 commit(`b90fe73a`,`refactor(play): remove the party games and everything that wired them`)的 diff。
