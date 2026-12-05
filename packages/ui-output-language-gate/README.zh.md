---
description: "Web GUI 的語言檢查介面：切換當前會話檢查語言的組合輸入區 chip，以及語言檢查設定頁的部署預設值、按模型的檢查範圍與工作目錄模式；供輸出語言策略的使用者與維護者閱讀。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-output-language-gate

[English](README.md) | 中文

## 概述

在當前的 Web 會話中切換輸出語言閘檢查的語言，或為繼承預設值的會話設定部署預設值。組合輸入區 chip 在其他組合控件旁顯示生效的語言與語體，並經由 Host 的 `langGate` Remote 寫入選擇。通用設定列出語言檢查頁，保存部署級開關與預設語言對、按模型收窄語言閘檢查範圍並列出各模型運行的回覆檢查，以及工作目錄模式。組合中沒有該閘時，兩個介面都不出現。

## 目录

- [使用此包](#use-this-package)
- [了解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

---

<a id="use-this-package"></a>

## 使用此包

在 Host 組合了輸出語言閘的 Web profile 中掛載此外掛。組合輸入區會得到一個 `conversation.input.left` chip，通用設定會得到語言檢查頁。當前會話與設定介面都需要 Host 的目錄 Remote 與會話的 `langGate` 投影；沒有該閘的組合不暴露任何介面。

### 组合输入区 chip

chip 读取会话的持久选择，并列出 `跟随部署默认`、`关闭`，然后是 Host 公布的每个语言与语体组合。`跟随部署默认` 在保持闸开启的同时继承部署的语言与语体；`关闭` 暂停该会话的所有检查。选择会写入 `langGate.set`，并在写入落定前显示所选组合；被拒绝的写入会回滚标签并在触发器旁报告失败。没有任何公布组合能匹配的选择会原样显示其语言与语体，而不是显示过期的选项。

### 設置頁

設置頁的「預設」區域顯示部署級開關與預設語言對，兩者都來自語言閘的設定命名空間。二者都寫入一條攜帶描述符修訂號的設定變更：開關寫入 `enabled`，語言對同時寫入 `defaultLanguage` 與 `defaultRegister`。該值對繼承預設值的會話生效；修改它永遠不會改寫會話自身的選擇。

### 檢查範圍

「檢查範圍」區域按提供商分組列出在線模型；勾選模型會把它加入範圍條目，已勾選的模型會展開為語言對（繼承部署預設或任一公布組合）與該模型運行的回覆檢查，空列表繼承部署的啟用列表。「工作目錄」區域保存以逗號或空格分隔的工作目錄模式，在按下 Enter 或失焦時提交。與預設區域一樣，每次編輯都寫入一條攜帶描述符修訂號的設定變更，失敗的寫入會在頁面上報告；當舊版提供商或模型模式仍與範圍條目並存時，頁面會注明這些模式在條目存在時不生效。當範圍條目為空而舊模式仍然存在時，頁面會說明目前範圍由這些模式決定，勾選模型就會改用逐模型條目。

---

<a id="understand-the-implementation"></a>

## 了解实现

<details>
<summary>实现内部——点击展开</summary>

插件依赖 `remote.langGate`、设置、locale、连接与槽位服务，因此没有该闸的 Host 会让插件保持挂起，而不是渲染无效控件。一个进程级目录在首次 Remote 读取前订阅连接代次变化，并只为当前代次发布最新的完整成功结果；胜出的失败或代次重置会清空快照，從而隱藏 chip 並禁用該頁，直到稍後的讀取成功。已释放与过期代次的落定结果会被丢弃。

组合输入区 chip（`conversation.input.left`，list 类型，session 作用域）通过标准的 `useProjection` 座位读取会话投影，因此推送的投影帧就是选择的确认。設置頁經由共享的設定 describe 鏡像讀取語言閘的設定命名空間，並把每次編輯寫入一條攜帶描述符修訂號的設定變更。每个界面都经由 `ctx.slots.inject` 注册并随插件 fiber 一起离开；字典注册与共享控制器挂在 `ctx.effect` 上。

</details>

---

<a id="further-exploration"></a>

## 进一步探索

当这些界面不够用时，请阅读以下页面。它们从浏览器座位延伸到 Host 闸及其读取的投影。

- [ui-permission-presets](../ui-permission-presets/README.zh.md)——本包所鏡像的組合座位與通用設置頁模式。
- [ui-conversation](../ui-conversation/README.zh.md)——承载该 chip 的组合输入行。
- [ui-settings](../ui-settings/README.zh.md)——通用设置区域及其共享配置镜像。
- [客户端包一览](../README.zh.md)——相邻的浏览器 UI 包。

---

<a id="model-experience"></a>

## 模型体验

间接经由组合输入区 chip 写入的持久 `lang-gate/selection` 事件：Host 闸在下一次检查时读取该选择，而被检查的输出语言正是以纠正反馈或工具拒绝的形式到达模型的内容。

#### KV Cache effect

没有直接影响：事件本身只写入日志，任何请求前缀变化都属于 Host 闸的纠正消息。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

这些限制界定了当前的语言检查界面。它们是当前的包约束，不是任务清单。

- **界面仅限 Web**——非 Web 客户端仍可通过 Host 的 `/lang` 命令切换会话，但不会获得这些浏览器贡献。
- **chip 需要已公布的目录**——若 Host 挂载了闸服务却未启用任何回复检查，就不会有语言对，chip 會隱藏、設置頁會禁用。
- **语体措辞由此包拥有**——语言对标签来自 Host，而 `跟随部署默认`、`关闭` 与语体回退文案在此本地化。
- **尚无录制的 snapshot 场景或交互 GIF**——浏览器 smoke 对与 GIF 录制 deferred 到组合 Host gate 的整合阶段。

<a id="dev-note"></a>

### 开发备注

<details>
<summary>维护者的工作上下文——点击展开</summary>

无。

</details>
