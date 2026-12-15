/**
 * Pure public types of the output-language gate: the check vocabulary, the
 * language profiles it classifies against, the Session selection payloads, and
 * the declaration merging that registers the gate's Session events, projection
 * key, message source, and auxiliary LLM purpose.
 *
 * @module @deepseek-ai/dsh-output-language-gate/types
 */

import type { ContextFormed } from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session/types'

declare module '@deepseek-ai/dsh-llm/types' {
  interface LlmRequestPurposeMap {
    'output-language-gate-judge': true
  }
}

declare module '@deepseek-ai/dsh-llm' {
  interface MessageSourceMap {
    /** One gate-authored notice: a reply-language correction or a refusal reason. */
    'output-language-gate': { kind: 'output-language-gate' } & ContextFormed
  }
}

declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    /**
     * One user-authored language selection for this Session. Log-only: it
     * changes what the gate accepts, never what the model reads. A null field
     * inherits the deployment default.
     */
    'lang-gate/selection': {
      enabled: boolean | null
      language: string | null
      register: SelectionRegister
    }
    /**
     * One auxiliary language-judge request and its verdict. Log-only: it
     * records a model request that is not part of the conversation, so the
     * judgement is reconstructable from the log.
     */
    'lang-gate/judge': {
      checkId: string
      provider: string
      model: string
      text: string
      verdict: 'pass' | 'fail'
      response: string
    }
    /**
     * One directive-need record for this Session: the effective language key
     * the gate last directed. Log-only: it makes the injection decision
     * reconstructable, so a Session already directed under one key is not
     * re-directed after a host restart or a rebuilt Session object. The
     * directive message itself is a user/message event.
     * @param data - the effective language key (`label|register`) the gate last directed.
     */
    'lang-gate/directive': {
      key: string
    }
  }
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionMap {
    /**
     * This Session's recorded language selection; null fields inherit the
     * deployment default. Key absence means no gate is composed, so clients
     * hide the control.
     */
    langGate: LangGateSelection
  }
}

/** Where a check reads its text from. */
export type SurfaceKind = 'reply' | 'write' | 'command'

/** Register a check's text must be written in. */
export type RegisterKind = 'colloquial' | 'formal' | 'any'

/** Recorded Session register override; null inherits the deployment default. */
export type SelectionRegister = 'colloquial' | 'formal' | 'any' | null

/** Letter-like scripts the classifier counts. */
export type ScriptName = 'han' | 'latin' | 'kana' | 'hangul' | 'cyrillic'

/** One allowed script and its permitted share of the text's letter-like characters. */
export interface LanguageComponent {
  /** Script this component admits. */
  script: ScriptName
  /** Lowest accepted share of letter-like characters, inclusive. */
  minShare?: number
  /** Highest accepted share of letter-like characters, inclusive. */
  maxShare?: number
}

/** One named register and the tokens that identify it. */
export interface RegisterProfile {
  /** Display label appended to the language label, e.g. 口語. */
  label: string
  /** Tokens counted in the text; the register is present when their count passes the threshold. */
  markers: readonly string[]
}

/** One named language: allowed scripts, optional Traditional-only rule, and registers. */
export interface LanguageProfile {
  /** Display label used in corrective text and refusal reasons. */
  label: string
  /**
   * Label of the primary language when a component share bound makes one script
   * dominant; directive, correction, refusal, and system-section texts then name
   * it so the tolerated scripts cannot be read as full alternatives.
   */
  primaryLabel?: string
  /** Allowed scripts with their share bounds. */
  components: readonly LanguageComponent[]
  /** Reject characters that exist only in the Simplified form. */
  traditionalOnly?: boolean
  /** Supported registers; a check naming an absent register fails at load. */
  registers?: Partial<Record<'colloquial' | 'formal', RegisterProfile>>
}

/** How a check uses the auxiliary language judge. */
export type CheckJudgeMode = 'off' | 'gray' | 'always'

/** What a check enforces. */
export interface CheckDefinition {
  /** Where the text comes from. */
  surface: SurfaceKind
  /** Language profile id the text must satisfy. */
  language: string
  /** Register the text must be written in; omitted means no register rule. */
  register?: RegisterKind
  /** What a violation does; defaults to `correct` for replies and `block` for writes and commands. */
  action?: 'correct' | 'block'
  /** Tool-name patterns this check covers; defaults depend on the surface. */
  tools?: readonly string[]
  /** Write-surface path globs; a written file outside them is not checked. A `!`-prefixed glob excludes the positive globs' matches. */
  paths?: readonly string[]
  /** Command-surface regex whose first non-empty capture group is the checked text. */
  commandPattern?: string
  /** Whether the auxiliary judge arbitrates this check. */
  judge?: CheckJudgeMode
}

/**
 * One per-model check-scope entry stored in `scope.entries`: an exact provider
 * and model route pair carrying the language, register, and check list that
 * route's replies use. Every omitted field inherits the Session selection or
 * the deployment default.
 */
export interface ScopeEntry {
  /** Provider route id; compared exactly against the recorded route. */
  readonly provider: string
  /** Model id within the provider; compared exactly against the recorded route. */
  readonly model: string
  /** Reply language profile id; omitted inherits the deployment default. */
  readonly language?: string
  /** Register the entry's replies use; omitted inherits the deployment default. */
  readonly register?: RegisterKind
  /** Enabled check ids for the entry's route; omitted or empty inherits the deployment `enable` list. */
  readonly enable?: readonly string[]
}

/** This Session's recorded selection: null fields inherit the deployment default. */
export interface LangGateSelection {
  /** Whether the gate polices this Session; null inherits the deployment default. */
  enabled: boolean | null
  /** Language profile id; null inherits the deployment default. */
  language: string | null
  /** Register; null inherits the deployment default. */
  register: SelectionRegister
}

/** This Session's recorded directive-need state. */
export interface LangGateDirectiveState {
  /** The effective language key (`label|register`) the gate last directed; null means no record yet. */
  key: string | null
}

/** One selectable option the client renders. */
export interface LangGateOption {
  /** Stable option id: the language id, or `language:register` when the profile defines registers. */
  id: string
  /** Display label, including the register label when the option selects one. */
  label: string
  /** Language profile id this option selects. */
  language: string
  /** Register this option selects. */
  register: RegisterKind
}

/** Process-level catalog a client renders: selectable options plus deployment defaults. */
export interface LangGateCatalog {
  /** Deployment-wide enable flag. */
  enabled: boolean
  /** Deployment default language profile id. */
  defaultLanguage: string
  /** Deployment default register. */
  defaultRegister: RegisterKind
  /** Selectable options, one per language × register pair the merged table defines. */
  options: readonly LangGateOption[]
  /** Every check id this deployment can enable: the built-ins plus configured definitions. */
  checks: readonly string[]
}

/**
 * Request of the `langGate.set` Remote: write one live Session's selection.
 * Omitted fields keep their recorded value; an explicit null clears the
 * override back to the deployment default.
 */
export interface LangGateSelectionRequest {
  /** Live Session whose selection the call writes. */
  readonly sessionId: SessionId
  /** Whether the gate polices this Session. */
  readonly enabled?: boolean | null
  /** Language profile id, or null to inherit the deployment default. */
  readonly language?: string | null
  /** Register, or null to inherit the deployment default. */
  readonly register?: SelectionRegister
}
