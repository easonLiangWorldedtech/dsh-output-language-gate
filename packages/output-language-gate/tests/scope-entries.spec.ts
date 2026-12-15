/**
 * Route entries (`scope.entries`): when any entry is configured, only Sessions
 * whose recorded route exactly equals an entry's provider and model are admitted
 * and the pattern lists stay inert; each entry overrides its route's reply
 * language, register, and enabled checks. Entries are live-editable.
 */

import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { SessionEvent, SessionId } from '@deepseek-ai/dsh-session'
import { createVolatile, updateVolatile } from '@deepseek-ai/cosmokit'
import {
  createLiveSession,
  mountAgentLoopTestDependencies,
  mountAgentLoopTestHarness,
  provideWorkingDirectoryFixture,
} from '@deepseek-ai/dsh-agent-loop-testkit'
import { defineContentToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import { DEFAULT_CLASSIFIER } from '../src/classify.ts'
import OutputLanguageGate, { type Config } from '../src/index.ts'
import type { ScopeEntry } from '../src/types.ts'
import {
  MockAdapter,
  textResponse,
  toolCallResponse,
} from '../../../core/agent-loop/tests/mock-adapter.ts'

const ENGLISH =
  'This reply documents the retry policy of the local model server and the fallback order when the primary provider fails.'
const CHINESE =
  '呢個檔案記錄咗本地模型伺服器嘅重試政策，以及主要供應商失敗時用嘅備用次序，唔使擔心。'
const COLLOQUIAL =
  '我而家會幫你睇下呢個檔案嘅內容，同埋會解釋返啲錯誤俾你聽，唔使擔心。'
const FORMAL = '我會替你查看這個檔案的內容，然後解釋當中的錯誤，請不用擔心。'

const ENTRY: ScopeEntry = { provider: 'mock', model: 'mock' }

/** Raw scope block as a composition writes it; cordis turns each list into a volatile live value. */
interface RawScope { providers: string[]; models: string[]; workspaces: string[]; entries: ScopeEntry[] }

const BASE = {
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
} as const

let sessionCount = 0

async function harness(
  script: ConstructorParameters<typeof MockAdapter>[0] = [],
  over: Record<string, unknown> = {},
  directory?: string,
) {
  const ctx = new Context()
  onTestFinished(async () => {
    await ctx.fiber.dispose()
  })
  await mountAgentLoopTestDependencies(ctx)
  if (directory !== undefined) provideWorkingDirectoryFixture(ctx, directory)
  const fiber = await ctx.plugin(OutputLanguageGate, {
    ...BASE,
    ...over,
  } as never)
  await mountAgentLoopTestHarness(ctx)
  const adapter = new MockAdapter(script)
  ctx.llm.registerAdapter(['mock'], adapter)
  return { ctx, config: fiber.effectiveConfig as Config, adapter }
}

function idle(ctx: Context, agent: Agent): Promise<void> {
  return new Promise((resolve) => {
    const dispose = ctx.on('agent/status', ({ agent: subject, status }) => {
      if (subject === agent && status === 'idle') {
        dispose()
        resolve()
      }
    })
  })
}

async function turn(ctx: Context): Promise<Agent> {
  const agent = await ctx.agentLoop.create(
    brandString<SessionId>(`entries-${sessionCount++}`),
    { provider: 'mock', model: 'mock' },
  )
  await followUp(ctx, agent)
  return agent
}

async function followUp(ctx: Context, agent: Agent): Promise<void> {
  agent.followup(
    createUserMessage({
      content: [{ type: 'text', text: 'go' }],
      source: { kind: 'user' },
    }),
  )
  await idle(ctx, agent)
}

function corrections(agent: Agent): string[] {
  return agent.session
    .snapshotEvents()
    .filter(
      (event): event is SessionEvent<'user/message'> =>
        event.type === 'user/message' &&
        event.data.source.kind === 'output-language-gate' &&
        event.data.source.form === 'notice',
    )
    .map(event =>
      event.data.content
        .map(block => (block.type === 'text' ? block.text : ''))
        .join(''),
    )
}

function toolResults(agent: Agent): string {
  return JSON.stringify(
    agent.session
      .snapshotEvents()
      .filter(
        (event): event is SessionEvent<'tool/result'> =>
          event.type === 'tool/result',
      )
      .map(event => event.data),
  )
}

function registerWrite(ctx: Context): void {
  ctx.tools.register(
    defineContentToolFixture({
      name: 'write',
      description: 'write',
      parameters: {
        file_path: { type: 'string' },
        content: { type: 'string' },
      },
      async execute() {
        return [{ type: 'text', text: 'written' }]
      },
    }),
  )
}

function setEntries(config: Config, entries: ScopeEntry[]): void {
  updateVolatile(config.scope.entries, createVolatile(entries))
}

function setWorkspaces(config: Config, workspaces: string[]): void {
  updateVolatile(config.scope.workspaces, createVolatile(workspaces))
}

function scope(
  entries: ScopeEntry[],
  patterns: {
    providers?: string[]
    models?: string[]
    workspaces?: string[]
  } = {},
): RawScope {
  return {
    providers: patterns.providers ?? [],
    models: patterns.models ?? [],
    workspaces: patterns.workspaces ?? [],
    entries,
  }
}

describe('route entries', () => {
  it('admits only the Session whose recorded route exactly equals an entry', async () => {
    const { ctx, config } = await harness(
      [textResponse(ENGLISH), textResponse(ENGLISH)],
      { scope: scope([ENTRY]) },
    )
    const first = await turn(ctx)
    expect(corrections(first)).toHaveLength(1)
    setEntries(config, [{ provider: 'mock', model: 'other' }])
    await followUp(ctx, first)
    expect(corrections(first)).toHaveLength(1)
  })

  it('keeps the pattern lists inert while entries are configured and warns once', async () => {
    const { ctx } = await harness(
      [textResponse(ENGLISH), textResponse(ENGLISH)],
      { scope: scope([ENTRY], { providers: ['other*'], models: ['nope'] }) },
    )
    const warn = vi.spyOn(ctx.logger, 'warn').mockImplementation(() => {})
    const first = await turn(ctx)
    expect(corrections(first)).toHaveLength(1)
    await followUp(ctx, first)
    expect(
      warn.mock.calls.filter(call => String(call[0]).includes('stay inert')),
    ).toHaveLength(1)
  })

  it('does not warn while entries are configured without pattern lists', async () => {
    const { ctx } = await harness([textResponse(ENGLISH)], {
      scope: scope([ENTRY]),
    })
    const warn = vi.spyOn(ctx.logger, 'warn').mockImplementation(() => {})
    const first = await turn(ctx)
    expect(corrections(first)).toHaveLength(1)
    expect(
      warn.mock.calls.filter(call => String(call[0]).includes('stay inert')),
    ).toHaveLength(0)
  })

  it('falls back to the pattern lists when no entry is configured', async () => {
    const { ctx } = await harness([textResponse(ENGLISH)], {
      scope: scope([], { providers: ['mock'] }),
    })
    const first = await turn(ctx)
    expect(corrections(first)).toHaveLength(1)
  })

  it('still filters by workspace when entries admit', async () => {
    const { ctx, config } = await harness(
      [textResponse(ENGLISH), textResponse(ENGLISH)],
      { scope: scope([ENTRY], { workspaces: ['Z:/nope/**'] }) },
      'C:/work/project',
    )
    const first = await turn(ctx)
    expect(corrections(first)).toHaveLength(0)
    setWorkspaces(config, ['C:/work/**'])
    await followUp(ctx, first)
    expect(corrections(first)).toHaveLength(1)
  })

  it('applies the entry language to the reply check', async () => {
    const { ctx } = await harness(
      [textResponse(ENGLISH), textResponse(CHINESE)],
      { scope: scope([{ ...ENTRY, language: 'en' }]) },
    )
    const first = await turn(ctx)
    expect(corrections(first)).toHaveLength(0)
    await followUp(ctx, first)
    expect(corrections(first)).toHaveLength(1)
  })

  it('applies the entry register to the reply check', async () => {
    const { ctx } = await harness(
      [textResponse(COLLOQUIAL), textResponse(FORMAL)],
      { scope: scope([{ ...ENTRY, register: 'formal' }]) },
    )
    const first = await turn(ctx)
    expect(corrections(first)).toHaveLength(1)
    await followUp(ctx, first)
    expect(corrections(first)).toHaveLength(1)
  })

  it('runs only the entry enable list for its route', async () => {
    const { ctx, config } = await harness(
      [
        toolCallResponse('c1', 'write', {
          file_path: 'tree/a.md',
          content: CHINESE,
        }),
        textResponse('done'),
        toolCallResponse('c2', 'write', {
          file_path: 'tree/a.md',
          content: CHINESE,
        }),
        textResponse(ENGLISH),
      ],
      {
        enable: ['chat', 'docs-en'],
        scope: scope([{ ...ENTRY, enable: ['docs-en'] }]),
      },
    )
    registerWrite(ctx)
    const first = await turn(ctx)
    expect(corrections(first)).toHaveLength(0)
    expect(toolResults(first)).toContain('language gate rejected')
    setEntries(config, [{ ...ENTRY, enable: ['chat'] }])
    await followUp(ctx, first)
    expect(corrections(first)).toHaveLength(1)
    expect(toolResults(first)).toContain('written')
  })

  it('inherits the deployment enable list when the entry names none', async () => {
    const { ctx } = await harness([textResponse(ENGLISH)], {
      scope: scope([{ ...ENTRY, enable: [] }]),
    })
    const first = await turn(ctx)
    expect(corrections(first)).toHaveLength(1)
  })

  it('warns about an unknown id in the entry enable list and keeps the rest', async () => {
    const { ctx } = await harness([textResponse(ENGLISH)], {
      scope: scope([{ ...ENTRY, enable: ['chat', 'bogus'] }]),
    })
    const warn = vi.spyOn(ctx.logger, 'warn').mockImplementation(() => {})
    const first = await turn(ctx)
    expect(corrections(first)).toHaveLength(1)
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('unknown check id "bogus"'),
    )
  })

  it('merges the entry into resolve under the Session selection', async () => {
    const { ctx } = await harness([], {
      scope: scope([{ ...ENTRY, language: 'en', register: 'formal' }]),
    })
    const agent = await ctx.agentLoop.create(
      brandString<SessionId>('entry-resolve'),
      { provider: 'mock', model: 'mock' },
    )
    expect(ctx.langGate.resolve(agent.session)).toEqual({
      enabled: true,
      language: 'en',
      register: 'formal',
    })
    ctx.langGate.set(agent.session, { language: 'zh-hk' })
    expect(ctx.langGate.resolve(agent.session)).toEqual({
      enabled: true,
      language: 'zh-hk',
      register: 'formal',
    })
    const { agent: bare } = await ctx.agents.create({
      sessionId: brandString<SessionId>('entry-no-route'),
    })
    expect(ctx.langGate.resolve(bare.session)).toEqual({
      enabled: true,
      language: 'zh-hk',
      register: 'colloquial',
    })
    const ghost = await createLiveSession(ctx, {
      id: brandString<SessionId>('entry-ghost'),
      meta: {},
    })
    expect(ctx.langGate.resolve(ghost)).toEqual({
      enabled: true,
      language: 'zh-hk',
      register: 'colloquial',
    })
  })
})

describe('explicit selection precedence', () => {
  it('checks a route outside the scope when the Session recorded an explicit selection', async () => {
    const { ctx } = await harness([textResponse(CHINESE), textResponse(CHINESE), textResponse(CHINESE)], { scope: scope([], { providers: ['other*'] }) })
    const chosen = await turn(ctx)
    expect(corrections(chosen)).toHaveLength(0)
    ctx.langGate.set(chosen.session, { enabled: true, language: 'en' })
    await followUp(ctx, chosen)
    expect(corrections(chosen)).toHaveLength(1)
    const fresh = await turn(ctx)
    expect(corrections(fresh)).toHaveLength(0)
  })

  it('admits a recorded language without an explicit enable and skips enabled: false', async () => {
    const { ctx } = await harness([textResponse(CHINESE), textResponse(CHINESE), textResponse(CHINESE), textResponse(CHINESE)], { scope: scope([], { providers: ['other*'] }) })
    const chosen = await turn(ctx)
    ctx.langGate.set(chosen.session, { language: 'en' })
    await followUp(ctx, chosen)
    expect(corrections(chosen)).toHaveLength(1)
    const off = await turn(ctx)
    ctx.langGate.set(off.session, { enabled: false, language: 'en' })
    await followUp(ctx, off)
    expect(corrections(off)).toHaveLength(0)
  })

  it('checks write calls on an out-of-scope route once the Session selected explicitly', async () => {
    const { ctx } = await harness([
      toolCallResponse('c1', 'write', { file_path: 'tree/a.md', content: CHINESE }),
      textResponse('done'),
      toolCallResponse('c2', 'write', { file_path: 'tree/a.md', content: CHINESE }),
      textResponse('done'),
    ], { enable: ['docs-en'], scope: scope([], { providers: ['other*'] }) })
    registerWrite(ctx)
    const chosen = await turn(ctx)
    expect(toolResults(chosen)).toContain('written')
    ctx.langGate.set(chosen.session, { enabled: true })
    await followUp(ctx, chosen)
    expect(toolResults(chosen)).toContain('language gate rejected')
  })

  it('keeps the entry detail while the selection records a different language', async () => {
    const { ctx } = await harness([textResponse(ENGLISH), textResponse(ENGLISH)], { scope: scope([{ ...ENTRY, language: 'en' }]) })
    const first = await turn(ctx)
    expect(corrections(first)).toHaveLength(0)
    ctx.langGate.set(first.session, { language: 'zh-hk' })
    await followUp(ctx, first)
    expect(corrections(first)).toHaveLength(1)
  })
})
