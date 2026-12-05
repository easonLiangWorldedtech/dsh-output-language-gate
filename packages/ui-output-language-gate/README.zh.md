---
description: "Web GUI 的语言检查界面：切换当前会话检查语言的组合输入区 chip，以及设置部署默认值与检查范围的通用设置行；供输出语言策略的使用者与维护者阅读。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-output-language-gate

[English](README.md) | 中文

## 概述

在当前的 Web 会话中切换输出语言闸检查的语言，或为继承默认值的会话设置部署默认值。组合输入区 chip 在其他组合控件旁显示生效的语言与语体，并经由 Host 的 `langGate` Remote 写入选择。通用设置保存部署级开关与默认语言对，另有一行检查范围用于收窄语言闸检查的会话并列出部署启用的回复检查。组合中没有该闸时，两个界面都不出现。

## 目录

- [使用此包](#use-this-package)
- [了解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用此包

在 Host 组合了输出语言闸的 Web profile 中挂载此插件。组合输入区会得到一个 `conversation.input.left` chip，通用设置会得到默认值行与检查范围行。当前会话与设置界面都需要 Host 的目录 Remote 与会话的 `langGate` 投影；没有该闸的组合不暴露任何界面。

### 组合输入区 chip

chip 读取会话的持久选择，并列出 `跟随部署默认`、`关闭`，然后是 Host 公布的每个语言与语体组合。`跟随部署默认` 在保持闸开启的同时继承部署的语言与语体；`关闭` 暂停该会话的所有检查。选择会写入 `langGate.set`，并在写入落定前显示所选组合；被拒绝的写入会回滚标签并在触发器旁报告失败。没有任何公布组合能匹配的选择会原样显示其语言与语体，而不是显示过期的选项。

### 设置行

该行显示部署级开关与默认语言对，两者都来自语言闸的设置命名空间。二者都写入一条携带描述符修订号的设置变更：开关写入 `enabled`，语言对同时写入 `defaultLanguage` 与 `defaultRegister`。该值对继承默认值的会话生效；修改它永远不会改写会话自身的选择。

### 检查范围行

检查范围行收窄语言闸检查的会话。它的三个模式字段保存以逗号或空格分隔的提供商、模型与工作目录列表，在按下 Enter 或失焦时提交解析后的模式；空列表不收窄任何会话。下方的检查列表切换部署启用的回复检查，写入完整的启用列表。与默认值行一样，每次编辑都写入一条携带描述符修订号的设置变更，失败的写入会在该行旁报告。

-----

<a id="understand-the-implementation"></a>
## 了解实现

<details>
<summary>实现内部——点击展开</summary>

插件依赖 `remote.langGate`、设置、locale、连接与槽位服务，因此没有该闸的 Host 会让插件保持挂起，而不是渲染无效控件。一个进程级目录在首次 Remote 读取前订阅连接代次变化，并只为当前代次发布最新的完整成功结果；胜出的失败或代次重置会清空快照，从而隐藏 chip 并禁用各行，直到稍后的读取成功。已释放与过期代次的落定结果会被丢弃。

组合输入区 chip（`conversation.input.left`，list 类型，session 作用域）通过标准的 `useProjection` 座位读取会话投影，因此推送的投影帧就是选择的确认。设置行跟随共享的 `configForms` 镜像，并通过 `acceptView` 把已接受的设置写入折回镜像。每个界面都经由 `ctx.slots.inject` 注册并随插件 fiber 一起离开；字典注册与共享控制器挂在 `ctx.effect` 上。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

当这些界面不够用时，请阅读以下页面。它们从浏览器座位延伸到 Host 闸及其读取的投影。

- [ui-permission-presets](../ui-permission-presets/README.zh.md)——本包所镜像的组合座位与通用设置行模式。
- [ui-conversation](../ui-conversation/README.zh.md)——承载该 chip 的组合输入行。
- [ui-settings](../ui-settings/README.zh.md)——通用设置区域及其共享配置镜像。
- [客户端包一览](../README.zh.md)——相邻的浏览器 UI 包。

-----

<a id="model-experience"></a>
## 模型体验

间接经由组合输入区 chip 写入的持久 `lang-gate/selection` 事件：Host 闸在下一次检查时读取该选择，而被检查的输出语言正是以纠正反馈或工具拒绝的形式到达模型的内容。

#### KV Cache effect

没有直接影响：事件本身只写入日志，任何请求前缀变化都属于 Host 闸的纠正消息。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>


这些限制界定了当前的语言检查界面。它们是当前的包约束，不是任务清单。

- **界面仅限 Web**——非 Web 客户端仍可通过 Host 的 `/lang` 命令切换会话，但不会获得这些浏览器贡献。
- **chip 需要已公布的目录**——若 Host 挂载了闸服务却未启用任何回复检查，就不会有语言对，chip 会隐藏、设置行会禁用。
- **语体措辞由此包拥有**——语言对标签来自 Host，而 `跟随部署默认`、`关闭` 与语体回退文案在此本地化。
- **尚无录制的 snapshot 场景或交互 GIF**——浏览器 smoke 对与 GIF 录制 deferred 到组合 Host gate 的整合阶段。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者的工作上下文——点击展开</summary>

无。

</details>
