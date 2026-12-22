# 待辦

> 只放跟「給朋友看的 Neuro」有關、真的打算做的事,**不超過一頁**。加一條之前先問:朋友一起掛語音的晚上,會因為這個更好笑嗎?以前累積的完整清單(含 45 題待決定)收在 [archive/design/backlog.md](archive/design/backlog.md):查細節用,沒有搬過來的就是先不管。

## 先修的

1. **語音太慢。**11 月 7 日到 10 日量到,對方講完到她出聲的中位數是 6 秒(`packages/voice/voice/src/filler.ts`),之後沒有重量。
2. **聲音沒有情緒。**現在的語音合成模式不吃情緒指示(`workers/tts/server.py`);她的參考音也少了 `ref.txt`(參考音實際說的那句話)。
3. **文字頻道聊到一半就聽不見。**接著她的話說、但沒有 tag、回覆或叫名字,只算路人閒聊(`packages/brain/selfhost/src/host.ts` 的 `#call`)。語音有這個判斷,文字沒有。
4. **插話看額度,不看內容。**額度給了間隔過後的第一句,後面更有趣的就錯過(`packages/brain/self/src/triage.ts`)。
5. **「安靜一點」沒有作用。**她用 `channel_activeness` 調低自己的話量,但決定何時插話的程式不讀它。
6. **她沒有自己的生活。**逛網路、寫日記有列表(`packages/heart/mind/src/life`),沒有東西會叫她去做;文字頻道半小時沒人說話,她自己起頭的話也會被擋掉(`packages/brain/arbiter/src/floor.ts`)。

3 到 6 是 2026-12-22 讀程式看到的,還沒有在線上確認。

## 要在線上試的

- 說「餵你白飯」,扣款的卡片要跳出來。
- 開台時摸她的頭,她要有反應。
- 叫她打一張 osu!(用講的、傳連結各一次),聽她邊打邊講會不會太吵或太少(`[modules.osu] talk_every_s`)。
- 進語音、對話、打斷、唱一首歌、Go Live,各試一次。

## 成員回報的

- [無法簽到](https://github.com/owenliu0924/Miyoria/issues/137)(12 月 8 日):還沒查;那時整套服務可能已經停了。

## 先不做,但別忘記

- **她自己的一台電腦**(裝過的東西會留著的沙盒):要先有一台能跑 Docker 的電腦。
- **CG**:聊天裡發生特別的事時,把那一刻畫成一張圖,一張獨一無二。畫圖的程式還在(`packages/workspace/imagegen`,她有 `image_make`),缺的是選好模型、一台跑 ComfyUI 的電腦,和畫她外觀的授權;生圖抽卡先不做。
- **osu! 以外的遊戲**:先看 [archive/games.md](archive/games.md),等 osu! 真的好玩再說。
- **授權條款**:還沒選,所以別人現在不能使用或修改這個專案。
