import { describe, expect, it } from 'vitest'
import type { CompileInput } from '../src/checks.ts'
import { BUILTIN_CHECKS, compileChecks, compileChecksLive } from '../src/checks.ts'
import { mergeLanguages } from '../src/languages.ts'

const languages = mergeLanguages(undefined)

describe('check compilation', () => {
  it('resolves built-in checks by id', () => {
    const compiled = compileChecks({ enable: ['chat', 'gh-issue-pr'], checks: {}, languages, judgeAvailable: false })
    expect(compiled.map(check => check.id)).toEqual(['chat', 'gh-issue-pr'])
    expect(compiled[0]).toMatchObject({ surface: 'reply', language: 'zh-hk', register: 'colloquial', action: 'correct', judge: 'off' })
    expect(compiled[1]?.tools?.length).toBe(2)
    expect(compiled[1]?.commandPattern).toBeInstanceOf(RegExp)
  })

  it('applies configuration overrides over a built-in definition', () => {
    const compiled = compileChecks({
      enable: ['chat'],
      checks: { chat: { surface: 'reply', language: 'zi-hk', register: 'formal' } as never },
      languages: { ...languages, 'zi-hk': languages['zh-hk']! },
      judgeAvailable: false,
    })
    expect(compiled[0]?.register).toBe('formal')
  })

  it('keeps an empty enable list inert', () => {
    expect(compileChecks({ enable: [], checks: {}, languages, judgeAvailable: false })).toEqual([])
  })

  const cases: [string, Omit<CompileInput, 'languages'>][] = [
    ['unknown id', { enable: ['nope'], checks: {}, judgeAvailable: false }],
    ['orphan configured check', { enable: [], checks: { custom: BUILTIN_CHECKS.chat! }, judgeAvailable: false }],
    ['duplicate id', { enable: ['chat', 'chat'], checks: {}, judgeAvailable: false }],
    ['malformed configured id', { enable: [], checks: { 'Bad Id': BUILTIN_CHECKS.chat! }, judgeAvailable: false }],
    ['unknown language', { enable: ['x'], checks: { x: { surface: 'reply', language: 'nope' } }, judgeAvailable: false }],
    ['unsupported register', { enable: ['x'], checks: { x: { surface: 'reply', language: 'en', register: 'colloquial' } }, judgeAvailable: false }],
    ['reply block action', { enable: ['x'], checks: { x: { surface: 'reply', language: 'zh-hk', action: 'block' } }, judgeAvailable: false }],
    ['write correct action', { enable: ['x'], checks: { x: { surface: 'write', language: 'zh-hk', action: 'correct' } }, judgeAvailable: false }],
    ['command without pattern', { enable: ['x'], checks: { x: { surface: 'command', language: 'en' } }, judgeAvailable: false }],
    ['write with pattern', { enable: ['x'], checks: { x: { surface: 'write', language: 'en', commandPattern: 'x' } }, judgeAvailable: false }],
    ['command with paths', { enable: ['x'], checks: { x: { surface: 'command', language: 'en', commandPattern: 'x', paths: ['**'] } }, judgeAvailable: false }],
    ['judge without route', { enable: ['x'], checks: { x: { surface: 'write', language: 'en', judge: 'always' } }, judgeAvailable: false }],
    ['bad command pattern', { enable: ['x'], checks: { x: { surface: 'command', language: 'en', commandPattern: '(' } }, judgeAvailable: false }],
  ]
  it.each(cases)('fails loud on %s', (_label, input) => {
    expect(() => compileChecks({ languages, ...input })).toThrow()
  })

  it('accepts a judge route when one is configured', () => {
    const compiled = compileChecks({
      enable: ['x'],
      checks: { x: { surface: 'write', language: 'en', judge: 'gray' } },
      languages,
      judgeAvailable: true,
    })
    expect(compiled[0]?.judge).toBe('gray')
  })
})

describe('live check compilation', () => {
  it('reports unknown and duplicated ids as problems and keeps the rest runnable', () => {
    const { checks, problems } = compileChecksLive({
      enable: ['chat', 'nope', 'chat', 'docs-en'],
      checks: {},
      languages,
      judgeAvailable: false,
    })
    expect(checks.map(check => check.id)).toEqual(['chat', 'docs-en'])
    expect(problems).toEqual([
      'output-language-gate: unknown check id "nope" (built-in: chat, docs-en, docs-zh, gh-issue-pr)',
      'output-language-gate: check id "chat" is enabled more than once',
    ])
  })

  it('tolerates a configured check the enable list no longer names', () => {
    const { checks, problems } = compileChecksLive({
      enable: ['chat'],
      checks: { custom: BUILTIN_CHECKS['docs-en']! },
      languages,
      judgeAvailable: false,
    })
    expect(checks.map(check => check.id)).toEqual(['chat'])
    expect(problems).toEqual([])
  })

  it('reports a definition failure without dropping the other checks', () => {
    const { checks, problems } = compileChecksLive({
      enable: ['chat', 'bad'],
      checks: { bad: { surface: 'reply', language: 'nope' } },
      languages,
      judgeAvailable: false,
    })
    expect(checks.map(check => check.id)).toEqual(['chat'])
    expect(problems).toEqual(['output-language-gate: check "bad" names unknown language "nope" (en, ja-en, zh-hk, zh-hk+en)'])
  })

  it('reports a malformed configured id without the orphan rule', () => {
    const { checks, problems } = compileChecksLive({
      enable: [],
      checks: { 'Bad Id': BUILTIN_CHECKS.chat! },
      languages,
      judgeAvailable: false,
    })
    expect(checks).toEqual([])
    expect(problems).toEqual(['output-language-gate: invalid check id "Bad Id" — use lowercase letters, digits, and . _ -'])
  })
})
