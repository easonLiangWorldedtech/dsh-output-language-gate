---
description: "Language-check surfaces for the Web GUI: the composer chip that switches the current session's checked output language and register, and the General-settings rows for deployment defaults and the check scope; for users and maintainers of output language policy."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-output-language-gate

English | [中文](README.zh.md)

## Summary

Switch the language the output-language gate checks in the current Web session, or set the deployment defaults for sessions that inherit them. The composer chip shows the effective language and register beside the other composer controls and writes the selection through the Host `langGate` Remote. General settings holds the deployment-wide switch and the default language pair, plus a check-scope row that narrows which Sessions the gate checks and lists the reply checks the deployment enables. A composition without the gate shows neither surface.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Mount this plugin in a Web profile whose Host composes the output-language gate. The composer receives a `conversation.input.left` chip; General settings receives the defaults row and the check-scope row. Both current-session and settings surfaces require the Host catalog Remote plus the Session `langGate` projection; a gate-less composition exposes neither.

### The composer chip

The chip reads the Session's durable selection and lists `Deployment default`, `Off`, then every language-and-register pair the Host advertises. `Deployment default` keeps the gate on while inheriting the deployment language and register; `Off` suspends every check for the Session. A pick writes `langGate.set` and shows the chosen pair while the write settles; a rejected write reverts the label and reports the failure beside the trigger. A selection no advertised pair matches displays its language and register verbatim instead of a stale option.

### The settings row

The row shows the deployment-wide switch and the default language pair from the gate's Settings namespace. Both write one Settings mutation carrying the descriptor revision; the switch writes `enabled`, and a pair writes `defaultLanguage` and `defaultRegister` together. The value applies to Sessions that inherit defaults; changing it never rewrites a Session's own selection.

### The check-scope row

The check-scope row narrows which Sessions the gate checks. Its three pattern fields hold comma- or space-separated provider, model, and workspace lists, committing the parsed patterns on Enter or blur; an empty list narrows nothing. The check list below toggles the reply checks the deployment enables, writing the full enabled list. Like the defaults row, every edit writes one Settings mutation carrying the descriptor revision, and a failed write reports beside the row.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The plugin requires the `remote.langGate`, settings, locale, connection, and slot services, so a Host without the gate leaves it parked rather than rendering dead controls. One process-scoped catalog directory subscribes to connection-generation changes before its first Remote read and publishes only the latest complete success for the active generation; a winning failure or a generation reset clears the snapshot, which hides the chip and disables the rows until a later read succeeds. Disposed and stale-generation settlements are dropped.

The composer chip (`conversation.input.left`, list kind, session scope) reads the Session projection through the standard `useProjection` seat, so a pushed frame is the confirmation of a pick. The General rows follow the shared `configForms` mirror and fold accepted Settings writes back into it through `acceptView`. Every surface registers through `ctx.slots.inject` and leaves with the plugin fiber; dictionary registrations and the shared controller ride `ctx.effect`.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

Read these pages when the surfaces are not enough. They move from the browser seats to the Host gate and the projection they read.

- [ui-permission-presets](../ui-permission-presets/README.md) — the composer-seat and General-row pattern this package mirrors.
- [ui-conversation](../ui-conversation/README.md) — the composer row that hosts the chip.
- [ui-settings](../ui-settings/README.md) — the General settings area and its shared config mirror.
- [Client package map](../README.md) — adjacent browser UI packages.

-----

<a id="model-experience"></a>
## Model Experience

Indirectly, through the durable `lang-gate/selection` event the composer chip writes: the Host gate reads that selection on its next check, and the checked output language is what reaches the model as corrective feedback or a tool denial.

#### KV Cache effect

No direct invalidation: the event itself is log-only, and any request-prefix change belongs to the Host gate's corrective messages.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>


These limits define the current language-check surfaces. They are current package constraints, not a task backlog.

- **The surfaces are Web-only** — non-Web clients may still switch a Session through the Host `/lang` command, but do not receive these browser contributions.
- **The chip needs an advertised catalog** — a Host that mounts the gate service without enabling any reply check provides no pairs, which leaves the chip hidden and the row disabled.
- **Register wording is owned by this package** — the pair labels come from the Host, while `Deployment default`, `Off`, and the register fallbacks are localized here.
- **No recorded snapshot scenes or interaction GIF yet** — the browser smoke pair and the GIF recording are deferred to the integration phase that wires the Host gate.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
