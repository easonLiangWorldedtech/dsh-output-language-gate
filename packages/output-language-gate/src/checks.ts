/**
 * The check catalog: built-in definitions a deployment may enable by id, the
 * compiler that resolves configuration into the ordered runnable checks, the
 * load-time validation that makes a misconfiguration fail loudly, and the
 * lenient recompilation that keeps a live enable edit runnable.
 *
 * @module @deepseek-ai/dsh-output-language-gate/checks
 */

import { DEFAULT_COMMAND_TOOLS, DEFAULT_WRITE_TOOLS, wildcardToRegExp } from './rules.ts'
import type { CheckDefinition, CheckJudgeMode, LanguageProfile, RegisterKind, SurfaceKind } from './types.ts'

/** Built-in check definitions resolvable by id from any configuration. */
export const BUILTIN_CHECKS: Readonly<Record<string, CheckDefinition>> = {
  chat: { surface: 'reply', language: 'zh-hk', register: 'colloquial' },
  'docs-en': { surface: 'write', language: 'en', paths: ['docs/**', '*.md', '!*.zh.md', '!docs/**/*.zh.md'] },
  'docs-zh': { surface: 'write', language: 'zh-hk', register: 'formal', paths: ['**/*.zh.md'] },
  'gh-issue-pr': {
    surface: 'command',
    language: 'en',
    commandPattern: 'gh\\s+(issue|pr)\\s+(create|edit|comment)\\b[\\s\\S]*--body[=\\s]+"?([^"]*)"?',
  },
}

/** Check id grammar: lowercase, digits, and the joiners a subject id needs. */
const CHECK_ID = /^[a-z0-9][a-z0-9._-]*$/u

/** One validated, runnable check. */
export interface CompiledCheck {
  /** Configuration id, named in refusal reasons and notices. */
  readonly id: string
  /** Where the checked text comes from. */
  readonly surface: SurfaceKind
  /** Language profile id. */
  readonly language: string
  /** Required register. */
  readonly register: RegisterKind
  /** What a violation does. */
  readonly action: 'correct' | 'block'
  /** Compiled tool-name patterns for write and command checks. */
  readonly tools: readonly RegExp[] | undefined
  /** Write-surface path globs. */
  readonly paths: readonly string[] | undefined
  /** Compiled command selector. */
  readonly commandPattern: RegExp | undefined
  /** Whether the auxiliary judge arbitrates this check. */
  readonly judge: CheckJudgeMode
}

/** Inputs the compiler validates. */
export interface CompileInput {
  /** Enabled check ids, in evaluation order. */
  readonly enable: readonly string[]
  /** Configuration-defined or overriding checks, keyed by id. */
  readonly checks: Readonly<Record<string, CheckDefinition>>
  /** The merged language table. */
  readonly languages: Readonly<Record<string, LanguageProfile>>
  /** Whether a judge route is configured, so `gray`/`always` checks can load. */
  readonly judgeAvailable: boolean
}

/**
 * The tools a surface covers when its check names none.
 * @param surface - the check's surface.
 * @returns the default tool-name patterns for that surface.
 */
export function defaultTools(surface: SurfaceKind): readonly string[] {
  return surface === 'command' ? DEFAULT_COMMAND_TOOLS : DEFAULT_WRITE_TOOLS
}

/**
 * Resolve and validate the enabled check list.
 * @param input - enable list, configured definitions, languages, judge availability.
 * @returns the ordered runnable checks.
 * @throws when an enabled id is unknown, a configured check is never enabled, an
 *   id is malformed or duplicated, a language or register is unavailable, an
 *   action does not match its surface, a pattern does not compile, or a judge
 *   mode needs an unconfigured route.
 */
export function compileChecks(input: CompileInput): CompiledCheck[] {
  const catalog: Record<string, CheckDefinition> = { ...BUILTIN_CHECKS, ...input.checks }
  for (const id of Object.keys(input.checks)) {
    if (!CHECK_ID.test(id)) {
      throw new Error(`output-language-gate: invalid check id "${id}" — use lowercase letters, digits, and . _ -`)
    }
    if (!input.enable.includes(id)) {
      throw new Error(`output-language-gate: check "${id}" is defined but never enabled; add it to the enable list or remove it`)
    }
  }
  const seen = new Set<string>()
  const compiled: CompiledCheck[] = []
  for (const id of input.enable) {
    if (seen.has(id)) throw new Error(`output-language-gate: check id "${id}" is enabled more than once`)
    seen.add(id)
    const definition = catalog[id]
    if (definition === undefined) {
      throw new Error(`output-language-gate: unknown check id "${id}" (built-in: ${Object.keys(BUILTIN_CHECKS).join(', ')})`)
    }
    compiled.push(compileCheck(id, definition, input))
  }
  return compiled
}

/**
 * Resolve the enabled check list after a live configuration edit: every invalid
 * item is reported instead of thrown, so the successfully compiled subset keeps
 * the gate runnable. The rule that a configured check must be enabled does not
 * apply here, because a live edit may empty the enable list temporarily.
 * @param input - enable list, configured definitions, languages, judge availability.
 * @returns the ordered runnable checks plus one message per skipped or invalid item.
 */
export function compileChecksLive(input: CompileInput): { checks: CompiledCheck[]; problems: string[] } {
  const catalog: Record<string, CheckDefinition> = { ...BUILTIN_CHECKS, ...input.checks }
  const problems: string[] = []
  for (const id of Object.keys(input.checks)) {
    if (!CHECK_ID.test(id)) {
      problems.push(`output-language-gate: invalid check id "${id}" — use lowercase letters, digits, and . _ -`)
    }
  }
  const seen = new Set<string>()
  const compiled: CompiledCheck[] = []
  for (const id of input.enable) {
    if (seen.has(id)) {
      problems.push(`output-language-gate: check id "${id}" is enabled more than once`)
      continue
    }
    seen.add(id)
    const definition = catalog[id]
    if (definition === undefined) {
      problems.push(`output-language-gate: unknown check id "${id}" (built-in: ${Object.keys(BUILTIN_CHECKS).join(', ')})`)
      continue
    }
    try {
      compiled.push(compileCheck(id, definition, input))
    } catch (error: unknown) {
      /* v8 ignore next -- compileCheck throws only Error instances; String(error) names a non-Error should that ever change */
      problems.push(error instanceof Error ? error.message : String(error))
    }
  }
  return { checks: compiled, problems }
}

/** Validate one definition and compile its matchers. */
function compileCheck(id: string, definition: CheckDefinition, input: CompileInput): CompiledCheck {
  const surface = definition.surface
  const defaultAction = surface === 'reply' ? 'correct' : 'block'
  const action = definition.action ?? defaultAction
  if (surface === 'reply' && action !== 'correct') {
    throw new Error(`output-language-gate: reply check "${id}" can only use action "correct"`)
  }
  if (surface !== 'reply' && action !== 'block') {
    throw new Error(`output-language-gate: ${surface} check "${id}" can only use action "block"`)
  }
  const profile = input.languages[definition.language]
  if (profile === undefined) {
    throw new Error(`output-language-gate: check "${id}" names unknown language "${definition.language}" (${Object.keys(input.languages).sort().join(', ')})`)
  }
  const register: RegisterKind = definition.register ?? 'any'
  if (register !== 'any' && profile.registers?.[register] === undefined) {
    throw new Error(`output-language-gate: check "${id}" requires register "${register}", which language "${definition.language}" does not define`)
  }
  const judge: CheckJudgeMode = definition.judge ?? 'off'
  if (judge !== 'off' && !input.judgeAvailable) {
    throw new Error(`output-language-gate: check "${id}" uses judge "${judge}" but no judge provider/model is configured`)
  }
  const toolNames = definition.tools ?? defaultTools(surface)
  const tools = surface === 'reply' ? undefined : toolNames.map(patternToRegExp(id))
  if (surface === 'command' && definition.commandPattern === undefined) {
    throw new Error(`output-language-gate: command check "${id}" needs a commandPattern`)
  }
  if (surface === 'write' && definition.commandPattern !== undefined) {
    throw new Error(`output-language-gate: write check "${id}" cannot name a commandPattern`)
  }
  if (surface === 'command' && definition.paths !== undefined) {
    throw new Error(`output-language-gate: command check "${id}" cannot name paths`)
  }
  let commandPattern: RegExp | undefined
  if (definition.commandPattern !== undefined) {
    try {
      commandPattern = new RegExp(definition.commandPattern, 'u')
    } catch (error: unknown) {
      /* v8 ignore next -- RegExp construction throws only Error instances, so the String arm is dead */
      throw new Error(`output-language-gate: check "${id}" commandPattern does not compile: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  return {
    id,
    surface,
    language: definition.language,
    register,
    action,
    tools,
    paths: definition.paths,
    commandPattern,
    judge,
  }
}

/** Compile one tool-name pattern, naming the owning check on failure. */
function patternToRegExp(id: string): (pattern: string) => RegExp {
  return (pattern: string) => {
    try {
      return wildcardToRegExp(pattern)
    } catch (error: unknown) {
      /* v8 ignore start -- wildcardToRegExp never throws; the catch names the owning check should that change */
      throw new Error(`output-language-gate: check "${id}" tool pattern "${pattern}" does not compile: ${error instanceof Error ? error.message : String(error)}`)
      /* v8 ignore stop */
    }
  }
}
