/**
 * The fixed model-facing texts: labels, the in-turn correction, the refusal reason, and
 * the judge instruction, pinned verbatim because the contract quotes them.
 */

import { describe, expect, it } from 'vitest'
import { JUDGE_SYSTEM, correctionText, denyReason, directiveSectionText, directiveText, registeredLabel } from '../src/messages.ts'
import type { LanguageProfile } from '../src/types.ts'
import type { ClassifyResult } from '../src/classify.ts'

const PROFILE: LanguageProfile = {
  label: 'Test', components: [{ script: 'latin' }],
  registers: { colloquial: { label: 'COL', markers: ['x'] } },
}

const RESULT: ClassifyResult = {
  ok: false, borderline: false,
  stats: {
    counts: { han: 0, latin: 10, kana: 0, hangul: 0, cyrillic: 0 },
    total: 10,
    shares: { han: 0, latin: 1, kana: 0, hangul: 0, cyrillic: 0 },
    simplifiedHits: 0,
    colloquialHits: 0,
  },
  detail: 'latin 100%',
}

describe('registeredLabel', () => {
  it('appends the register label only when the profile defines one', () => {
    expect(registeredLabel(PROFILE, 'any')).toBe('Test')
    expect(registeredLabel(PROFILE, 'colloquial')).toBe('TestCOL')
    expect(registeredLabel(PROFILE, 'formal')).toBe('Test')
  })
})

describe('fixed texts', () => {
  it('pins the correction, refusal, and judge instruction', () => {
    const correction = correctionText('chat', 'TestCOL', RESULT)
    expect(correction).toContain('not written in the required language: TestCOL')
    expect(correction).toContain('(measured: latin 100%)')
    expect(correction).toContain('Do not mention this correction.')
    const denial = denyReason('docs-en', 'English', RESULT)
    expect(denial).toContain('language gate rejected this call for check')
    expect(denial).toContain('the text is latin 100%')
    expect(denial).toContain('it must be written in English')
    expect(JUDGE_SYSTEM).toContain('Answer with exactly one word')
  })
})

describe('primary-language wording', () => {
  it('names the primary language in every text when the profile requires one', () => {
    const directive = directiveText('TestCOL', 'TestPRI')
    expect(directive.startsWith('Reply mainly in TestPRI; English words and technical terms are welcome.')).toBe(true)
    expect(directive).toContain('Think and reason in English')
    const section = directiveSectionText('TestCOL', 'TestPRI')
    expect(section).toContain('Write every user-facing answer mainly in TestPRI; English words and technical terms are welcome.')
    const correction = correctionText('chat', 'TestCOL', RESULT, 'TestPRI')
    expect(correction).toContain('Rewrite the complete answer mainly in TestPRI; English words and technical terms are welcome.')
    expect(correction).toContain('not written in the required language: TestCOL')
    const denial = denyReason('docs-en', 'TestCOL', RESULT, 'TestPRI')
    expect(denial).toContain('Rewrite the text mainly in TestPRI; English words and technical terms are welcome.')
    expect(denial).toContain('it must be written in TestCOL')
  })

  it('keeps the single-language wording when no primary language is set', () => {
    expect(directiveText('TestCOL')).toBe('Reply in TestCOL. Code, identifiers, paths, commands, and quoted output stay as-is. Keep numbers, units, sizes, versions, and measurements in Arabic numerals (for example 4096, 39.2 s, 512000). Think and reason in English; only the answer to the user follows the required language.')
    expect(directiveSectionText('Test')).toBe('Think and reason in English; only the answer to the user follows the required language. Write every user-facing answer in Test. Code, identifiers, file paths, commands, and quoted output stay as-is. Keep numbers, units, sizes, versions, and measurements in Arabic numerals (for example 4096, 39.2 s, 512000).')
  })
})
