import { describe, expect, it, onTestFinished } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { SessionId } from '@deepseek-ai/dsh-session'
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit'
import { DEFAULT_CLASSIFIER } from '../src/classify.ts'
import OutputLanguageGate, { type Config } from '../src/index.ts'
import type { ScopeEntry } from '../src/types.ts'
import { defineContentToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import { MockAdapter, textResponse, toolCallResponse } from '../../../core/agent-loop/tests/mock-adapter.ts'

const ENGLISH = 'This reply documents the retry policy of the local model server and the fallback order when the primary provider fails.'
const CHINESE = '呢個檔案記錄咗本地模型伺服器嘅重試政策，以及主要供應商失敗時用嘅備用次序，唔使擔心。'

const BASE = {
  enabled: true,
  defaultLanguage: 'zh-hk',
  defaultRegister: 'colloquial',
  replyCorrectionsPerTurn: 1,
  enable: ['chat'],
  checks: {},
  languages: {},
  scope: { providers: [], models: [], workspaces: [], entries: [] },
  classifier: { ...DEFAULT_CLASSIFIER },
  ignorePatterns: [],
} as const

let sessionCount = 0

async function harness(script: ConstructorParameters<typeof MockAdapter>[0] = [], over: Record<string, unknown> = {}) {
  const ctx = new Context()
  onTestFinished(async () => {
    await ctx.fiber.dispose()
  })
  await mountAgentLoopTestDependencies(ctx)
  const fiber = await ctx.plugin(OutputLanguageGate, {
    ...BASE,
    ...over,
  } as never)
  await mountAgentLoopTestHarness(ctx)
  const adapter = new MockAdapter(script)
  ctx.llm.registerAdapter(['mock'], adapter)
  return { ctx, config: fiber.effectiveConfig as Config, adapter, fiber }
}

async function waitForIdle(ctx: Context, agent: Agent): Promise<void> {
  await new Promise<void>((resolve) => {
    const dispose = ctx.on('agent/status', ({ agent: subject, status }) => {
      if (subject === agent && status === 'idle') {
        dispose()
        resolve()
      }
    })
  })
}

async function turn(ctx: Context, text = 'go'): Promise<Agent> {
  const agent = await ctx.agentLoop.create(
    brandString<SessionId>(`inject-${sessionCount++}`),
    { provider: 'mock', model: 'mock' },
  )
  agent.followup(createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } }))
  await waitForIdle(ctx, agent)
  return agent
}

function gateMessages(agent: Agent): { directives: string[]; corrections: string[] } {
  const directives: string[] = []
  const corrections: string[] = []
  for (const event of agent.session.snapshotEvents()) {
    if (event.type !== 'user/message') continue
    if (event.data.source.kind !== 'output-language-gate') continue
    const text = event.data.content.map(block => (block.type === 'text' ? block.text : '')).join('')
    if (event.data.source.form === 'instructions') directives.push(text)
    if (event.data.source.form === 'notice') corrections.push(text)
  }
  return { directives, corrections }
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

const DIRECTIVE = 'Reply in 繁體中文（香港）口語. Code, identifiers, paths, commands, and quoted output stay as-is. Keep numbers, units, sizes, versions, and measurements in Arabic numerals (for example 4096, 39.2 s, 512000). Think and reason in English; only the answer to the user follows the required language.'
const ZH_HK_LABEL = DIRECTIVE.slice('Reply in '.length, DIRECTIVE.indexOf('. Code,'))
const ZH_HK_KEY = `${ZH_HK_LABEL}|colloquial|${DIRECTIVE}`
const PRIMARY_DIRECTIVE = `Reply mainly in ${ZH_HK_LABEL}; English words and technical terms are welcome. Code, identifiers, paths, commands, and quoted output stay as-is. Keep numbers, units, sizes, versions, and measurements in Arabic numerals (for example 4096, 39.2 s, 512000). Think and reason in English; only the answer to the user follows the required language.`
const EN_DIRECTIVE = 'Reply in English. Code, identifiers, paths, commands, and quoted output stay as-is. Keep numbers, units, sizes, versions, and measurements in Arabic numerals (for example 4096, 39.2 s, 512000). Think and reason in English; only the answer to the user follows the required language.'

describe('reply injections', () => {
  it('directs the language once per Session and corrects at most once per turn', async () => {
    const { ctx } = await harness([textResponse(ENGLISH), textResponse(CHINESE), textResponse(CHINESE)])
    const agent = await turn(ctx)
    const first = gateMessages(agent)
    expect(first.directives).toEqual([DIRECTIVE])
    expect(first.corrections).toHaveLength(1)
    expect(first.corrections[0]).toContain('not written in the required language: 繁體中文（香港）口語')
    agent.followup(createUserMessage({ content: [{ type: 'text', text: 'again' }], source: { kind: 'user' } }))
    await waitForIdle(ctx, agent)
    const second = gateMessages(agent)
    expect(second.directives).toHaveLength(1)
    expect(second.corrections).toHaveLength(1)
  })

  it('injects at most one correction per turn regardless of the budget', async () => {
    const { ctx } = await harness([textResponse(ENGLISH), textResponse(ENGLISH), textResponse(CHINESE)], {
      replyCorrectionsPerTurn: 2,
    })
    const agent = await turn(ctx)
    const found = gateMessages(agent)
    expect(found.corrections).toHaveLength(1)
    expect(found.directives).toEqual([DIRECTIVE])
  })

  it('carries no directive or correction out of scope without a selection', async () => {
    const { ctx } = await harness([textResponse(ENGLISH), textResponse(CHINESE)], {
      scope: { providers: ['other*'], models: [], workspaces: [], entries: [] },
    })
    const agent = await turn(ctx)
    expect(gateMessages(agent)).toEqual({ directives: [], corrections: [] })
  })

  it('carries no directive or correction when the deployment switch is off', async () => {
    const { ctx } = await harness([textResponse(ENGLISH), textResponse(CHINESE)], { enabled: false })
    const agent = await turn(ctx)
    expect(gateMessages(agent)).toEqual({ directives: [], corrections: [] })
  })

  it('corrects from the pre-step path when the turn continues through a tool call', async () => {
    const { ctx } = await harness([
      toolCallResponse('c1', 'write', { file_path: 'tree/a.md', content: CHINESE }, ENGLISH),
      textResponse(CHINESE),
    ])
    registerWrite(ctx)
    const agent = await turn(ctx)
    const found = gateMessages(agent)
    expect(found.directives).toEqual([DIRECTIVE])
    expect(found.corrections).toHaveLength(1)
  })

  it('states the effective entry language in the directive', async () => {
    const entries: ScopeEntry[] = [{ provider: 'mock', model: 'mock', language: 'en' }]
    const { ctx } = await harness([textResponse(CHINESE), textResponse(CHINESE)], {
      scope: { providers: [], models: [], workspaces: [], entries },
    })
    const agent = await turn(ctx)
    const found = gateMessages(agent)
    expect(found.directives).toEqual([EN_DIRECTIVE])
    expect(found.corrections).toHaveLength(1)
    expect(found.corrections[0]).toContain('English')
  })

  it('names the primary language when the profile requires a dominant script', async () => {
    const entries: ScopeEntry[] = [{ provider: 'mock', model: 'mock', language: 'zh-hk+en' }]
    const { ctx } = await harness([textResponse(ENGLISH), textResponse(CHINESE)], {
      scope: { providers: [], models: [], workspaces: [], entries },
    })
    const agent = await turn(ctx)
    const found = gateMessages(agent)
    expect(found.directives).toEqual([PRIMARY_DIRECTIVE])
    expect(found.corrections).toHaveLength(1)
    expect(found.corrections[0]).toContain(
      `Rewrite the complete answer mainly in ${ZH_HK_LABEL}; English words and technical terms are welcome.`,
    )
  })
  it('drops the register suffix from the primary language when the register is any', async () => {
    const entries: ScopeEntry[] = [
      { provider: 'mock', model: 'mock', language: 'zh-hk+en', register: 'any' },
    ]
    const { ctx } = await harness([textResponse(CHINESE)], {
      scope: { providers: [], models: [], workspaces: [], entries },
    })
    const agent = await turn(ctx)
    expect(gateMessages(agent).directives).toEqual([
      `Reply mainly in ${ZH_HK_LABEL.slice(0, -2)}; English words and technical terms are welcome. Code, identifiers, paths, commands, and quoted output stay as-is. Keep numbers, units, sizes, versions, and measurements in Arabic numerals (for example 4096, 39.2 s, 512000). Think and reason in English; only the answer to the user follows the required language.`,
    ])
  })

  it('directs once per Session while the language need stays unchanged', async () => {
    const { ctx } = await harness([textResponse(CHINESE), textResponse(CHINESE), textResponse(CHINESE)])
    const agent = await turn(ctx)
    expect(gateMessages(agent).directives).toEqual([DIRECTIVE])
    agent.followup(createUserMessage({ content: [{ type: 'text', text: 'again' }], source: { kind: 'user' } }))
    await waitForIdle(ctx, agent)
    expect(gateMessages(agent).directives).toEqual([DIRECTIVE])
    agent.followup(createUserMessage({ content: [{ type: 'text', text: 'again' }], source: { kind: 'user' } }))
    await waitForIdle(ctx, agent)
    expect(gateMessages(agent).directives).toEqual([DIRECTIVE])
  })

  it('re-directs with the new language when the selection changes', async () => {
    const { ctx } = await harness([textResponse(CHINESE), textResponse(ENGLISH)])
    const agent = await turn(ctx)
    expect(gateMessages(agent).directives).toEqual([DIRECTIVE])
    ctx.langGate.setSelection({ sessionId: agent.session.id, language: 'en', register: 'any' })
    agent.followup(createUserMessage({ content: [{ type: 'text', text: 'again' }], source: { kind: 'user' } }))
    await waitForIdle(ctx, agent)
    const found = gateMessages(agent)
    expect(found.directives).toEqual([DIRECTIVE, EN_DIRECTIVE])
    expect(found.corrections).toHaveLength(0)
  })

  it('carries no directive after a correction while the need stays unchanged', async () => {
    const { ctx } = await harness([
      textResponse(ENGLISH), textResponse(CHINESE),
      textResponse(CHINESE),
      textResponse(CHINESE),
    ])
    const agent = await turn(ctx)
    let found = gateMessages(agent)
    expect(found.directives).toEqual([DIRECTIVE])
    expect(found.corrections).toHaveLength(1)
    agent.followup(createUserMessage({ content: [{ type: 'text', text: 'again' }], source: { kind: 'user' } }))
    await waitForIdle(ctx, agent)
    found = gateMessages(agent)
    expect(found.directives).toEqual([DIRECTIVE])
    expect(found.corrections).toHaveLength(1)
    agent.followup(createUserMessage({ content: [{ type: 'text', text: 'again' }], source: { kind: 'user' } }))
    await waitForIdle(ctx, agent)
    expect(gateMessages(agent).directives).toEqual([DIRECTIVE])
  })

  it('keeps the directive record when the Session object is rebuilt under the same id', async () => {
    const { ctx } = await harness([textResponse(CHINESE), textResponse(CHINESE)])
    const sessionId = brandString<SessionId>('rehydrate-1')
    const first = await ctx.agents.create({
      sessionId,
      agentOptions: { provider: 'mock', model: 'mock' },
    })
    first.agent.followup(createUserMessage({ content: [{ type: 'text', text: 'go' }], source: { kind: 'user' } }))
    await waitForIdle(ctx, first.agent)
    expect(gateMessages(first.agent).directives).toEqual([DIRECTIVE])
    await first.dispose()
    const second = await ctx.agents.create({
      sessionId,
      agentOptions: { provider: 'mock', model: 'mock' },
    })
    second.agent.followup(createUserMessage({ content: [{ type: 'text', text: 'again' }], source: { kind: 'user' } }))
    await waitForIdle(ctx, second.agent)
    expect(gateMessages(second.agent).directives).toEqual([])
  })

  it('re-directs with the new language when a rebuilt Session changes its selection', async () => {
    const { ctx } = await harness([textResponse(CHINESE), textResponse(ENGLISH)])
    const sessionId = brandString<SessionId>('rehydrate-2')
    const first = await ctx.agents.create({
      sessionId,
      agentOptions: { provider: 'mock', model: 'mock' },
    })
    first.agent.followup(createUserMessage({ content: [{ type: 'text', text: 'go' }], source: { kind: 'user' } }))
    await waitForIdle(ctx, first.agent)
    expect(gateMessages(first.agent).directives).toEqual([DIRECTIVE])
    await first.dispose()
    const second = await ctx.agents.create({
      sessionId,
      agentOptions: { provider: 'mock', model: 'mock' },
    })
    ctx.langGate.setSelection({ sessionId, language: 'en', register: 'any' })
    second.agent.followup(createUserMessage({ content: [{ type: 'text', text: 'again' }], source: { kind: 'user' } }))
    await waitForIdle(ctx, second.agent)
    expect(gateMessages(second.agent).directives).toEqual([EN_DIRECTIVE])
  })

  it('does not re-direct after a host restart with the same session log', async () => {
    const { ctx, fiber } = await harness([textResponse(CHINESE), textResponse(CHINESE)])
    const agent = await turn(ctx)
    expect(gateMessages(agent).directives).toEqual([DIRECTIVE])
    await fiber.dispose()
    await ctx.plugin(OutputLanguageGate, { ...BASE } as never)
    agent.followup(createUserMessage({ content: [{ type: 'text', text: 'again' }], source: { kind: 'user' } }))
    await waitForIdle(ctx, agent)
    expect(gateMessages(agent).directives).toEqual([DIRECTIVE])
  })

  it('re-directs with the new language after a host restart and records the new key', async () => {
    const { ctx, fiber } = await harness([textResponse(CHINESE), textResponse(ENGLISH)])
    const agent = await turn(ctx)
    expect(gateMessages(agent).directives).toEqual([DIRECTIVE])
    await fiber.dispose()
    await ctx.plugin(OutputLanguageGate, { ...BASE } as never)
    ctx.langGate.setSelection({ sessionId: agent.session.id, language: 'en', register: 'any' })
    agent.followup(createUserMessage({ content: [{ type: 'text', text: 'again' }], source: { kind: 'user' } }))
    await waitForIdle(ctx, agent)
    expect(gateMessages(agent).directives).toEqual([DIRECTIVE, EN_DIRECTIVE])
    const keys = agent.session.snapshotEvents()
      .filter(event => event.type === 'lang-gate/directive')
      .map(event => event.data.key)
    expect(keys).toEqual([ZH_HK_KEY, `English|any|${EN_DIRECTIVE}`])
  })

  it('directs once and records the key for a Session whose log carries no record', async () => {
    const { ctx, fiber } = await harness([textResponse(CHINESE), textResponse(CHINESE)], { enable: [] })
    const agent = await turn(ctx)
    expect(gateMessages(agent).directives).toEqual([])
    await fiber.dispose()
    await ctx.plugin(OutputLanguageGate, { ...BASE } as never)
    agent.followup(createUserMessage({ content: [{ type: 'text', text: 'again' }], source: { kind: 'user' } }))
    await waitForIdle(ctx, agent)
    expect(gateMessages(agent).directives).toEqual([DIRECTIVE])
    const keys = agent.session.snapshotEvents()
      .filter(event => event.type === 'lang-gate/directive')
      .map(event => event.data.key)
    expect(keys).toEqual([ZH_HK_KEY])
  })

  it('carries no directive when no reply check is enabled', async () => {
    const { ctx } = await harness([textResponse(CHINESE)], { enable: [] })
    const agent = await turn(ctx)
    expect(gateMessages(agent)).toEqual({ directives: [], corrections: [] })
  })
})
