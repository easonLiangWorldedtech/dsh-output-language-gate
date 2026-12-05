import { describe, expect, it } from 'vitest'
import type { LangGateOption } from '../src/client/contract.ts'
import {
  choiceOf, customChoiceId, customSelectionOf, INHERIT_CHOICE, labelOf, OFF_CHOICE, parsePatterns, registerLabel, selectionOf,
} from '../src/client/presentation.ts'
import { zh } from '../src/client/locales.ts'

const OPTIONS: LangGateOption[] = [
  { id: 'zh-hk:formal', label: '繁體中文（香港）書面語', language: 'zh-hk', register: 'formal' },
  { id: 'en:any', label: 'English', language: 'en', register: 'any' },
]

const t = ((key: keyof typeof zh) => zh[key]) as Parameters<typeof labelOf>[3]

describe('language gate presentation', () => {
  it('maps a Session selection to a reserved, advertised, or custom chip id', () => {
    expect(choiceOf(null, OPTIONS)).toBe(INHERIT_CHOICE)
    expect(choiceOf(undefined, OPTIONS)).toBe(INHERIT_CHOICE)
    expect(choiceOf({ enabled: false, language: 'zh-hk', register: 'formal' }, OPTIONS)).toBe(OFF_CHOICE)
    expect(choiceOf({ enabled: null, language: null, register: null }, OPTIONS)).toBe(INHERIT_CHOICE)
    expect(choiceOf({ enabled: true, language: 'zh-hk', register: 'formal' }, OPTIONS)).toBe('zh-hk:formal')
    expect(choiceOf({ enabled: null, language: 'ja', register: null }, OPTIONS)).toBe('__custom:ja:')
    expect(choiceOf({ enabled: true, language: 'ja', register: 'colloquial' }, OPTIONS)).toBe('__custom:ja:colloquial')
  })

  it('maps a chip id back to the complete write the Remote accepts', () => {
    expect(selectionOf(INHERIT_CHOICE, OPTIONS)).toEqual({ enabled: null, language: null, register: null })
    expect(selectionOf(OFF_CHOICE, OPTIONS)).toEqual({ enabled: false })
    expect(selectionOf('en:any', OPTIONS)).toEqual({ enabled: true, language: 'en', register: 'any' })
    expect(() => selectionOf('withdrawn', OPTIONS)).toThrow('unknown language choice "withdrawn"')
  })

  it('builds and reads back an empty custom pair id', () => {
    expect(customChoiceId(null, null)).toBe('__custom::')
    expect(customSelectionOf('__custom::')).toEqual({ enabled: true, language: null, register: null })
    expect(labelOf('__custom::', null, OPTIONS, t)).toBe(zh['register.any'])
  })

  it('recovers the selection a custom id describes', () => {
    expect(customSelectionOf('__custom:ja:')).toEqual({ enabled: true, language: 'ja', register: null })
    expect(customSelectionOf('__custom:ja:colloquial')).toEqual({ enabled: true, language: 'ja', register: 'colloquial' })
    expect(customSelectionOf('en:any')).toBeUndefined()
  })

  it('localizes reserved ids, passes host labels through, and describes a custom pair', () => {
    expect(labelOf(INHERIT_CHOICE, null, OPTIONS, t)).toBe(zh['inherit'])
    expect(labelOf(OFF_CHOICE, null, OPTIONS, t)).toBe(zh['off'])
    expect(labelOf('zh-hk:formal', null, OPTIONS, t)).toBe('繁體中文（香港）書面語')
    expect(labelOf('__custom:ja:', { enabled: null, language: 'ja', register: null }, OPTIONS, t))
      .toBe(`ja ${zh['register.any']}`)
    expect(labelOf('__custom:ja:colloquial', null, OPTIONS, t)).toBe(`ja ${zh['register.colloquial']}`)
    expect(labelOf('unknown', { enabled: true, language: 'ja', register: 'formal' }, OPTIONS, t)).toBe('unknown')
  })

  it('labels every register', () => {
    expect(registerLabel('colloquial', t)).toBe(zh['register.colloquial'])
    expect(registerLabel('formal', t)).toBe(zh['register.formal'])
    expect(registerLabel('any', t)).toBe(zh['register.any'])
  })

  it('splits a pattern draft into trimmed, deduplicated tokens', () => {
    expect(parsePatterns('deepseek*, openai*')).toEqual(['deepseek*', 'openai*'])
    expect(parsePatterns('  a   b\tc  ')).toEqual(['a', 'b', 'c'])
    expect(parsePatterns('a, a, b')).toEqual(['a', 'b'])
    expect(parsePatterns('a\nb,c')).toEqual(['a', 'b', 'c'])
    expect(parsePatterns('')).toEqual([])
    expect(parsePatterns('   ')).toEqual([])
  })
})
