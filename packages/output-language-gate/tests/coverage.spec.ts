/**
 * Focused coverage for the remaining uncovered branches: partial register definitions,
 * short write payloads, command-pattern compile failures, the classifier's borderline
 * bands, judge-route resolution, the register availability guard in set(), and the
 * gray-judge skip for non-borderline verdicts.
 */

import { describe, expect, it, onTestFinished } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { SessionEvent, SessionId } from '@deepseek-ai/dsh-session'
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit'
import CommandRuntime from '@deepseek-ai/dsh-commands'
import { defineContentToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import { DEFAULT_CLASSIFIER, classify } from '../src/classify.ts'
import { runLanguageJudge } from '../src/judge.ts'
import { BUILTIN_LANGUAGES, validateLanguage } from '../src/languages.ts'
import { compileChecks } from '../src/checks.ts'
import { writePayloads } from '../src/rules.ts'
import OutputLanguageGate from '../src/index.ts'
import { MockAdapter, textResponse, toolCallResponse } from '../../../core/agent-loop/tests/mock-adapter.ts'

const BASE = {
  enabled: true, defaultLanguage: 'zh-hk', defaultRegister: 'colloquial', replyCorrectionsPerTurn: 1,
  enable: ['chat'], checks: {}, languages: {},
  scope: { providers: [], models: [], workspaces: [] }, classifier: { ...DEFAULT_CLASSIFIER }, ignorePatterns: [],
} as const

function base(over: Record<string, unknown> = {}): never {
  return { ...BASE, ...over } as never
}

function bareConfig(over: Record<string, unknown> = {}): never {
  return {
    defaultLanguage: { get: () => 'zh-hk' },
    defaultRegister: { get: () => 'colloquial' },
    replyCorrectionsPerTurn: 1,
    scope: { providers: [], models: [], workspaces: [] },
    enable: { get: () => ['chat'] },
    checks: {},
    languages: {},
    classifier: DEFAULT_CLASSIFIER,
    ignorePatterns: [],
    ...over,
  } as never
}

const ZH_HK = BUILTIN_LANGUAGES['zh-hk']!
const ENGLISH = 'This file contains the configuration for the local model server and its retry policy.'
const CHINESE = '呢個檔案記錄咗本地模型伺服器嘅重試政策，以及主要供應商失敗時用嘅備用次序，唔使擔心。'

function waitForIdle(ctx: Context, agent: Agent): Promise<void> {
  return new Promise((resolve) => {
    const dispose = ctx.on('agent/status', ({ agent: subject, status }) => {
      if (subject === agent && status === 'idle') {
        dispose()
        resolve()
      }
    })
  })
}

function corrections(agent: Agent): string[] {
  return agent.session.snapshotEvents()
    .filter(
      (event): event is SessionEvent<'user/message'> =>
        event.type === 'user/message' &&
        event.data.source.kind === 'output-language-gate' &&
        event.data.source.form === 'notice',
    )
    .map(event => event.data.content.map(block => block.type === 'text' ? block.text : '').join(''))
}

function judgeEvents(agent: Agent): SessionEvent<'lang-gate/judge'>[] {
  return agent.session.snapshotEvents().filter((event): event is SessionEvent<'lang-gate/judge'> => event.type === 'lang-gate/judge')
}

async function run(ctx: Context, script: ReturnType<typeof textResponse>[]): Promise<{ agent: Agent; adapter: MockAdapter }> {
  const adapter = new MockAdapter(script)
  ctx.llm.registerAdapter(['mock'], adapter)
  const agent = await ctx.agentLoop.create(brandString<SessionId>(`s${Math.random().toString(36).slice(2)}`), { provider: 'mock', model: 'mock' })
  agent.followup(createUserMessage({ content: [{ type: 'text', text: 'go' }], source: { kind: 'user' } }))
  await waitForIdle(ctx, agent)
  return { agent, adapter }
}

async function service(over: Record<string, unknown> = {}): Promise<{ ctx: Context; session: import('@deepseek-ai/dsh-session').Session }> {
  const ctx = new Context()
  onTestFinished(async () => { await ctx.fiber.dispose() })
  await mountAgentLoopTestDependencies(ctx)
  await mountAgentLoopTestHarness(ctx)
  await ctx.plugin(OutputLanguageGate, base(over))
  const { agent } = await ctx.agents.create({ sessionId: brandString<SessionId>('lang-coverage') })
  return { ctx, session: agent.session }
}

describe('classifier borderline bands', () => {
  it('refuses a formal reply over the colloquial limit', () => {
    const result = classify('呢個檔案記錄咗本地模型伺服器嘅重試政策，以及主要供應商失敗時用嘅備用次序。', ZH_HK, 'formal', DEFAULT_CLASSIFIER)
    expect(result.ok).toBe(false)
    expect(result.kind).toBe('register')
  })
  it('marks a single colloquial marker at the formal limit borderline', () => {
    const result = classify('呢個檔案記錄了本地模型伺服器嘅設定，以及主要供應商失敗時的備用次序。', ZH_HK, 'formal', DEFAULT_CLASSIFIER)
    expect(result.ok).toBe(true)
    expect(result.borderline).toBe(true)
  })
  it('keeps a short borderline reply inside the gray zone', () => {
    const result = classify('呢個檔案記錄了本地模型伺服器嘅設定以及重試政策啊。', ZH_HK, 'formal', DEFAULT_CLASSIFIER)
    expect(result.ok).toBe(true)
    expect(result.borderline).toBe(true)
  })
  it('treats a stray script near its share threshold as borderline', () => {
    const profile = validateLanguage('han-only', { label: 'Han', components: [{ script: 'han' }], traditionalOnly: false })
    const result = classify('呢個檔案記錄咗本地模型伺服器嘅設定以及重試政策啊加上卡ナ', profile, 'any', DEFAULT_CLASSIFIER)
    expect(result.ok).toBe(true)
    expect(result.borderline).toBe(true)
  })
  it('treats a component share at its ceiling as borderline', () => {
    const profile = validateLanguage('han-ceiling', { label: 'Han', components: [{ script: 'han', maxShare: 1 }], traditionalOnly: false })
    const result = classify('呢個檔案記錄咗本地模型伺服器嘅設定以及重試政策啊加入呢。', profile, 'any', DEFAULT_CLASSIFIER)
    expect(result.ok).toBe(true)
    expect(result.borderline).toBe(true)
  })
})

describe('check compilation and payload extraction', () => {
  it('names the check when a command pattern does not compile', () => {
    expect(() => compileChecks({
      enable: ['cmd'],
      checks: { cmd: { surface: 'command', language: 'zh-hk', commandPattern: '[' } },
      languages: BUILTIN_LANGUAGES,
      judgeAvailable: true,
    })).toThrow(/commandPattern does not compile/)
  })
  it('extracts no payload from a write call missing its content', () => {
    expect(writePayloads('write', { file_path: 'tree/a.md' })).toEqual([])
  })
})

describe('language register validation', () => {
  it('accepts a profile defining only one register', () => {
    const profile = validateLanguage('one-register', {
      label: 'One',
      components: [{ script: 'han' }],
      registers: { colloquial: { label: 'spoken', markers: ['嘅'] } },
    })
    expect(profile.registers?.formal).toBeUndefined()
  })
})

describe('service configuration and set guards', () => {
  it('refuses a correction budget below one at load', async () => {
    const ctx = new Context()
    onTestFinished(async () => { await ctx.fiber.dispose() })
    await mountAgentLoopTestDependencies(ctx)
    await expect(ctx.plugin(OutputLanguageGate, base({ replyCorrectionsPerTurn: 0 }))).rejects.toThrow(/replyCorrectionsPerTurn/)
  })
  it('accepts an empty judge block as no judge', async () => {
    const { ctx } = await service({ judge: {} })
    expect(ctx.langGate).toBeDefined()
  })
  it('accepts a configured judge route', async () => {
    const { ctx } = await service({ judge: { provider: 'mock', model: 'mock' } })
    expect(ctx.langGate).toBeDefined()
  })
  it('refuses a register the language does not define', async () => {
    const named = await service()
    expect(() => named.ctx.langGate.setSelection({ sessionId: named.session.id, language: 'en', register: 'formal' }))
      .toThrow(/does not define register/)
    const inherited = await service({ defaultLanguage: 'en', defaultRegister: 'any' })
    expect(() => inherited.ctx.langGate.setSelection({ sessionId: inherited.session.id, register: 'formal' }))
      .toThrow(/language "en" does not define register/)
  })
})

describe('gray judge arbitration', () => {
  it('skips the judge for a non-borderline violation', async () => {
    const ctx = new Context()
    onTestFinished(async () => { await ctx.fiber.dispose() })
    await mountAgentLoopTestDependencies(ctx)
    await ctx.plugin(OutputLanguageGate, base({
      judge: { provider: 'mock', model: 'mock' },
      checks: { chat: { surface: 'reply', language: 'zh-hk', register: 'colloquial', judge: 'gray' } },
    }))
    await mountAgentLoopTestHarness(ctx)
    const { agent, adapter } = await run(ctx, [textResponse(ENGLISH), textResponse('no')])
    expect(adapter.requests).toHaveLength(2)
    expect(judgeEvents(agent)).toHaveLength(0)
    expect(corrections(agent)).toHaveLength(1)
  })
})

describe('remaining guard paths', () => {
  it('short-circuits the component ceiling check when already borderline', () => {
    const profile = validateLanguage('han-ceiling-stray', { label: 'Han', components: [{ script: 'han', maxShare: 1 }], traditionalOnly: false })
    const result = classify('呢個檔案記錄咗本地模型伺服器嘅設定以及重試政策啊加卡ナ', profile, 'any', DEFAULT_CLASSIFIER)
    expect(result.ok).toBe(true)
    expect(result.borderline).toBe(true)
  })
  it('prepends the in-turn correction when a reply lands mid-turn', async () => {
    const ctx = new Context()
    onTestFinished(async () => { await ctx.fiber.dispose() })
    await mountAgentLoopTestDependencies(ctx)
    await mountAgentLoopTestHarness(ctx)
    ctx.tools.register(defineContentToolFixture({
      name: 'write', description: 'write', parameters: { file_path: { type: 'string' }, content: { type: 'string' } },
      async execute() { return [{ type: 'text', text: 'written' }] },
    }))
    await ctx.plugin(OutputLanguageGate, base())
    const { adapter } = await run(ctx, [
      toolCallResponse('c1', 'write', { file_path: 'tree/a.md', content: CHINESE }),
      textResponse(ENGLISH),
      textResponse(CHINESE),
    ])
    expect(adapter.requests).toHaveLength(3)
    expect(JSON.stringify(adapter.requests[2]?.messages)).toContain('not written in the required language')
  })
  it('bounds the judged reply text at the documented limit', async () => {
    const ctx = new Context()
    onTestFinished(async () => { await ctx.fiber.dispose() })
    await mountAgentLoopTestDependencies(ctx)
    await ctx.plugin(OutputLanguageGate, base({
      judge: { provider: 'mock', model: 'mock' },
      checks: { chat: { surface: 'reply', language: 'zh-hk', register: 'colloquial', judge: 'always' } },
    }))
    await mountAgentLoopTestHarness(ctx)
    const { agent } = await run(ctx, [textResponse(ENGLISH.repeat(40)), textResponse('no')])
    expect(judgeEvents(agent)[0]?.data.text).toHaveLength(2000)
  })
  it('reports the off state for a bare /lang after switching off', async () => {
    const { ctx } = await service()
    await ctx.plugin(CommandRuntime)
    const { agent } = await ctx.agents.create({ sessionId: brandString<SessionId>('lang-off-report') })
    const signal = new AbortController().signal
    const off = await ctx.commands.execute(agent, '/lang off', [], signal)
    expect(off?.result).toMatchObject({ kind: 'success' })
    const status = await ctx.commands.execute(agent, '/lang', [], signal)
    expect(status?.result).toEqual({ kind: 'success', text: 'off zh-hk colloquial (available: en, ja-en, zh-hk, zh-hk+en)' })
  })
  it('names the missing LLM service when the judge route has none', async () => {
    const { session } = await service()
    const signal = new AbortController().signal
    await expect(runLanguageJudge(new Context(), { provider: 'mock', model: 'mock', onError: 'allow' }, { label: 'L', text: 't', session, signal }))
      .rejects.toThrow(/requires the LLM service/)
  })
  it('refuses selection reads before the projection registers', async () => {
    const { session } = await service()
    const bare = new OutputLanguageGate(new Context(), bareConfig())
    expect(() => bare.selectionOf(session)).toThrow(/selection projection is not ready/)
    expect(() => new OutputLanguageGate(new Context(), bareConfig({ replyCorrectionsPerTurn: 0 })))
      .toThrow(/replyCorrectionsPerTurn must be an integer/)
  })
  it('passes a write call through a reply-surface check that names write', async () => {
    const ctx = new Context()
    onTestFinished(async () => { await ctx.fiber.dispose() })
    await mountAgentLoopTestDependencies(ctx)
    await mountAgentLoopTestHarness(ctx)
    ctx.tools.register(defineContentToolFixture({
      name: 'write', description: 'write', parameters: { file_path: { type: 'string' }, content: { type: 'string' } },
      async execute() { return [{ type: 'text', text: 'written' }] },
    }))
    await ctx.plugin(OutputLanguageGate, base({
      enable: ['wr'],
      checks: { wr: { surface: 'reply', language: 'zh-hk', register: 'colloquial', tools: ['write'] } },
    }))
    const { agent } = await run(ctx, [toolCallResponse('c1', 'write', { file_path: 'tree/a.md', content: ENGLISH }), textResponse('done')])
    const results = agent.session.snapshotEvents()
      .filter((event): event is SessionEvent<'tool/result'> => event.type === 'tool/result')
      .map(event => JSON.stringify(event.data))
    expect(results.some(text => text.includes('written'))).toBe(true)
    expect(results.some(text => text.includes('language gate rejected'))).toBe(false)
  })
})

