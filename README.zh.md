# dsh-output-language-gate

DeepSeek Harness 的執行時輸出語言檢查（output language gate）。它檢查 agent 產出的文字——助手回覆、寫入檔案、命令 payload——是否符合設定的語言與語域：回覆走偏就在同一回合更正，寫入或命令在生效前拒絕，並在 composer 給用戶一個切換器。

存在的原因：本地大模型即使 persona 寫明 zh-HK，都可能靜靜地改用英文答；只靠 prompt 唔可能好似 runtime 檢查咁強制。

對 DeepSeek Harness `0.3.0-rc.2` 建置並驗證（Cordis `4.2.0`、Schemastery `3.20.0`）；兩個 package manifest 的 peer 依賴寫明對應的已發佈版本。

## 功能

| 面        | 行為                                                                                                           |
| --------- | -------------------------------------------------------------------------------------------------------------- |
| `reply`   | 違規的助手回覆在同一回合更正：gate 前置一條更正 user message 並 steer 該回合，上限 `replyCorrectionsPerTurn`。 |
| `write`   | `write`/`edit`/`apply_patch` 的文字違規，效果執行前拒絕，並附上 model 讀得到的理由。                           |
| `command` | `bash`/`pwsh` 的 payload（例如 `gh pr create --body`）違規，執行前拒絕。                                       |

三個面共用同一個分類器：script 佔比、簡體專用字、語域標記。可配置 judge 模型仲裁邊界判決，按 `judge.onError` fail-open 或 fail-closed。

設定頁有兩行，唔使手改 profile 文件就改到部署默認：**语言检查**（總開關＋預設回覆語言對）與 **检查范围**（provider／model／workspace pattern 同啟用的 check）。兩者都寫入 profile 的 Settings layer，gate 即時讀返。

逐 Session 用 `/lang`（或 composer chip）查看及切換：

```text
/lang                     顯示有效選擇
/lang off                 對本 Session 關閉
/lang inherit             回到部署預設
/lang zh-hk formal        釘住語言與語域
```

## 兩個套件

- `packages/output-language-gate` — Host plugin：分類器、checks、`langGate` Remote、`langGate` Session projection、`/lang` 命令。
- `packages/ui-output-language-gate` — Web client plugin：composer chip（`conversation.input.left`）與兩個 General 設定 row（`settings.general.item`）。

## 安裝入 DeepSeek Harness checkout

把兩個 package 目錄複製到 checkout 的 `packages/guard/output-language-gate` 與 `packages/client/ui-output-language-gate`，再駁通四個接點：

1. **Host row** — base bundle 本身已有 disabled row，在 profile patch 啟用它（見 `examples/profile-patch.yml`）：

```yaml
- id: output-language-gate
  disabled: false
  config:
    enabled: true
    defaultLanguage: zh-hk
    defaultRegister: colloquial
    enable: [chat, gh-issue-pr]
    scope:
      providers: [basalt, ninfer]
      models: ["Qwen4*", "qwen*"]
      workspaces: ["C:/work/**"]
```

2. **Client row** — 寫入 `packages/bundle/web-app/cordis.patch.yml`，並在 `packages/bundle/web-app/package.json` 加依賴：

```yaml
- id: ui-output-language-gate
  name: "@deepseek-ai/dsh-client-ui-output-language-gate"
```

3. **Remote mount** — 必須在 `packages/api/remotes/src/client/index.ts` mount 生成的 Remote namespace，否則 client fiber 永遠 pending，兩個 UI 都唔會出：

```ts
import langGateRemote from '@deepseek-ai/dsh-output-language-gate/remote'
// apply() 的 contribution 名單內：
webRemote, langGateRemote,
```

4. **Build wiring** — 加入 `tsconfig.host.json` / `tsconfig.client.json`，跟 harness 套件慣例 `pnpm install`、`pnpm run build:artifacts`。

## 設定

| 欄位                                 | 意義                                                                                                        |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `enabled`                            | 部署級 volatile 開關；Session 選擇可覆蓋。                                                                  |
| `defaultLanguage`、`defaultRegister` | 繼承預設值（volatile）。                                                                                    |
| `replyCorrectionsPerTurn`            | 同回合更正預算（預設 1）。                                                                                  |
| `enable`                             | 要跑的 check id，按次序：`chat`、`docs-en`、`docs-zh`、`gh-issue-pr`。Volatile。                            |
| `checks`                             | 內聯 check 定義：`surface`、`language`、`register`、`action`、`tools`、`paths`、`commandPattern`、`judge`。 |
| `languages`                          | 額外語言 profile，merged 在內建 `zh-hk`、`zh-hk+en`、`en`、`ja-en` 之上。                                   |
| `classifier`                         | 啟發式分類器的佔比與標記門檻。                                                                              |
| `scope`                              | provider／model／workspace pattern，收窄 gate 適用範圍。Volatile。                                          |
| `judge`                              | 可選仲裁模型路由與 `onError` 政策。                                                                         |

所有列出的語言 × 語域組合都會出現在 chip 與設定 row；分類器尊重 Session 的語域覆蓋，否則用 check 自己的語域。

## Model 體驗

每次更正多一個 model 請求（有上限），更正文字是普通 user message，因此入 log、可 replay。拒絕以 tool error 形式到達，`info: { name: 'LANG_GATE', code: 'LANG_GATE_REJECTED' }`，model 讀得到被攔的原因，唔會靜靜被跳過。

## 已知限制

- 分類器是啟發式：script 佔比加標記計數，不是語言模型；邊界判決可交給可選 judge。
- reply 面只檢查每個回合最後一條助手訊息。
- 命令 payload 用正規表達式抽取；heredoc、`--body-file`、base64 body 檢查不到。
- `run_code` 程式自己寫檔案的行為不算 write 面。

## License

MIT
