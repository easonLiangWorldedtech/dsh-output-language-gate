/**
 * The fixed model-facing texts: labels, the in-turn correction, the refusal reason, and
 * the judge instruction, pinned verbatim because the contract quotes them.
 */

import { describe, expect, it } from 'vitest'
import { JUDGE_SYSTEM, correctionText, denyReason, registeredLabel } from '../src/messages.ts'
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
