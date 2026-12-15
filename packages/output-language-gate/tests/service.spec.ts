/**
 * The Session-scoped selection surface: the `langGate` projection serves the recorded
 * selection (null fields inherit), the change feed announces each write, the Remote
 * catalog lists one option per language × register pair, `set` refuses unknown Sessions and
 * languages, and `/lang` reports and switches the selection. Unloading the plugin
 * removes the projection key (HMR safety), and a misconfigured Config fails at load.
 */

import { describe, expect, it, onTestFinished } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { ToolCallId } from '@deepseek-ai/dsh-llm'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { defineContentToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import {
  MockAdapter,
  textResponse,
} from '../../../core/agent-loop/tests/mock-adapter.ts'
import type {
  Session,
  SessionEvent,
  SessionId,
} from '@deepseek-ai/dsh-session'
import { createScope } from '@deepseek-ai/dsh-scope'
import CommandRuntime from '@deepseek-ai/dsh-commands'
import {
  mountAgentLoopTestDependencies,
  mountAgentLoopTestHarness,
  provideWorkingDirectoryFixture,
} from '@deepseek-ai/dsh-agent-loop-testkit'
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol'
import { DEFAULT_CLASSIFIER } from '../src/classify.ts'
import OutputLanguageGate from '../src/index.ts'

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

function base(over: Record<string, unknown> = {}): never {
  return { ...BASE, ...over } as never
}

const CHINESE_REPLY =
  '呢個檔案記錄咗本地模型伺服器嘅重試政策，以及主要供應商失敗時用嘅備用次序，唔使擔心。'
const ENGLISH_REPLY_LONG =
  'This reply documents the retry policy of the local model server and the fallback order when the primary provider fails.'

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

function correctionsOf(agent: Agent): string[] {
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

async function harness(over: Record<string, unknown> = {}) {
  const ctx = new Context()
  onTestFinished(async () => {
    await ctx.fiber.dispose()
  })
  await mountAgentLoopTestDependencies(ctx)
  await mountAgentLoopTestHarness(ctx)
  await ctx.plugin(CommandRuntime)
  await ctx.plugin(OutputLanguageGate, base(over))
  const { agent } = await ctx.agents.create({
    sessionId: brandString<SessionId>('lang-service'),
  })
  return { ctx, session: agent.session }
}

async function agentFor(ctx: Context, session: Session): Promise<Agent> {
  const agent = { id: session.id, session } as Agent
  await ctx.plugin(
    Object.assign(
      (inner: Context) => {
        createScope(inner, agent)
      },
      { inject: ['commands'] },
    ),
  )
  return agent
}

describe('langGate projection', () => {
  it('serves the empty selection for a fresh Session', async () => {
    const { ctx, session } = await harness()
    expect(
      ctx.sessionProjections.getProjections(session, ['langGate']).values
        .langGate,
    ).toEqual({ enabled: null, language: null, register: null })
  })

  it('announces every write on the change feed', async () => {
    const { ctx, session } = await harness()
    const changes: { key: string; value: unknown }[] = []
    ctx.sessionProjections.onChanged((_session, key, value) => {
      changes.push({ key, value })
    })
    ctx.langGate.setSelection({
      sessionId: session.id,
      language: 'zh-hk+en',
      register: 'formal',
    })
    const langChanges = changes.filter(change => change.key === 'langGate')
    expect(langChanges.at(-1)?.value).toEqual({
      enabled: null,
      language: 'zh-hk+en',
      register: 'formal',
    })
    expect(
      ctx.sessionProjections.getProjections(session, ['langGate']).values
        .langGate,
    ).toEqual({ enabled: null, language: 'zh-hk+en', register: 'formal' })
  })

  it('removes the projection key when the plugin unloads', async () => {
    const ctx = new Context()
    onTestFinished(async () => {
      await ctx.fiber.dispose()
    })
    await mountAgentLoopTestDependencies(ctx)
    await mountAgentLoopTestHarness(ctx)
    const { agent } = await ctx.agents.create({
      sessionId: brandString<SessionId>('lang-hmr'),
    })
    const fiber = await ctx.plugin(OutputLanguageGate, base())
    expect(
      ctx.sessionProjections.getProjections(agent.session, ['langGate']).values.langGate,
    ).toBeDefined()
    await fiber.dispose()
    expect(
      ctx.sessionProjections.getProjections(agent.session, ['langGate']).values.langGate,
    ).toBeUndefined()
  })
})

describe('Remote selection surface', () => {
  it('lists one option per language × register pair, every enableable check id, and the deployment defaults', async () => {
    const { ctx, session } = await harness()
    expect(ctx.langGate.catalog()).toEqual({
      enabled: true,
      defaultLanguage: 'zh-hk',
      defaultRegister: 'colloquial',
      options: [
        {
          id: 'zh-hk:colloquial',
          label: '繁體中文（香港）口語',
          language: 'zh-hk',
          register: 'colloquial',
        },
        {
          id: 'zh-hk:formal',
          label: '繁體中文（香港）書面語',
          language: 'zh-hk',
          register: 'formal',
        },
        {
          id: 'zh-hk+en:colloquial',
          label: '繁體中文（香港）＋English口語',
          language: 'zh-hk+en',
          register: 'colloquial',
        },
        {
          id: 'zh-hk+en:formal',
          label: '繁體中文（香港）＋English書面語',
          language: 'zh-hk+en',
          register: 'formal',
        },
        { id: 'en', label: 'English', language: 'en', register: 'any' },
        {
          id: 'ja-en',
          label: '日本語＋English',
          language: 'ja-en',
          register: 'any',
        },
      ],
      checks: ['chat', 'docs-en', 'docs-zh', 'gh-issue-pr'],
    })
    for (const option of ctx.langGate.catalog().options) {
      ctx.langGate.setSelection({
        sessionId: session.id,
        language: option.language,
        register: option.register,
      })
    }
  })

  it('advertises config-defined registers and a bare pair for registers-less languages', async () => {
    const { ctx, session } = await harness({
      languages: {
        solo: {
          label: 'Solo',
          components: [{ script: 'latin' }],
          registers: { colloquial: { label: 'S', markers: ['x'] } },
        },
        bare: { label: 'Bare', components: [{ script: 'latin' }] },
      },
    })
    const options = ctx.langGate.catalog().options
    expect(options).toHaveLength(8)
    expect(options).toContainEqual({
      id: 'solo:colloquial',
      label: 'SoloS',
      language: 'solo',
      register: 'colloquial',
    })
    expect(options).toContainEqual({
      id: 'bare',
      label: 'Bare',
      language: 'bare',
      register: 'any',
    })
    ctx.langGate.setSelection({
      sessionId: session.id,
      language: 'solo',
      register: 'colloquial',
    })
    ctx.langGate.setSelection({
      sessionId: session.id,
      language: 'bare',
      register: 'any',
    })
    expect(ctx.langGate.resolve(session).language).toBe('bare')
  })

  it('refuses an unknown Session and an unknown language', async () => {
    const { ctx, session } = await harness()
    expect(() =>
      ctx.langGate.setSelection({
        sessionId: brandString<SessionId>('ghost'),
        language: 'zh-hk',
      }),
    ).toThrow(RemoteError)
    expect(() =>
      ctx.langGate.setSelection({ sessionId: session.id, language: 'zz' }),
    ).toThrow(/unknown language "zz"/)
  })
})

describe('/lang command', () => {
  it('reports, switches, and refuses like the contract pins', async () => {
    const { ctx, session } = await harness()
    const agent = await agentFor(ctx, session)
    const signal = new AbortController().signal
    const status = await ctx.commands.execute(agent, '/lang', [], signal)
    expect(status?.result).toEqual({
      kind: 'success',
      text: 'on zh-hk colloquial (available: en, ja-en, zh-hk, zh-hk+en)',
    })
    const off = await ctx.commands.execute(agent, '/lang off', [], signal)
    expect(off?.result).toEqual({
      kind: 'success',
      text: 'language gate off for this session',
    })
    expect(
      ctx.sessionProjections.getProjections(session, ['langGate']).values
        .langGate,
    ).toMatchObject({ enabled: false })
    const inherit = await ctx.commands.execute(
      agent,
      '/lang inherit',
      [],
      signal,
    )
    expect(inherit?.result).toEqual({
      kind: 'success',
      text: 'language gate follows the deployment defaults',
    })
    const switched = await ctx.commands.execute(
      agent,
      '/lang zh-hk+en formal',
      [],
      signal,
    )
    expect(switched?.result).toEqual({
      kind: 'success',
      text: 'language gate zh-hk+en',
    })
    expect(
      ctx.sessionProjections.getProjections(session, ['langGate']).values
        .langGate,
    ).toMatchObject({ language: 'zh-hk+en', register: 'formal' })
    const unknown = await ctx.commands.execute(agent, '/lang zz', [], signal)
    expect(unknown?.result).toMatchObject({ kind: 'error' })
    const badRegister = await ctx.commands.execute(
      agent,
      '/lang zh-hk bogus',
      [],
      signal,
    )
    expect(badRegister?.result).toMatchObject({ kind: 'error' })
    expect(ctx.langGate.catalog().options).toHaveLength(6)
  })
})

describe('judge route resolution', () => {
  it('treats an empty judge block as unconfigured and rejects a partial one', async () => {
    const empty = new Context()
    onTestFinished(async () => {
      await empty.fiber.dispose()
    })
    await mountAgentLoopTestDependencies(empty)
    await mountAgentLoopTestHarness(empty)
    await empty.plugin(OutputLanguageGate, base({ judge: {} }))
    expect(empty.langGate.catalog().options).toHaveLength(6)
    const providerOnly = new Context()
    onTestFinished(async () => {
      await providerOnly.fiber.dispose()
    })
    await mountAgentLoopTestDependencies(providerOnly)
    await mountAgentLoopTestHarness(providerOnly)
    await expect(
      providerOnly.plugin(
        OutputLanguageGate,
        base({ judge: { provider: 'mock' } }),
      ),
    ).rejects.toThrow(/model id/)
    const modelOnly = new Context()
    onTestFinished(async () => {
      await modelOnly.fiber.dispose()
    })
    await mountAgentLoopTestDependencies(modelOnly)
    await mountAgentLoopTestHarness(modelOnly)
    await expect(
      modelOnly.plugin(OutputLanguageGate, base({ judge: { model: 'mock' } })),
    ).rejects.toThrow(/provider route/)
  })

  it('keeps a fully configured judge route', async () => {
    const ctx = new Context()
    onTestFinished(async () => {
      await ctx.fiber.dispose()
    })
    await mountAgentLoopTestDependencies(ctx)
    await mountAgentLoopTestHarness(ctx)
    await ctx.plugin(
      OutputLanguageGate,
      base({
        judge: {
          provider: 'mock',
          model: 'mock',
          reasoningEffort: 'high',
          maxTokens: 10,
          timeoutMs: 1000,
        },
        checks: {
          chat: {
            surface: 'reply',
            language: 'zh-hk',
            register: 'colloquial',
            judge: 'gray',
          },
        },
        enable: ['chat'],
      }),
    )
    expect(ctx.langGate.catalog().options).toHaveLength(6)
  })

  it('rejects a default register the default language does not define', async () => {
    const ctx = new Context()
    onTestFinished(async () => {
      await ctx.fiber.dispose()
    })
    await mountAgentLoopTestDependencies(ctx)
    await mountAgentLoopTestHarness(ctx)
    await expect(
      ctx.plugin(
        OutputLanguageGate,
        base({ defaultLanguage: 'en', defaultRegister: 'formal' }),
      ),
    ).rejects.toThrow(/defaultRegister/)
  })
})

describe('load-time validation', () => {
  it('fails loud on a misconfigured Config', async () => {
    const ctx = new Context()
    onTestFinished(async () => {
      await ctx.fiber.dispose()
    })
    await mountAgentLoopTestDependencies(ctx)
    await mountAgentLoopTestHarness(ctx)
    await expect(
      ctx.plugin(OutputLanguageGate, base({ replyCorrectionsPerTurn: 0 })),
    ).rejects.toThrow()
    await expect(
      ctx.plugin(OutputLanguageGate, base({ defaultLanguage: 'zz' })),
    ).rejects.toThrow(/defaultLanguage/)
    await expect(
      ctx.plugin(OutputLanguageGate, base({ ignorePatterns: ['('] })),
    ).rejects.toThrow()
  })
})

describe('scope gating', () => {
  const ENGLISH_REPLY =
    'This reply documents the retry policy of the local model server and the fallback order when the primary provider fails.'

  async function replyCorrections(
    over: Record<string, unknown>,
    directory?: string,
  ): Promise<number> {
    const { ctx } = await harness(over)
    if (directory !== undefined) provideWorkingDirectoryFixture(ctx, directory)
    const adapter = new MockAdapter([textResponse(ENGLISH_REPLY)])
    ctx.llm.registerAdapter(['mock'], adapter)
    const agent = await ctx.agentLoop.create(
      brandString<SessionId>('scope-' + Math.random().toString(36).slice(2)),
      { provider: 'mock', model: 'mock' },
    )
    agent.followup(
      createUserMessage({
        content: [{ type: 'text', text: 'go' }],
        source: { kind: 'user' },
      }),
    )
    await idle(ctx, agent)
    return agent.session
      .snapshotEvents()
      .filter(
        event =>
          event.type === 'user/message' &&
          event.data.source.kind === 'output-language-gate' &&
          event.data.source.form === 'notice',
      ).length
  }

  it('polices only the configured provider, model, and workspace routes', async () => {
    const results = {
      provOther: await replyCorrections({
        scope: { providers: ['other'], models: [], workspaces: [] },
      }),
      provMock: await replyCorrections({
        scope: { providers: ['mock'], models: [], workspaces: [] },
      }),
      modOther: await replyCorrections({
        scope: { providers: [], models: ['other'], workspaces: [] },
      }),
      modMock: await replyCorrections({
        scope: { providers: [], models: ['mock'], workspaces: [] },
      }),
      wsOther: await replyCorrections(
        { scope: { providers: [], models: [], workspaces: ['Z:/nope/**'] } },
        'C:/work/project',
      ),
      wsAll: await replyCorrections(
        { scope: { providers: [], models: [], workspaces: ['**'] } },
        'C:/work/project',
      ),
    }
    expect(results).toEqual({
      provOther: 0,
      provMock: 1,
      modOther: 0,
      modMock: 1,
      wsOther: 0,
      wsAll: 1,
    })
  })
})

describe('selection clearing and execution edges', () => {
  it('clears a recorded selection back to inheritance', async () => {
    const { ctx, session } = await harness()
    ctx.langGate.setSelection({
      sessionId: session.id,
      language: 'zh-hk',
      register: 'colloquial',
    })
    expect(
      ctx.sessionProjections.getProjections(session, ['langGate']).values
        .langGate,
    ).toMatchObject({ language: 'zh-hk' })
    ctx.langGate.setSelection({
      sessionId: session.id,
      language: null,
      register: null,
    })
    expect(
      ctx.sessionProjections.getProjections(session, ['langGate']).values
        .langGate,
    ).toEqual({ enabled: null, language: null, register: null })
  })

  it('skips agent-less calls and calls without the checked field', async () => {
    const { ctx } = await harness({
      checks: {
        docs: { surface: 'write', language: 'en', paths: ['**/*.md'] },
        gh: {
          surface: 'command',
          language: 'en',
          tools: ['pwsh'],
          commandPattern:
            'gh\\s+pr\\s+create\\b[\\s\\S]*--body[=\\s]+"([^"]*)"',
        },
      },
      enable: ['docs', 'gh'],
    })
    const executed: string[] = []
    ctx.tools.register(
      defineContentToolFixture({
        name: 'write',
        description: 'write',
        parameters: {
          file_path: { type: 'string' },
          content: { type: 'string' },
        },
        async execute() {
          executed.push('write')
          return [{ type: 'text', text: 'written' }]
        },
      }),
    )
    ctx.tools.register(
      defineContentToolFixture({
        name: 'pwsh',
        description: 'pwsh',
        parameters: { command: { type: 'string' } },
        async execute() {
          executed.push('pwsh')
          return [{ type: 'text', text: 'ran' }]
        },
      }),
    )
    const chinese =
      '呢個檔案記錄咗本地模型伺服器嘅重試政策，以及主要供應商失敗時用嘅備用次序，唔使擔心。'
    const agentless = await ctx.tools.execute({
      calls: [
        {
          type: 'tool-call',
          id: brandString<ToolCallId>('c1'),
          name: 'write',
          arguments: JSON.stringify({
            file_path: 'tree/a.md',
            content: chinese,
          }),
        },
      ],
      signal: new AbortController().signal,
    })
    expect(agentless.results).toHaveLength(1)
    expect(executed).toContain('write')
    const agent = await ctx.agentLoop.create(
      brandString<SessionId>('edge-agent'),
      { provider: 'mock', model: 'mock' },
    )
    const missing = await ctx.tools.execute({
      calls: [
        {
          type: 'tool-call',
          id: brandString<ToolCallId>('c2'),
          name: 'pwsh',
          arguments: JSON.stringify({ cmd: 'gh pr create --body "x"' }),
        },
      ],
      signal: new AbortController().signal,
      agent,
    })
    expect(missing.results).toHaveLength(1)
    expect(executed).toContain('pwsh')
  })

  it('reports the effective selection for a bare /lang', async () => {
    const { ctx, session } = await harness()
    const agent = await agentFor(ctx, session)
    const signal = new AbortController().signal
    const status = await ctx.commands.execute(agent, '/lang', [], signal)
    expect(status?.result).toMatchObject({ kind: 'success' })
    expect((status?.result as { text: string }).text).toMatch(
      /^on zh-hk colloquial \(available: en, ja-en, zh-hk, zh-hk\+en\)$/,
    )
  })
})

describe('selection writes and stale profiles', () => {
  it('refuses a register the recorded language does not define and no-ops a same-value write', async () => {
    const { ctx, session } = await harness()
    expect(() =>
      ctx.langGate.setSelection({
        sessionId: session.id,
        language: 'en',
        register: 'formal',
      }),
    ).toThrow(/does not define register/)
    ctx.langGate.setSelection({
      sessionId: session.id,
      language: 'zh-hk',
      register: 'formal',
    })
    const before = session
      .snapshotEvents()
      .filter(event => event.type === 'lang-gate/selection').length
    ctx.langGate.setSelection({
      sessionId: session.id,
      language: 'zh-hk',
      register: 'formal',
    })
    expect(
      session
        .snapshotEvents()
        .filter(event => event.type === 'lang-gate/selection'),
    ).toHaveLength(before)
  })

  it('falls back to the deployment default when a recorded language disappears', async () => {
    const custom = {
      label: 'Custom',
      components: [{ script: 'latin' as const }],
      registers: {
        colloquial: { label: 'C', markers: ['x'] },
        formal: { label: 'F', markers: ['的'] },
      },
    }
    const ctx = new Context()
    onTestFinished(async () => {
      await ctx.fiber.dispose()
    })
    await mountAgentLoopTestDependencies(ctx)
    await mountAgentLoopTestHarness(ctx)
    const fiber = await ctx.plugin(
      OutputLanguageGate,
      base({ languages: { custom } }),
    )
    const adapter = new MockAdapter([
      textResponse(CHINESE_REPLY),
      textResponse(ENGLISH_REPLY_LONG),
    ])
    ctx.llm.registerAdapter(['mock'], adapter)
    const agent = await ctx.agentLoop.create(
      brandString<SessionId>('stale-session'),
      { provider: 'mock', model: 'mock' },
    )
    agent.followup(
      createUserMessage({
        content: [{ type: 'text', text: 'go' }],
        source: { kind: 'user' },
      }),
    )
    await idle(ctx, agent)
    expect(correctionsOf(agent)).toHaveLength(0)
    ctx.langGate.setSelection({
      sessionId: agent.session.id,
      language: 'custom',
      register: 'colloquial',
    })
    expect(ctx.langGate.resolve(agent.session).language).toBe('custom')
    await fiber.dispose()
    await ctx.plugin(OutputLanguageGate, base())
    expect(
      ctx.sessionProjections.getProjections(agent.session, ['langGate']).values.langGate,
    ).toMatchObject({ language: 'custom' })
    agent.followup(
      createUserMessage({
        content: [{ type: 'text', text: 'go' }],
        source: { kind: 'user' },
      }),
    )
    await idle(ctx, agent)
    const found = correctionsOf(agent)
    expect(found).toHaveLength(1)
    expect(found[0]).toContain('繁體中文（香港）口語')
  })
})

describe('built-in docs-en path negation', () => {
  it('keeps Chinese README files outside the English rule while README.md stays checked', async () => {
    const { ctx } = await harness({ enable: ['docs-en'] })
    const executed: string[] = []
    ctx.tools.register(
      defineContentToolFixture({
        name: 'write',
        description: 'write',
        parameters: {
          file_path: { type: 'string' },
          content: { type: 'string' },
        },
        async execute() {
          executed.push('write')
          return [{ type: 'text', text: 'written' }]
        },
      }),
    )
    ctx.llm.registerAdapter(
      ['mock'],
      new MockAdapter([textResponse(ENGLISH_REPLY_LONG)]),
    )
    const agent = await ctx.agentLoop.create(
      brandString<SessionId>('docs-negation'),
      { provider: 'mock', model: 'mock' },
    )
    const write = async (filePath: string, id: string): Promise<string> => {
      const result = await ctx.tools.execute({
        calls: [
          {
            type: 'tool-call',
            id: brandString<ToolCallId>(id),
            name: 'write',
            arguments: JSON.stringify({
              file_path: filePath,
              content: CHINESE_REPLY,
            }),
          },
        ],
        signal: new AbortController().signal,
        agent,
      })
      return JSON.stringify(result.results)
    }
    expect(await write('README.zh.md', 'dn1')).toContain('written')
    const rejected = await write('README.md', 'dn2')
    expect(rejected).toContain('language gate rejected')
    expect(rejected).toContain('LANG_GATE_REJECTED')
    expect(await write('docs/x.zh.md', 'dn3')).toContain('written')
    expect(executed).toHaveLength(2)
  })
})

describe('scope and review edges', () => {
  it('leaves a violating write alone when the agent route is out of scope', async () => {
    const { ctx } = await harness({
      checks: {
        docs: { surface: 'write', language: 'en', paths: ['**/*.md'] },
      },
      enable: ['docs'],
      scope: { providers: ['other'], models: [], workspaces: [] },
    })
    const executed: string[] = []
    ctx.tools.register(
      defineContentToolFixture({
        name: 'write',
        description: 'write',
        parameters: {
          file_path: { type: 'string' },
          content: { type: 'string' },
        },
        async execute() {
          executed.push('write')
          return [{ type: 'text', text: 'written' }]
        },
      }),
    )
    const adapter = new MockAdapter([
      textResponse('zh-hk reply with markers 嘅 喺 唔 咗 啲 here.'),
    ])
    ctx.llm.registerAdapter(['mock'], adapter)
    const agent = await ctx.agentLoop.create(
      brandString<SessionId>('scope-write'),
      { provider: 'mock', model: 'mock' },
    )
    const result = await ctx.tools.execute({
      calls: [
        {
          type: 'tool-call',
          id: brandString<ToolCallId>('cw'),
          name: 'write',
          arguments: JSON.stringify({
            file_path: 'tree/a.md',
            content:
              '呢個檔案記錄咗本地模型伺服器嘅重試政策，以及主要供應商失敗時用嘅備用次序，唔使擔心。',
          }),
        },
      ],
      signal: new AbortController().signal,
      agent,
    })
    expect(result.results).toHaveLength(1)
    expect(executed).toContain('write')
  })

  it('treats a missing working directory as outside every workspace scope', async () => {
    const { ctx } = await harness({
      scope: { providers: [], models: [], workspaces: ['**'] },
    })
    const adapter = new MockAdapter([
      textResponse(
        'This reply documents the retry policy of the local model server and the fallback order when the primary provider fails.',
      ),
    ])
    ctx.llm.registerAdapter(['mock'], adapter)
    const agent = await ctx.agentLoop.create(
      brandString<SessionId>('scope-ws'),
      { provider: 'mock', model: 'mock' },
    )
    agent.followup(
      createUserMessage({
        content: [{ type: 'text', text: 'go' }],
        source: { kind: 'user' },
      }),
    )
    await new Promise<void>((resolve) => {
      const dispose = ctx.on('agent/status', ({ agent: subject, status }) => {
        if (subject === agent && status === 'idle') {
          dispose()
          resolve()
        }
      })
    })
    expect(
      agent.session
        .snapshotEvents()
        .filter(
          event =>
            event.type === 'user/message' &&
            event.data.source.kind === 'output-language-gate',
        ),
    ).toHaveLength(0)
  })
})
