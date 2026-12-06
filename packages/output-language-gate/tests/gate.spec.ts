import { describe, expect, it, onTestFinished } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { ReasoningEffortId } from '@deepseek-ai/dsh-llm'
import type { SessionEvent, SessionId } from '@deepseek-ai/dsh-session'
import type { PreToolDecision } from '@deepseek-ai/dsh-tools'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit'
import { defineContentToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import { DEFAULT_CLASSIFIER } from '../src/classify.ts'
import OutputLanguageGate from '../src/index.ts'
import { MockAdapter, textResponse, toolCallResponse } from '../../../core/agent-loop/tests/mock-adapter.ts'

const ENGLISH = 'This file contains the configuration for the local model server and its retry policy.'
const CHINESE = '呢個檔案入面有本地模型伺服器嘅設定，仲有重試政策，唔使擔心。'

function config(over: Record<string, unknown> = {}): never {
  return {
    enabled: true,
    defaultLanguage: 'zh-hk',
    defaultRegister: 'colloquial',
    replyCorrectionsPerTurn: 1,
    enable: ['chat'],
    checks: {},
    languages: {},
    scope: { providers: [], models: [], workspaces: [] },
    classifier: { ...DEFAULT_CLASSIFIER },
    ignorePatterns: [],
    ...over,
  } as never
}

interface Harness {
  ctx: Context
  gate: { dispose: () => Promise<void> }
}

async function harness(over: Record<string, unknown> = {}): Promise<Harness> {
  const ctx = new Context()
  await mountAgentLoopTestDependencies(ctx)
  const gate = await ctx.plugin(OutputLanguageGate, config(over))
  await mountAgentLoopTestHarness(ctx)
  onTestFinished(async () => { await ctx.fiber.dispose() })
  return { ctx, gate }
}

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

async function run(ctx: Context, script: ConstructorParameters<typeof MockAdapter>[0]): Promise<{ agent: Agent; adapter: MockAdapter }> {
  const adapter = new MockAdapter(script)
  ctx.llm.registerAdapter(['mock'], adapter)
  const agent = await ctx.agentLoop.create(brandString<SessionId>(`s${Math.random().toString(36).slice(2)}`), { provider: 'mock', model: 'mock' })
  agent.followup(createUserMessage({ content: [{ type: 'text', text: 'go' }], source: { kind: 'user' } }))
  await waitForIdle(ctx, agent)
  return { agent, adapter }
}

describe('reply surface', () => {
  it('corrects an off-language reply inside the same turn', async () => {
    const { ctx } = await harness()
    const { agent, adapter } = await run(ctx, [textResponse(ENGLISH), textResponse(CHINESE)])
    expect(adapter.requests).toHaveLength(2)
    const found = corrections(agent)
    expect(found).toHaveLength(1)
    expect(found[0]).toContain('not written in the required language: 繁體中文（香港）口語')
    expect(found[0]).toContain('Do not mention this correction.')
    const source = agent.session.snapshotEvents()
      .filter(
        (event): event is SessionEvent<'user/message'> =>
          event.type === 'user/message' &&
          event.data.source.kind === 'output-language-gate' &&
          event.data.source.form === 'notice',
      )
    expect(source[0]?.data.source).toMatchObject({ kind: 'output-language-gate', form: 'notice', summary: 'chat reply language' })
  })

  it('stops correcting after the per-turn budget is spent', async () => {
    const { ctx } = await harness()
    const { agent, adapter } = await run(ctx, [textResponse(ENGLISH), textResponse(ENGLISH)])
    expect(adapter.requests).toHaveLength(2)
    expect(corrections(agent)).toHaveLength(1)
  })

  it('leaves a compliant reply alone', async () => {
    const { ctx } = await harness()
    const { adapter } = await run(ctx, [textResponse(CHINESE)])
    expect(adapter.requests).toHaveLength(1)
  })

  it('does nothing outside the configured route scope', async () => {
    const { ctx } = await harness({ scope: { providers: [], models: ['other*'], workspaces: [] } })
    const { agent, adapter } = await run(ctx, [textResponse(ENGLISH)])
    expect(adapter.requests).toHaveLength(1)
    expect(corrections(agent)).toHaveLength(0)
  })

  it('does nothing when the deployment switch is off', async () => {
    const { ctx } = await harness({ enabled: false })
    const { agent, adapter } = await run(ctx, [textResponse(ENGLISH)])
    expect(adapter.requests).toHaveLength(1)
    expect(corrections(agent)).toHaveLength(0)
  })

  it('honours a per-session disable recorded in the log', async () => {
    const { ctx } = await harness()
    const adapter = new MockAdapter([textResponse(ENGLISH)])
    ctx.llm.registerAdapter(['mock'], adapter)
    const agent = await ctx.agentLoop.create(brandString<SessionId>('session-off'), { provider: 'mock', model: 'mock' })
    ctx.langGate.set(agent.session, { enabled: false })
    agent.followup(createUserMessage({ content: [{ type: 'text', text: 'go' }], source: { kind: 'user' } }))
    await waitForIdle(ctx, agent)
    expect(corrections(agent)).toHaveLength(0)
  })

  it('records the selection as a durable event and resolves the defaults', async () => {
    const { ctx } = await harness()
    const agent = await ctx.agentLoop.create(brandString<SessionId>('session-selection'), { provider: 'mock', model: 'mock' })
    ctx.langGate.set(agent.session, { language: 'zh-hk+en', register: 'formal' })
    expect(ctx.langGate.selectionOf(agent.session)).toEqual({ enabled: null, language: 'zh-hk+en', register: 'formal' })
    expect(ctx.langGate.resolve(agent.session)).toEqual({ enabled: true, language: 'zh-hk+en', register: 'formal' })
    expect(agent.session.snapshotEvents().some(event => event.type === 'lang-gate/selection')).toBe(true)
  })
})

describe('judge', () => {
  const judge = { provider: 'mock', model: 'mock', onError: 'allow' as const }

  it('accepts a borderline reply the judge calls compliant', async () => {
    const { ctx } = await harness({
      enable: ['chat'],
      judge,
      checks: { chat: { surface: 'reply', language: 'zh-hk', register: 'colloquial', judge: 'always' } },
    })
    const { agent, adapter } = await run(ctx, [textResponse(ENGLISH), textResponse('yes')])
    expect(adapter.requests).toHaveLength(2)
    expect(corrections(agent)).toHaveLength(0)
    const recorded = judgeEvents(agent)
    expect(recorded).toHaveLength(1)
    expect(recorded[0]?.data).toMatchObject({ checkId: 'chat', provider: 'mock', model: 'mock', verdict: 'pass' })
  })

  it('keeps the violation when the judge disagrees', async () => {
    const { ctx } = await harness({
      enable: ['chat'],
      judge,
      checks: { chat: { surface: 'reply', language: 'zh-hk', register: 'colloquial', judge: 'always' } },
    })
    const { agent, adapter } = await run(ctx, [textResponse(ENGLISH), textResponse('no'), textResponse(CHINESE)])
    expect(adapter.requests).toHaveLength(3)
    expect(corrections(agent)).toHaveLength(1)
    expect(judgeEvents(agent)[0]?.data.verdict).toBe('fail')
  })

  it('passes the judge route options through to the provider', async () => {
    const { ctx } = await harness({
      enable: ['chat'],
      judge: { provider: 'mock', model: 'mock', reasoningEffort: 'high', maxTokens: 100, onError: 'allow' as const },
      checks: { chat: { surface: 'reply', language: 'zh-hk', register: 'colloquial', judge: 'always' } },
    })
    const adapter = new MockAdapter(
      [textResponse(ENGLISH), textResponse('yes')],
      { efforts: [{ id: brandString<ReasoningEffortId>('high'), name: 'High' }] },
      100,
    )
    ctx.llm.registerAdapter(['mock'], adapter)
    const agent = await ctx.agentLoop.create(brandString<SessionId>('session-judge-options'), { provider: 'mock', model: 'mock' })
    agent.followup(createUserMessage({ content: [{ type: 'text', text: 'go' }], source: { kind: 'user' } }))
    await waitForIdle(ctx, agent)
    const judgeRequest = adapter.requests[1]
    expect(judgeRequest?.reasoningEffort).toBe('high')
    expect(judgeRequest?.maxTokens).toBe(100)
    expect(corrections(agent)).toHaveLength(0)
  })

  it('maps a non-Error judge failure through the configured policy', async () => {
    const { ctx } = await harness({
      enable: ['chat'],
      judge: { provider: 'mock', model: 'mock', onError: 'allow' as const },
      checks: { chat: { surface: 'reply', language: 'zh-hk', register: 'colloquial', judge: 'always' } },
    })
    const adapter = new MockAdapter([
      textResponse(ENGLISH),
      () => { throw 'judge unavailable' },
    ])
    ctx.llm.registerAdapter(['mock'], adapter)
    const agent = await ctx.agentLoop.create(brandString<SessionId>('session-judge-non-error'), { provider: 'mock', model: 'mock' })
    agent.followup(createUserMessage({ content: [{ type: 'text', text: 'go' }], source: { kind: 'user' } }))
    await waitForIdle(ctx, agent)
    expect(corrections(agent)).toHaveLength(0)
    expect(judgeEvents(agent)).toHaveLength(0)
  })

  it('fails closed when onError is block and the judge route throws', async () => {
    const { ctx } = await harness({
      enable: ['chat'],
      judge: { provider: 'mock', model: 'mock', onError: 'reject' as const },
      checks: { chat: { surface: 'reply', language: 'zh-hk', register: 'colloquial', judge: 'always' } },
    })
    const adapter = new MockAdapter([
      textResponse(ENGLISH),
      () => { throw new Error('judge unavailable') },
    ])
    ctx.llm.registerAdapter(['mock'], adapter)
    const agent = await ctx.agentLoop.create(brandString<SessionId>('session-judge-block'), { provider: 'mock', model: 'mock' })
    agent.followup(createUserMessage({ content: [{ type: 'text', text: 'go' }], source: { kind: 'user' } }))
    await waitForIdle(ctx, agent)
    expect(corrections(agent)).toHaveLength(1)
    expect(judgeEvents(agent)).toHaveLength(0)
  })

  it('fails open when the judge route throws', async () => {
    const { ctx } = await harness({
      enable: ['chat'],
      judge,
      checks: { chat: { surface: 'reply', language: 'zh-hk', register: 'colloquial', judge: 'always' } },
    })
    const adapter = new MockAdapter([
      textResponse(ENGLISH),
      () => { throw new Error('judge unavailable') },
    ])
    ctx.llm.registerAdapter(['mock'], adapter)
    const agent = await ctx.agentLoop.create(brandString<SessionId>('session-judge-error'), { provider: 'mock', model: 'mock' })
    agent.followup(createUserMessage({ content: [{ type: 'text', text: 'go' }], source: { kind: 'user' } }))
    await waitForIdle(ctx, agent)
    expect(corrections(agent)).toHaveLength(0)
    expect(judgeEvents(agent)).toHaveLength(0)
  })
})

describe('listener composition', () => {
  it('lets a downstream reject short-circuit the reply check', async () => {
    const { ctx } = await harness()
    ctx.on('agent/pre-step', async () => ({ kind: 'reject' } as never))
    const { agent, adapter } = await run(ctx, [textResponse(ENGLISH)])
    expect(adapter.requests).toHaveLength(0)
    expect(corrections(agent)).toHaveLength(0)
  })

  it('prepends the correction before a tool-following step', async () => {
    const { ctx } = await harness()
    ctx.tools.register(defineContentToolFixture({
      name: 'write', description: 'write', parameters: { file_path: { type: 'string' }, content: { type: 'string' } },
      async execute() { return [{ type: 'text', text: 'written' }] },
    }))
    const { agent, adapter } = await run(ctx, [
      () => [...textResponse(ENGLISH), ...toolCallResponse('c1', 'write', { file_path: 'tree/a.md', content: CHINESE })],
      textResponse(CHINESE),
    ])
    expect(adapter.requests).toHaveLength(2)
    expect(corrections(agent)).toHaveLength(1)
  })

  it('defers to a downstream tool denial', async () => {
    const { ctx } = await harness()
    const executed: string[] = []
    ctx.tools.register(defineContentToolFixture({
      name: 'write', description: 'write', parameters: { file_path: { type: 'string' }, content: { type: 'string' } },
      async execute() { executed.push('write'); return [{ type: 'text', text: 'written' }] },
    }))
    ctx.on('tools/pre-execute', async (): Promise<PreToolDecision> => ({ kind: 'deny', reason: 'other denial' }))
    const { agent } = await run(ctx, [toolCallResponse('c1', 'write', { file_path: 'tree/a.md', content: CHINESE })])
    expect(corrections(agent)).toHaveLength(0)
    const results = agent.session.snapshotEvents().filter((event): event is SessionEvent<'tool/result'> => event.type === 'tool/result')
    expect(results).toHaveLength(1)
    expect(JSON.stringify(results[0]?.data)).toContain('other denial')
    expect(executed).toHaveLength(0)
  })
})

describe('disposal', () => {
  it('removes every listener when the plugin fiber unloads', async () => {
    const { ctx, gate } = await harness()
    await gate.dispose()
    const { agent, adapter } = await run(ctx, [textResponse(ENGLISH)])
    expect(adapter.requests).toHaveLength(1)
    expect(corrections(agent)).toHaveLength(0)
  })
})
