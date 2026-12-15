---
description: "Runtime language gate that keeps model-authored replies, file writes, and command payloads in the Session's configured language and register, for users and maintainers choosing or debugging the guard."
kind: "package-reference"
---

# @deepseek-ai/dsh-output-language-gate

English | [中文](README.zh.md)

## Summary

Use this package to keep everything the model authors — chat replies, `write`/`edit`/`apply_patch` payloads, and matched shell commands — in the language and register the Session selects. A Session overrides the deployment defaults through `/lang` or the Remote `setSelection`; the gate corrects a failing reply inside the same turn and denies a failing write or command call before its effect runs. Classification is heuristic (script shares, Simplified-only characters, register markers), with an optional LLM judge for gray-zone verdicts.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

---

<a id="use-this-package"></a>

## Use this package

### When to choose it

Choose it when the deployment runs a local or small model that drifts to another language and you want per-Session enforcement across reply, write, and command surfaces with a bounded correction budget. Avoid it when every output must be machine-checked rather than corrected (use a deny-only tool wrapper), or when the language depends on prose meaning alone — the heuristic classifier measures scripts, characters, and markers, not semantics.

### Setting it up

Mount the plugin with a config block in the composition:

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

A check's `paths` globs select the written files it inspects: positive globs decide the candidates, and a glob starting with `!` excludes them. The built-in `docs-en` check carries `!*.zh.md`, so Chinese README files stay outside the English rule.

A `scope.entries` list admits routes by exact provider and model and carries that route's own detail: `language`, `register`, and `enable` replace the deployment defaults for Sessions on that route. Entries are volatile like the pattern lists, so the Settings page can add or drop one without a reload. While entries exist, `scope.providers` and `scope.models` are inert (the gate warns once) and `scope.workspaces` still filters every route. A Session that recorded its own selection — `/lang`, the composer chip, or `langGate.setSelection` — is policed on any route: an explicit choice outranks the scope, because the scope only decides which Sessions inherit the deployment defaults.

The generated [configuration catalog](../../../docs/config-catalog.md#deepseek-aidsh-output-language-gate) lists every accepted field. `enable` and the `scope` lists (`providers`, `models`, `workspaces`, `entries`) are volatile like `enabled`, `defaultLanguage`, and `defaultRegister`: edit them live from Settings and the next decision reads the committed value. A live `enable` edit recompiles the check list leniently — an unknown or duplicated id is skipped with a warning — and the `catalog` Remote's `checks` field lists every check id the deployment can enable. Per Session, `/lang` selects or clears the requirement: `/lang` shows the effective selection, `/lang off` disables the gate for the Session, `/lang inherit` returns it to the deployment defaults, and `/lang zh-hk formal` pins a language and register. The Remote `setSelection` writes the same projection for client UIs.

### What you get

A reply check that fails prepends one correction UserMessage in the same turn (at most one per turn), capped at `replyCorrectionsPerTurn`. A write or command check that fails denies the call before its effect runs with the refusal reason quoted in [Model Experience](#model-experience). `/lang` answers with the effective selection and the available language ids. Judge verdicts and selection writes are recorded as `lang-gate/judge` and `lang-gate/selection` session events.

---

<a id="understand-the-implementation"></a>

## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The Service ([src/index.ts](src/index.ts)) watches three surfaces through documented extension points: `agent/pre-step` prepends the per-Session language directive (re-sent only when the need changes; the need record is a durable session projection (`langGateDirective`), so a host restart or a Session object rebuilt between turns keeps it) and any correction before the next model call, `agent/turn-stopping` steers a correction when the turn ends without one (a per-turn mark keeps each turn to one correction), and `tools/pre-execute` denies the call. Precedence is the Session selection (projection `langGate`, state version 1), then the matched route entry, then the enabled check's language and register, over the volatile deployment defaults (`defaultLanguage`, `defaultRegister`); an explicit Session selection also bypasses the scope. Checks compile at load: unknown ids, orphaned configuration, duplicate patterns, and undefined surfaces fail loud. After a live `enable` edit the list recompiles leniently — unknown and duplicated ids are skipped with a warning — and `scope` is read per decision, so both follow Settings writes without a remount. Classification ([src/classify.ts](src/classify.ts)) measures script shares, Simplified-only characters, and register markers against configurable bounds (`classifier`); the optional judge ([src/judge.ts](src/judge.ts)) arbitrates `gray` borderline verdicts or every `always` violation and fails open or closed through its `onError` policy. Scope (`providers`, `models`, `workspaces`, `entries`) keeps the gate off routes it should not police; configured entries admit their exact routes and carry per-route reply detail.Through `ctx.inject(['systemPrompt'])` it also registers a system-prompt section (`output-language-gate`) that pins the reasoning language and follows the effective reply language, withdrawn with empty text when the Session is unpoliced or has no reply check. Every contribution is registered through `ctx.effect`/`ctx.on`, so HMR disposal removes all listeners.

</details>

---

<a id="further-exploration"></a>

## Further Exploration

- [guard family map](../README.md) — the sibling loop/tool guards and how the family composes.
- [Generated configuration catalog](../../../docs/config-catalog.md#deepseek-aidsh-output-language-gate) — every accepted field of the plugin config.

---

<a id="model-experience"></a>

## Model Experience

### Request context and condition

#### What the model sees

The gate also registers one system-prompt section (`output-language-gate`) placed just after the deployment persona prefix: it states in system voice that reasoning stays in English while the user-facing answer follows the required language, and it is withdrawn (empty text) whenever the Session is unpoliced or has no reply check. Each Session begins with one short directive UserMessage stating the required language, register, and the Arabic-numeral rule; the gate re-sends it only when the language need changes (a chip, `/lang`, an entry language, or admission change) — a correction never re-sends it — and stops while replies comply. The record is a durable session projection, so a host restart or a Session object rebuilt between turns (rehydration) keeps it — a restarted host does not re-send it. It costs one short message per Session plus one per need change, not per turn, and does not consume the correction budget. When a reply check fails and the per-turn correction budget remains, the gate prepends a correction UserMessage to the next request; when a write or command check fails, the denial reason replaces the call's result. The judge, when configured, receives a single-turn classification request with the fixed system instruction below. Code, identifiers, file paths, commands, and quoted output never count as prose.

##### System section template

```markdown
Think and reason in English; only the answer to the user follows the required language. Write every user-facing answer in <label>. Code, identifiers, file paths, commands, and quoted output stay as-is. Keep numbers, units, sizes, versions, and measurements in Arabic numerals (for example 4096, 39.2 s, 512000).
```

##### Directive template

```markdown
Reply in <label>. Code, identifiers, paths, commands, and quoted output stay as-is. Keep numbers, units, sizes, versions, and measurements in Arabic numerals (for example 4096, 39.2 s, 512000). Think and reason in English; only the answer to the user follows the required language.
```

##### Correction template

```markdown
Your previous message to the user was not written in the required language: <label> (measured: <detail>). Rewrite the complete answer in <label>. Keep code, identifiers, file paths, commands, and quoted output exactly as they are. Think and reason in English; only the answer to the user follows the required language. Do not mention this correction.
```

##### Denial reason template

```markdown
language gate rejected this call for check "<id>": the text is <detail>; it must be written in <label>. Rewrite the text in <label>. Code, identifiers, paths, commands, and quoted output stay as-is.
```

##### Primary-language variant template

```markdown
Reply mainly in <primary label>; English words and technical terms are welcome. Code, identifiers, paths, commands, and quoted output stay as-is. Keep numbers, units, sizes, versions, and measurements in Arabic numerals (for example 4096, 39.2 s, 512000). Think and reason in English; only the answer to the user follows the required language.
```

A profile with `primaryLabel` names one dominant language; the built-in `zh-hk+en` profile is defined that way, so a `zh-hk+en` reply keeps Traditional Chinese characters at least half of the counted prose: Chinese-led prose that mixes in English terms passes and an all-English answer fails the script rule and is corrected. The texts then replace their request sentence: the system section states `Write every user-facing answer mainly in <primary label>; English words and technical terms are welcome.`, the correction `Rewrite the complete answer mainly in <primary label>; English words and technical terms are welcome.`, and the denial `Rewrite the text mainly in <primary label>; English words and technical terms are welcome.` Custom profiles may set `primaryLabel` with any share bounds.

##### Judge system instruction

```markdown
You check whether a piece of text is written in one required language and register. Answer with exactly one word: yes when the text satisfies the requirement, no when it does not. Code, identifiers, file paths, commands, and quoted output do not count as prose.
```

#### Token effect

Conditional. The directive enters each Session once, plus once per language-need change; the correction enters the next request only when a reply check fails and the budget remains; the judge adds one independent single-turn request per `gray` borderline or `always` violation when a judge route is configured. Zero-direct effect when the gate is inactive for the route, the reply passes, or the budget is spent. The system section holds fixed text in the system prompt while the gate polices the Session, and it leaves when withdrawn.

#### KV Cache effect

Append-only. The correction appends to the request message list; the history prefix stays stable, so reuse breaks only after the append point. The system prompt itself changes only when the language need changes, because the gate's section text follows the effective language. The judge request is independent of the turn's cache and never touches it.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **Heuristic classification** — script-share and marker thresholds can misjudge code-heavy or mixed-script prose; the optional judge narrows but does not eliminate misjudgments. Every bound is a `classifier` Config field. Stripping removes code, URLs, front matter, tables, version strings, paths, slash-joined tokens, digit-bearing identifiers, and mid-sentence all-caps abbreviations before measuring, so technical file names and model ids do not drag the Han share down.
- **The reply surface corrects, never blocks** — a final answer that exhausts the per-turn budget stays off-language; only write and command surfaces deny.
- **Judge latency** — `always` judges every violation with one extra model call; choose `gray` or a fast judge route when latency matters.
- **Command checks inspect declared captures only** — a command check reads the `commandPattern` capture; commands outside the pattern are unchecked.
- **Short replies pass** — prose under `classifier.minProseChars` is too short to judge and fails open.
- **The directive and the system section are hints, not enforcement** — the model may still write numerals in words despite the Arabic-numeral sentence; the classifier measures script shares and register markers, not numeral notation.

<a id="dev-note"></a>

### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

This Dev Note is working context for maintainers: open questions and directions that are not decided. It is explicitly non-authoritative — shipped behavior, limits, and accepted rationale live in the sections above, the package code, and the linked Agent Notes.

The per-file coverage gate still records defensive branches (projection fallbacks, judge adapter mismatches) as residuals; the integration decides whether to add tests or an allowlist entry. The client picker consumes the `catalog` Remote and the `langGate` projection; its locale copy stays owned by the client package.
</details>
