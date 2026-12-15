# dsh-output-language-gate

A runtime output-language gate for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness). It checks the text an agent produces — assistant replies, written files, and command payloads — against a configured language and register, corrects a drifting reply inside the same turn, refuses a write or command before it takes effect, and gives the user a switch in the composer.

It exists because a capable local model can silently answer in the wrong language even when the persona says zh-HK, and a prompt alone cannot enforce the way a runtime check can.

Built and verified against DeepSeek Harness `0.3.0-rc.2` (Cordis `4.2.0`, Schemastery `3.20.0`); the peer dependencies in each package manifest name the matching published versions.

## What it does

| Surface   | Behaviour                                                                                                                                                        |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `reply`   | A violating assistant reply is corrected in the same turn: the gate prepends a corrective user message and steers the turn, capped by `replyCorrectionsPerTurn`. |
| `write`   | A `write`/`edit`/`apply_patch` call whose text breaks the check is refused before the effect, with a reason the model reads.                                     |
| `command` | A `bash`/`pwsh` call whose payload (for example a `gh pr create --body`) breaks the check is refused before execution.                                           |

Three surfaces share one classifier: script shares, Traditional-only characters, and register markers. A configured judge model can arbitrate borderline verdicts, failing open or closed per `judge.onError`.

Two Settings rows compose the deployment defaults without editing the profile document by hand: **Language check** (the switch and the default reply language pair) and **Scope** (provider, model, and workspace patterns plus the enabled checks). Both write to the Settings layer of the profile, and the gate re-reads them live.

Per Session, `/lang` (or the composer chip) shows the effective selection and switches it:

```text
/lang                     show the effective selection
/lang off                 suspend the gate for this Session
/lang inherit             back to the deployment defaults
/lang zh-hk formal        pin the language and register
```

## Packages

- `packages/output-language-gate` — the Host plugin: classifier, checks, the `langGate` Remote, the `langGate` Session projection, and the `/lang` command.
- `packages/ui-output-language-gate` — the Web client plugin: the composer chip (`conversation.input.left`) and the two General-settings rows (`settings.general.item`).

## Install into a DeepSeek Harness checkout

Copy the two package directories into `packages/guard/output-language-gate` and `packages/client/ui-output-language-gate` of a harness checkout, then wire four touchpoints:

1. **Host row** — the base bundle already ships a disabled row; enable it in your profile patch (`examples/profile-patch.yml`):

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

2. **Client row** — in `packages/bundle/web-app/cordis.patch.yml`, plus the package in `packages/bundle/web-app/package.json`:

```yaml
- id: ui-output-language-gate
  name: "@deepseek-ai/dsh-client-ui-output-language-gate"
```

3. **Remote mount** — `packages/api/remotes/src/client/index.ts` must mount the generated Remote namespace, otherwise the client fiber waits forever and neither surface renders:

```ts
import langGateRemote from '@deepseek-ai/dsh-output-language-gate/remote'
// ...inside apply()'s contribution list:
webRemote, langGateRemote,
```

4. **Build wiring** — add the packages to `tsconfig.host.json` / `tsconfig.client.json`, and follow the harness package conventions (`pnpm install`, `pnpm run build:artifacts`).

## Configuration

| Field                                | Meaning                                                                                                             |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| `enabled`                            | Volatile deployment switch; a Session selection overrides it.                                                       |
| `defaultLanguage`, `defaultRegister` | Volatile defaults for Sessions that inherit.                                                                        |
| `replyCorrectionsPerTurn`            | In-turn correction budget (default 1).                                                                              |
| `enable`                             | Built-in or configured check ids to run, in order: `chat`, `docs-en`, `docs-zh`, `gh-issue-pr`. Volatile.           |
| `checks`                             | Inline check definitions: `surface`, `language`, `register`, `action`, `tools`, `paths`, `commandPattern`, `judge`. |
| `languages`                          | Extra language profiles, merged over the built-ins `zh-hk`, `zh-hk+en`, `en`, `ja-en`.                              |
| `classifier`                         | Share and marker thresholds for the heuristic classifier.                                                           |
| `scope`                              | Provider, model, and workspace patterns that narrow where the gate applies. Volatile.                               |
| `judge`                              | Optional arbitrating model route and its `onError` policy.                                                          |

Every advertised language × register pair appears in the chip and the settings row; the classifier honours a Session register override and falls back to the check's own register.

## Model experience

A corrected reply costs one extra model request per correction (capped), and the correction text is a normal user message, so it is logged and replayable. A refusal arrives as a tool error with `info: { name: 'LANG_GATE', code: 'LANG_GATE_REJECTED' }`, so the model reads why its call was stopped instead of seeing a silent skip.

## Known limitations

- The classifier is heuristic: script shares and marker counts, not a language model. A borderline verdict can go through the optional judge.
- Only the last assistant message of a turn is checked for the reply surface.
- Command payloads are extracted by regular expression; a heredoc, `--body-file`, or base64-encoded body is not inspected.
- A `run_code` program that writes files itself is not checked as a write surface.

## License

MIT
