/**
 * Fixed texts the gate shows the model and the user. These strings are part of
 * the package contract: the README quotes them verbatim and the tests pin them.
 *
 * @module @deepseek-ai/dsh-output-language-gate/messages
 */

import type { ClassifyResult } from './classify.ts'
import type { LanguageProfile, RegisterKind } from './types.ts'

/**
 * Build the display label a check enforces, including its register label when
 * the profile defines that register.
 * @param profile - the language profile.
 * @param register - the required register.
 * @returns the label, e.g. `繁體中文（香港）口語`.
 */
export function registeredLabel(profile: LanguageProfile, register: RegisterKind): string {
  if (register === 'any') return profile.label
  const registerProfile = profile.registers?.[register]
  return registerProfile === undefined ? profile.label : `${profile.label}${registerProfile.label}`
}

/**
 * The directive that states the required reply language and the Arabic-numeral rule; the
 * gate sends it per Session and re-sends it when the need changes or after a correction.
 * @param label - the required language label, including its register.
 * @returns the directive text.
 */
export function directiveText(label: string): string {
  return `Reply in ${label}. Code, identifiers, paths, commands, and quoted output stay as-is. `
    + 'Keep numbers, units, sizes, versions, and measurements in Arabic numerals (for example 4096, 39.2 s, 512000). '
    + 'Think and reason in English; only the answer to the user follows the required language.'
}

/**
 * The in-turn correction a reply check sends when the answer is off-language.
 * @param checkId - the reply check id.
 * @param label - the required language label, including its register.
 * @param result - the failed classification.
 * @returns the user-role correction text.
 */
export function correctionText(checkId: string, label: string, result: ClassifyResult): string {
  void checkId
  return 'Your previous message to the user was not written in the required language: '
    + `${label} (measured: ${result.detail}). `
    + `Rewrite the complete answer in ${label}. `
    + 'Think and reason in English; only the answer to the user follows the required language. '
    + 'Keep code, identifiers, file paths, commands, and quoted output exactly as they are. '
    + 'Do not mention this correction.'
}

/**
 * The refusal reason a write or command check returns before the effect runs.
 * @param checkId - the check id.
 * @param label - the required language label.
 * @param result - the failed classification.
 * @returns the model-facing refusal reason.
 */
export function denyReason(checkId: string, label: string, result: ClassifyResult): string {
  return `language gate rejected this call for check "${checkId}": the text is ${result.detail}; `
    + `it must be written in ${label}. Rewrite the text in ${label}. `
    + 'Code, identifiers, paths, commands, and quoted output stay as-is.'
}

/** The judge's fixed system instruction. */
export const JUDGE_SYSTEM = 'You check whether a piece of text is written in one required language and register. '
  + 'Answer with exactly one word: yes when the text satisfies the requirement, no when it does not. '
  + 'Code, identifiers, file paths, commands, and quoted output do not count as prose.'

/**
 * Build the judge's single user turn.
 * @param label - the required language label, including its register.
 * @param text - the prose under review.
 * @returns the judge request text.
 */
export function judgeText(label: string, text: string): string {
  return `Required language: ${label}\n\nText:\n${text}\n\nIs the text written in ${label}?`
}
