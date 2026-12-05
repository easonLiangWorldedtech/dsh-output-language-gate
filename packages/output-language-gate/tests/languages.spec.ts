/**
 * The language table: built-in profiles, the merge that lets a deployment replace or
 * add one, and the load-time validation that rejects every misconfigured profile loudly.
 */

import { describe, expect, it } from 'vitest'
import { BUILTIN_LANGUAGES, componentBound, languageLabel, mergeLanguages, percent, validateLanguage } from '../src/languages.ts'
import type { LanguageProfile } from '../src/types.ts'

const PROFILE: LanguageProfile = {
  label: 'Test', components: [{ script: 'han', minShare: 0.5 }],
  registers: { colloquial: { label: 'COL', markers: ['x'] }, formal: { label: 'FOR', markers: ['的'] } },
}

describe('validateLanguage', () => {
  it('rejects malformed ids, labels, components, scripts, and bounds', () => {
    expect(() => validateLanguage('ZZ', PROFILE)).toThrow(/invalid language id/)
    expect(() => validateLanguage('a b', PROFILE)).toThrow(/invalid language id/)
    expect(() => validateLanguage('ok', { ...PROFILE, label: '' })).toThrow(/non-empty label/)
    expect(() => validateLanguage('ok', { ...PROFILE, components: [] })).toThrow(/at least one component/)
    expect(() => validateLanguage('ok', { ...PROFILE, components: [{ script: 'emoji' as 'han' }] })).toThrow(/unknown script/)
    expect(() => validateLanguage('ok', { ...PROFILE, components: [{ script: 'han', minShare: -0.1 }] })).toThrow(/minShare must be between 0 and 1/)
    expect(() => validateLanguage('ok', { ...PROFILE, components: [{ script: 'han', maxShare: 1.5 }] })).toThrow(/maxShare must be between 0 and 1/)
    expect(() => validateLanguage('ok', { ...PROFILE, components: [{ script: 'han', minShare: 0.8, maxShare: 0.2 }] })).toThrow(/minShare exceeds maxShare/)
    expect(() => validateLanguage('ok', { ...PROFILE, components: [{ script: 'han', minShare: 0.7 }, { script: 'latin', minShare: 0.7 }] })).toThrow(/sum to more than 1/)
  })

  it('rejects register misconfiguration and returns valid profiles unchanged', () => {
    const emptyLabel = { ...PROFILE, registers: { colloquial: { label: '', markers: ['x'] } } }
    expect(() => validateLanguage('ok', emptyLabel)).toThrow(/non-empty label/)
    expect(() => validateLanguage('ok', { ...PROFILE, registers: { colloquial: { label: 'C', markers: [] } } })).toThrow(/at least one marker/)
    expect(() => validateLanguage('ok', { ...PROFILE, registers: { colloquial: { label: 'C', markers: [''] } } })).toThrow(/empty marker/)
    expect(validateLanguage('ok', PROFILE)).toBe(PROFILE)
  })
})

describe('mergeLanguages', () => {
  it('keeps the built-ins and replaces or adds configured ids', () => {
    const merged = mergeLanguages({ 'zh-hk': { label: 'Custom', components: [{ script: 'han' }] } })
    expect(Object.keys(merged).sort()).toEqual(['en', 'ja-en', 'zh-hk', 'zh-hk+en'])
    expect(merged['zh-hk']?.label).toBe('Custom')
    expect(merged['en']?.label).toBe('English')
    expect(mergeLanguages(undefined)).toEqual(BUILTIN_LANGUAGES)
  })

  it('fails loud on a configured misconfiguration', () => {
    expect(() => mergeLanguages({ 'new-id': { label: '', components: [{ script: 'han' }] } })).toThrow(/non-empty label/)
  })
})

describe('labels and bounds', () => {
  it('renders profile and register labels and share bounds', () => {
    expect(languageLabel(PROFILE, undefined)).toBe('Test')
    expect(languageLabel(PROFILE, PROFILE.registers?.colloquial)).toBe('TestCOL')
    expect(componentBound({ script: 'han' })).toBe('han')
    expect(componentBound({ script: 'han', minShare: 0.5, maxShare: 1 })).toBe('han ≥50% ≤100%')
    expect(percent(0.375)).toBe('38%')
    expect(BUILTIN_LANGUAGES['zh-hk']?.registers?.colloquial?.markers).toContain('嘅')
    expect(BUILTIN_LANGUAGES.en?.registers).toBeUndefined()
  })
})
