---
description: "执行期语言门：让模型自撰的回复、文件写入与命令 payload 保持在该 Session 配置的语言和语域，供选择或调试此 guard 的用户与维护者阅读。"
kind: "package-reference"
---

# @deepseek-ai/dsh-output-language-gate

[English](README.md) | 中文

## 概述

用这个包让模型自撰的一切——chat 回复、`write`/`edit`/`apply_patch` payload、以及匹配到的 shell 命令——保持在该 Session 选择的语言和语域。Session 可以经 `/lang` 或 Remote `setSelection` 覆盖部署默认；门在同一回合内更正失败的回覆，并在效果执行之前拒绝失败的 write 或命令调用。分类是启发式的（script 占比、简体-only 字符、语域标记），可选 LLM judge 仲裁灰区裁决。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

---

<a id="use-this-package"></a>

## 使用本包

### 何时选择

当部署运行会漂移到其他语言的本地或小型模型，而你想要按 Session 在 reply、write、command 三个面执法、并有有限的更正预算时，选择它。当所有输出都必须机器检查而非更正（用 deny-only tool wrapper），或语言取决于纯语义判断——启发式 classifier 测量的是 script、字符和标记，不是语义——就避开它。

### 设置

在组合中 mount 插件并给 config block：

```yaml
- name: "@deepseek-ai/dsh-output-language-gate"
  config:
    enabled: true
    defaultLanguage: zh-hk
    defaultRegister: colloquial
    replyCorrectionsPerTurn: 2
    enable: [chat]
    checks:
      docs: { surface: write, language: zh-hk, paths: ["docs/**/*.md"] }
    scope:
      providers: []
      models: []
      workspaces: []
      entries:
        [
          {
            provider: deepseek,
            model: deepseek-chat,
            language: en,
            register: formal,
            enable: [docs-en],
          },
        ]
    judge: { provider: mock, model: mock, onError: allow }
```

check 定義嘅 `paths` glob 揀邊啲寫入檔案會畀佢檢查：正向 glob 決定候選，以 `!` 開頭嘅 glob 就將佢哋排除。內建 `docs-en` check 帶咗 `!*.zh.md`，所以中文 README 檔唔入英文規則。

`scope.entries` 按 provider 同 model 精確匹配准入，並帶住該路由自己的細節：`language`、`register`、`enable` 會取代部署默認值，只作用於該路由嘅 Session。同三份 pattern 清單一樣係 volatile，Settings 頁面可以直接增刪而唔需要重載。條目存在期間 `scope.providers` 同 `scope.models` 失效（只警告一次），`scope.workspaces` 仍然過濾每條路由。 Session 若記錄了自己的選擇（`/lang`、composer chip、或 `langGate.setSelection`），任何 route 都會受檢查 —— 明確選擇優先於 scope，因為 scope 只決定哪些 Session 繼承部署默認。

生成的 [configuration catalog](../../../docs/config-catalog.zh.md#deepseek-aidsh-output-language-gate) 列出所有接受的字段。`enable` 与四个 `scope` 清单（`providers`、`models`、`workspaces`、`entries`）和 `enabled`、`defaultLanguage`、`defaultRegister` 一样是 volatile：在 Settings 页即时编辑，下一次决策读取已提交的值。live 修改 `enable` 会宽松重编译 check 清单——未知或重复的 id 记一条 warning 并跳过，不会让加载失败；`catalog` Remote 的 `checks` 列出所有可启用的 check id。按 Session，`/lang` 选择或清除要求：`/lang` 显示有效选择，`/lang off` 对该 Session 关门，`/lang inherit` 回到部署默认，`/lang zh-hk formal` 钉住语言和语域。Remote `setSelection` 写同一个 projection 给 client UI。

### 你会得到什么

失败的 reply check 在同一回合前置一条更正 UserMessage（每回合最多一条），上限 `replyCorrectionsPerTurn`。失败的 write 或 command check 在效果执行前拒绝调用，refusal reason 见[模型体验](#model-experience)。`/lang` 回答有效选择和可用语言 id。Judge 裁决和选择写入记为 `lang-gate/judge` 与 `lang-gate/selection` session events。

---

<a id="understand-the-implementation"></a>

## 理解实现

<details>
<summary>实现内部——点击展开</summary>

Service（[src/index.ts](src/index.ts)）经文件化扩展点 watch 三个面：`agent/pre-step` 在下一次模型调用之前前置每 Session 的语言 directive（只在需求变更时重发；需求记录是持久的 session projection（`langGateDirective`），host 重启或跨 turn 重建嘅 Session 物件都保留记录）和任何更正，`agent/turn-stopping` 在回合结束而没有更正时 steer（per-turn 标记让每回合最多一条更正），`tools/pre-execute` 拒绝调用。优先次序是 Session 选择（projection `langGate`，state version 1）> 匹配的路由条目 > 已启用 check 的语言和语域 > volatile 部署默认（`defaultLanguage`、`defaultRegister`）；明确的 Session 选择也绕过 scope。Check 在 load 时编译：未知 id、孤儿配置、重复 pattern、未定义 surface 全部大声失败。live 修改 `enable` 后清单宽松重编译——未知与重复 id 记 warning 跳过——`scope` 每次决策时读取，所以两者跟随 Settings 写入而无需 remount。分类（[src/classify.ts](src/classify.ts)）测量 script 占比、简体-only 字符、语域标记，对照可配置边界（`classifier`）；可选 judge（[src/judge.ts](src/judge.ts)）仲裁 `gray` borderline 裁决或每次 `always` 违反，并按 `onError` 政策 fail-open 或 fail-closed。Scope（`providers`、`models`、`workspaces`、`entries`）让门避开不该管的路由；配置的条目准入其精确路由并带该路由的 reply 细节。并经 `ctx.inject(['systemPrompt'])` 登记一个 system-prompt section（`output-language-gate`），固定推理语言并跟随生效的回复语言；Session 不受监管或没有 reply check 时以空文字撤回。所有贡献经 `ctx.effect`/`ctx.on` 登记，HMR dispose 移除全部 listener。

</details>

---

<a id="further-exploration"></a>

## 进一步探索

- [guard family map](../README.zh.md) — 兄弟 loop/tool guards 与家族如何组合。
- [生成的 configuration catalog](../../../docs/config-catalog.zh.md#deepseek-aidsh-output-language-gate) — 插件 config 的所有接受字段。

---

<a id="model-experience"></a>

## 模型体验

### 请求上下文与条件

#### 模型看到什么

Gate 同时登记一个 system-prompt section（`output-language-gate`），位置在 deployment persona prefix 正后方：以 system 口吻说明推理保持英文、面向用户的答案跟随要求语言；Session 不受监管或没有 reply check 时以空文字撤回。每个 Session 以一条简短 directive UserMessage 开始，说明要求的语言、语域同 Arabic 数字规则；语言需求变更（chip、`/lang`、entry 语言、admission 变化）时会再发一次，更正唔会触发重发；记录是持久的 session projection，host 重启或跨 turn 重建嘅 Session 物件（rehydration）都会保留，重启后唔会重发。回复合规就停。每 Session 加每次变更只花一条短消息，不是每 turn 一条，也不食更正预算。reply check 失败而每回合更正预算未用完时，门在下一次请求前置一条更正 UserMessage；write 或 command check 失败时，denial reason 取代调用的 result。配置了 judge 时，judge 收到一次单回合分类请求，带下面固定的 system instruction。Code、identifiers、file paths、commands、quoted output 永远不算 prose。

##### 系統 section 模板

```markdown
Think and reason in English; only the answer to the user follows the required language. Write every user-facing answer in <label>. Code, identifiers, file paths, commands, and quoted output stay as-is. Keep numbers, units, sizes, versions, and measurements in Arabic numerals (for example 4096, 39.2 s, 512000).
```

##### Directive 模板

```markdown
Reply in <label>. Code, identifiers, paths, commands, and quoted output stay as-is. Keep numbers, units, sizes, versions, and measurements in Arabic numerals (for example 4096, 39.2 s, 512000). Think and reason in English; only the answer to the user follows the required language.
```

##### 更正模板

```markdown
Your previous message to the user was not written in the required language: <label> (measured: <detail>). Rewrite the complete answer in <label>. Keep code, identifiers, file paths, commands, and quoted output exactly as they are. Think and reason in English; only the answer to the user follows the required language. Do not mention this correction.
```

##### 拒绝理由模板

```markdown
language gate rejected this call for check "<id>": the text is <detail>; it must be written in <label>. Rewrite the text in <label>. Code, identifiers, paths, commands, and quoted output stay as-is.
```

##### 主语言变体模板

```markdown
Reply mainly in <primary label>; English words and technical terms are welcome. Code, identifiers, paths, commands, and quoted output stay as-is. Keep numbers, units, sizes, versions, and measurements in Arabic numerals (for example 4096, 39.2 s, 512000). Think and reason in English; only the answer to the user follows the required language.
```

设有 `primaryLabel` 的 profile 指明一种主导语言；内置的 `zh-hk+en` 就是这样定义的：`zh-hk+en` 的回答要保持繁体中文汉字至少占计数散文的一半，中文为主、夹用 English 术语的回答放行，全英文回答则违反 script 规则并被更正。各文案同时替换其请求句：system section 写 `Write every user-facing answer mainly in <primary label>; English words and technical terms are welcome.`，更正写 `Rewrite the complete answer mainly in <primary label>; English words and technical terms are welcome.`，拒绝理由写 `Rewrite the text mainly in <primary label>; English words and technical terms are welcome.` 自定义 profile 可以自行设定 `primaryLabel` 与份额下限。

##### Judge system instruction

```markdown
You check whether a piece of text is written in one required language and register. Answer with exactly one word: yes when the text satisfies the requirement, no when it does not. Code, identifiers, file paths, commands, and quoted output do not count as prose.
```

#### Token 影响

Conditional。directive 每个 Session 进入一次，语言需求变更再加一次；更正只在 reply check 失败而预算仍在时进入下一次请求；配置了 judge route 时，每次 `gray` borderline 或 `always` 违反加一次独立单回合请求。门对路由 inactive、回复通过、或预算用尽时 zero-direct effect。 受监管期间，system section 在 system prompt 持有固定文字，撤回时消失。

#### KV Cache 影响

仅追加；更正 append 到请求 message list，history prefix 保持稳定，reuse 只在 append 点之后断。System prompt 只在语言需求变更时改变，因为 gate 的 section 文字跟随生效语言。Judge 请求独立于回合 cache，永远不碰它。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- **启发式分类**——script 占比和标记边界可能误判 code-heavy 或混合 script 的 prose；可选 judge 收窄但不消除误判。所有边界都是 `classifier` Config 字段。量度前会剥走 code、URL、front matter、表格、版本字串、路径、斜杠相连 token、含数字的 identifier 和句中全大写缩写，所以技术档案名和模型 id 不会拖低汉字比例。
- **reply 面只更正、不 block**——用尽每回合预算的最终答案会保持离语言；只有 write 与 command 面拒绝。
- **Judge 延迟**——`always` 每次违反多一次模型调用；在意延迟就选 `gray` 或快的 judge route。
- **Command check 只检查声明的 capture**——command check 读 `commandPattern` capture；pattern 外的命令不检查。
- **短回复通过**——prose 少于 `classifier.minProseChars` 太短无法判断，fail-open。
- **Directive 同 system section 係提示，唔係強制**——模型就算有 Arabic-numeral 嗰句，都仍然可能用中文數字寫法；classifier 量度嘅係 script 占比同語域標記，唔量度數字寫法。

<a id="dev-note"></a>

### 开发备注

<details>
<summary>维护者的工作上下文——点击展开</summary>

本开发备注是维护者的工作上下文：开放问题与尚未决定的探索方向。它明确不具权威性——已交付的行为、限制与既定理由以上文、包代码和相关 Agent Note 为准。

per-file 覆盖门仍把防御分支（projection fallback、judge adapter 不匹配）记为 residual；集成决定加测试还是 allowlist 条目。client picker 消费 `catalog` Remote 与 `langGate` projection；其 locale copy 归 client 包所有。
</details>
