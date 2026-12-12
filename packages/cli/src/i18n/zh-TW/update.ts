import type { update as en } from "../en/update.js";

export const update: typeof en = {
  notGit: "不是 git 資料夾，略過 pull",
  wouldPull: "將執行：git pull --ff-only（工作目錄有未提交的變更時略過）",
  gitMissing: "找不到 git，略過 pull",
  dirtyTree: "工作目錄有未提交的變更，略過 git pull（使用 --no-pull 可不顯示此訊息）",
  pullFailed: "git pull --ff-only 失敗：分支已分岔，或網路無法使用",
  pullAborted: "pull 失敗，未變更任何建置",
  pulled: "已更新到最新的提交",
  alreadyCurrent: "已是最新版本",
  depsCurrent: "相依套件  與 pnpm-lock.yaml 一致",
  wouldInstall: "將執行：pnpm install",
  installing: "正在安裝相依套件（pnpm install）…",
  installFailed: "pnpm install 失敗",
  installAborted: "相依套件無法安裝，未執行後續的建置",
  depsInstalled: "相依套件  已安裝",
  building: (label) => `正在建置 ${label}…`,
  buildRetry: (label) =>
    `${label} 建置失敗；改用不壓縮的方式重試（防毒軟體鎖住 esbuild 暫存檔時常見）`,
  buildFailed: (label, timedOut) => `${label} 建置失敗${timedOut ? "（逾時）" : ""}；輸出未變更`,
  noIndexHtml: (label) => `${label} 建置完成但沒有 index.html；保留原本的 dist`,
  swapFailed: (label, error) => `${label} 已建置，但替換 dist 失敗：${error}`,
  swapHint: (next) => `新的輸出位於 ${next}；關閉佔用 dist 的程式後手動重新命名即可`,
  built: (label) => `${label}  已建置`,
  unusedSkipped: "未使用，略過",
  wouldBuild: (label, why, command) => `將建置 ${label}（${why}）：${command}`,
  notBuilt: "尚未建置",
  upgradeHint:
    "以 npm 安裝的版本：請以 `npm update -g miyoria`（pnpm：`pnpm update -g miyoria`）升級套件，再重新執行 `miyoria update`",
  noHostToml: "沒有 host.toml，略過服務的同步與重新啟動（`miyoria add <服務>` 會建立它）",
  servicesSection: "服務",
  envsCurrent: "Python 環境皆與 uv.lock、extras 和 service.toml 一致",
  wouldSync: (services) => `將同步 Python 環境：${services}`,
  wouldStopSyncStart: (services) => `將停止、同步、再啟動（經過保護）：${services}`,
  wouldRestart: (services) => `將重新啟動（經過保護）：${services}`,
  asksFirst: "下載前會詢問一次（--yes 不詢問）",
  guarded: (service, detail) => `${service}  正在翻唱或直播，未變更：${detail}`,
  filesSkipped:
    "未下載模型檔；之後可用 `miyoria doctor --fix` 補齊（缺少必要檔案的服務 hostd 不會啟動）",
  notRestarted: (services, commands) =>
    `未重新啟動（--no-restart）：${services}。要使用新版本時：${commands}`,
  busyNotRestarted: (services, commands) =>
    `仍在忙碌，未重新啟動：${services}。待空閒後執行 ${commands}（需要同步 Python 環境的服務，請重新執行 \`miyoria update\`）`,
  incomplete: (count) => `${count} 項未完成，請見上方訊息`,
  planTitle: "更新計畫（模擬執行，不會變更任何內容）",
  done: "完成。",
  doneNoRestart:
    "完成。已在執行的服務未重新啟動（--no-restart）；要使用新版本時請執行 `miyoria restart <服務>`。",
};
