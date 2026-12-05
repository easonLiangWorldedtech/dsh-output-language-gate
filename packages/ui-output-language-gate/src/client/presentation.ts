/**
 * Pure presentation helpers for the gate's two selection surfaces: the
 * composer chip's choice ids and labels, and the register wording both
 * surfaces share. Host option ids pass through unchanged; the two reserved
 * chip ids are reserved by this package.
 */

import type { LangGateOption, LangGateSelection, RegisterKind, SelectionRegister } from './contract.ts'
import type { LangGateSelectionWrite } from './contract.ts'

/** Reserved chip id: inherit the deployment defaults. */
export const INHERIT_CHOICE = '__inherit'

/** Reserved chip id: suspend the gate for this Session. */
export const OFF_CHOICE = '__off'

/** Prefix of a chip id for a selection no advertised pair matches. */
const CUSTOM_PREFIX = '__custom:'

/** Locale lookup the helpers call; the render site supplies the bound `t`. */
export type Translate = (key: 'inherit' | 'off' | 'register.colloquial' | 'register.formal' | 'register.any') => string

/**
 * Resolve the chip id that represents one Session selection.
 * @param selection - the Session projection value; null or undefined inherits defaults.
 * @param options - every advertised language pair.
 * @returns a reserved id, an advertised option id, or a deterministic custom id.
 */
export function choiceOf(selection: LangGateSelection | null | undefined, options: readonly LangGateOption[]): string {
  if (selection === null || selection === undefined) return INHERIT_CHOICE
  if (selection.enabled === false) return OFF_CHOICE
  if (selection.language === null && selection.register === null) return INHERIT_CHOICE
  const match = options.find(option => option.language === selection.language && option.register === selection.register)
  if (match !== undefined) return match.id
  return customChoiceId(selection.language, selection.register)
}

/**
 * Build the custom chip id one unadvertised pair maps to.
 * @param language - the recorded language id, or null.
 * @param register - the recorded register, or null.
 * @returns the deterministic custom chip id for the pair.
 */
export function customChoiceId(language: string | null, register: SelectionRegister): string {
  return `${CUSTOM_PREFIX}${language ?? ''}:${register ?? ''}`
}

/**
 * Resolve the selection write one chip id submits.
 * @param id - a reserved id or an advertised option id.
 * @param options - every advertised language pair.
 * @returns the complete write `langGate.set` accepts.
 * @throws when the id names neither a reserved choice nor an advertised pair.
 */
export function selectionOf(id: string, options: readonly LangGateOption[]): LangGateSelectionWrite {
  if (id === INHERIT_CHOICE) return { enabled: null, language: null, register: null }
  if (id === OFF_CHOICE) return { enabled: false }
  const option = options.find(entry => entry.id === id)
  if (option === undefined) throw new Error(`language gate: unknown language choice "${id}"`)
  return { enabled: true, language: option.language, register: option.register }
}

/**
 * Recover the selection a custom chip id describes.
 * @param id - a custom chip id from {@link choiceOf}.
 * @returns the recorded selection, or undefined for any other id.
 */
export function customSelectionOf(id: string): LangGateSelection | undefined {
  if (!id.startsWith(CUSTOM_PREFIX)) return undefined
  const [language, register] = id.slice(CUSTOM_PREFIX.length).split(':')
  return {
    enabled: true,
    language: language ? language : null,
    register: (register ? register : null) as SelectionRegister,
  }
}

/**
 * Resolve the user-facing label of one chip id.
 * @param id - a chip id from {@link choiceOf} or a menu row id.
 * @param selection - the Session projection value the custom fallback describes.
 * @param options - every advertised language pair.
 * @param t - bound locale lookup.
 * @returns localized copy for the reserved ids, the Host label for an option, or the custom pair.
 */
export function labelOf(
  id: string,
  selection: LangGateSelection | null | undefined,
  options: readonly LangGateOption[],
  t: Translate,
): string {
  if (id === INHERIT_CHOICE) return t('inherit')
  if (id === OFF_CHOICE) return t('off')
  const option = options.find(entry => entry.id === id)
  if (option !== undefined) return option.label
  const described = selection !== null && selection !== undefined && id === choiceOf(selection, options)
    ? selection
    : customSelectionOf(id)
  if (described === undefined) return id
  const register = described.register === null || described.register === 'any'
    ? t('register.any')
    : registerLabel(described.register, t)
  return `${described.language ?? ''} ${register}`.trim()
}

/**
 * Localized wording for one register value.
 * @param register - the register a checked output must use.
 * @param t - bound locale lookup.
 * @returns the localized register label.
 */
export function registerLabel(register: RegisterKind, t: Translate): string {
  return register === 'colloquial' ? t('register.colloquial')
    : register === 'formal' ? t('register.formal')
      : t('register.any')
}

/**
 * Split one pattern draft into the stored list.
 * @param text - the draft a user typed or committed.
 * @returns trimmed tokens in order, without empty or repeated entries.
 */
export function parsePatterns(text: string): string[] {
  const seen = new Set<string>()
  const patterns: string[] = []
  for (const token of text.split(/[\s,]+/)) {
    const trimmed = token.trim()
    if (trimmed === '' || seen.has(trimmed)) continue
    seen.add(trimmed)
    patterns.push(trimmed)
  }
  return patterns
}
