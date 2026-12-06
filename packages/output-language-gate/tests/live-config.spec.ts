/**
 * Live configuration edits: `enable` and the `scope` lists are volatile, so every
 * decision reads the committed value instead of a load-time snapshot. An enable
 * edit recompiles the check list leniently — unknown and duplicated ids are
 * skipped with a warning while the rest keeps running — and the catalog lists
 * every check id the deployment can enable.
 */

import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { SessionEvent, SessionId } from '@deepseek-ai/dsh-session'
import { createVolatile, updateVolatile } from '@deepseek-ai/cosmokit'
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness, provideWorkingDirectoryFixture } from '@deepseek-ai/dsh-agent-loop-testkit'
import { defineContentToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import { DEFAULT_CLASSIFIER } from '../src/classify.ts'
import OutputLanguageGate, { type Config } from '../src/index.ts'
import { MockAdapter, textResponse, toolCallResponse } from '../../../core/agent-loop/tests/mock-adapter.ts'

const ENGLISH = 'This reply documents the retry policy of the local model server and the fallback order when the primary provider fails.'
const CHINESE = '呢個檔案記錄咗本地模型伺服器嘅重試政策，以及主要供應商失敗時用嘅備用次序，唔使擔心。'

const BASE = {
  enabled: true, defaultLanguage: 'zh-hk', defaultRegister: 'colloquial', replyCorrectionsPerTurn: 1,
  enable: ['chat'], checks: {}, languages: {},
  scope: { providers: [], models: [], workspaces: [] }, classifier: { ...DEFAULT_CLASSIFIER }, ignorePatterns: [],
} as const

let sessionCount = 0

async function harness(script: ConstructorParameters<typeof MockAdapter>[0] = [], over: Record<string, unknown> = {}, directory?: string) {
  const ctx = new Context()
  onTestFinished(async () => { await ctx.fiber.dispose() })
  await mountAgentLoopTestDependencies(ctx)
  if (directory !== undefined) provideWorkingDirectoryFixture(ctx, directory)
  const fiber = await ctx.plugin(OutputLanguageGate, { ...BASE, ...over } as never)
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
  const agent = await ctx.agentLoop.create(brandString<SessionId>(`live-${sessionCount++}`), { provider: 'mock', model: 'mock' })
  await followUp(ctx, agent)
  return agent
}

async function followUp(ctx: Context, agent: Agent): Promise<void> {
  agent.followup(createUserMessage({ content: [{ type: 'text', text: 'go' }], source: { kind: 'user' } }))
  await idle(ctx, agent)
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

function toolResults(agent: Agent): string {
  return JSON.stringify(agent.session.snapshotEvents()
    .filter((event): event is SessionEvent<'tool/result'> => event.type === 'tool/result')
    .map(event => event.data))
}

function registerWrite(ctx: Context): void {
  ctx.tools.register(defineContentToolFixture({
    name: 'write', description: 'write', parameters: { file_path: { type: 'string' }, content: { type: 'string' } },
    async execute() { return [{ type: 'text', text: 'written' }] },
  }))
}

function setEnable(config: Config, enable: string[]): void {
  updateVolatile(config.enable, createVolatile(enable))
}

function setScope(config: Config, scope: { providers?: string[]; models?: string[]; workspaces?: string[] }): void {
  if (scope.providers !== undefined) updateVolatile(config.scope.providers, createVolatile(scope.providers))
  if (scope.models !== undefined) updateVolatile(config.scope.models, createVolatile(scope.models))
  if (scope.workspaces !== undefined) updateVolatile(config.scope.workspaces, createVolatile(scope.workspaces))
}

describe('catalog checks', () => {
  it('lists built-in ids followed by configured ids, deduplicated', async () => {
    const { ctx } = await harness([], {
      enable: ['chat', 'docs'],
      checks: {
        docs: { surface: 'write', language: 'en', paths: ['**/*.md'] },
        chat: { surface: 'reply', language: 'zh-hk', register: 'colloquial' },
      },
    })
    expect(ctx.langGate.catalog().checks).toEqual(['chat', 'docs-en', 'docs-zh', 'gh-issue-pr', 'docs'])
  })
})

describe('live enable edits', () => {
  it('stops correcting once the reply check leaves the enable list', async () => {
    const { ctx, config } = await harness([textResponse(ENGLISH), textResponse(CHINESE), textResponse(ENGLISH)])
    const first = await turn(ctx)
    expect(corrections(first)).toHaveLength(1)
    setEnable(config, [])
    const second = await turn(ctx)
    expect(corrections(second)).toHaveLength(0)
  })

  it('applies a live-added built-in check to the next tool decision', async () => {
    const { ctx, config } = await harness([
      toolCallResponse('c1', 'write', { file_path: 'tree/a.md', content: CHINESE }),
      textResponse('done'),
      toolCallResponse('c2', 'write', { file_path: 'tree/a.md', content: CHINESE }),
      textResponse('done'),
    ])
    registerWrite(ctx)
    const agent = await turn(ctx)
    expect(toolResults(agent)).toContain('written')
    expect(toolResults(agent)).not.toContain('language gate rejected')
    setEnable(config, ['chat', 'docs-en'])
    await followUp(ctx, agent)
    expect(toolResults(agent)).toContain('language gate rejected')
  })

  it('removes and re-adds a configured check', async () => {
    const { ctx, config } = await harness([
      toolCallResponse('c1', 'write', { file_path: 'tree/a.md', content: CHINESE }),
      textResponse('done'),
      toolCallResponse('c2', 'write', { file_path: 'tree/a.md', content: CHINESE }),
      textResponse('done'),
      toolCallResponse('c3', 'write', { file_path: 'tree/a.md', content: CHINESE }),
      textResponse('done'),
    ], {
      enable: ['chat', 'docs'],
      checks: { docs: { surface: 'write', language: 'en', paths: ['**/*.md'] } },
    })
    registerWrite(ctx)
    const agent = await turn(ctx)
    expect(toolResults(agent)).toContain('language gate rejected')
    setEnable(config, ['chat'])
    await followUp(ctx, agent)
    expect(toolResults(agent)).toContain('written')
    setEnable(config, ['chat', 'docs'])
    await followUp(ctx, agent)
    expect(toolResults(agent)).toContain('language gate rejected')
  })

  it('warns once per skipped id when a live enable edit carries unknown or duplicated ids', async () => {
    const { ctx, config } = await harness([textResponse(ENGLISH), textResponse(CHINESE), textResponse(ENGLISH)])
    const warn = vi.spyOn(ctx.logger, 'warn').mockImplementation(() => {})
    setEnable(config, ['nope', 'chat', 'chat'])
    const first = await turn(ctx)
    expect(corrections(first)).toHaveLength(1)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('unknown check id "nope"'))
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('enabled more than once'))
    const second = await turn(ctx)
    expect(corrections(second)).toHaveLength(1)
    expect(warn.mock.calls.filter(call => String(call[0]).includes('nope'))).toHaveLength(1)
  })
})

describe('live scope edits', () => {
  it('admits a session once its provider enters the live provider list', async () => {
    const { ctx, config } = await harness(
      [textResponse(ENGLISH), textResponse(ENGLISH), textResponse(CHINESE)],
      { scope: { providers: ['other*'], models: [], workspaces: [] } },
    )
    const first = await turn(ctx)
    expect(corrections(first)).toHaveLength(0)
    setScope(config, { providers: ['mock'] })
    const second = await turn(ctx)
    expect(corrections(second)).toHaveLength(1)
  })

  it('admits a session once its model enters the live model list', async () => {
    const { ctx, config } = await harness(
      [textResponse(ENGLISH), textResponse(ENGLISH), textResponse(CHINESE)],
      { scope: { providers: [], models: ['other*'], workspaces: [] } },
    )
    const first = await turn(ctx)
    expect(corrections(first)).toHaveLength(0)
    setScope(config, { models: ['mock'] })
    const second = await turn(ctx)
    expect(corrections(second)).toHaveLength(1)
  })

  it('admits a session once its directory enters the live workspace list', async () => {
    const { ctx, config } = await harness(
      [textResponse(ENGLISH), textResponse(ENGLISH), textResponse(CHINESE)],
      { scope: { providers: [], models: [], workspaces: ['Z:/outside/**'] } },
      'C:/work/project',
    )
    const first = await turn(ctx)
    expect(corrections(first)).toHaveLength(0)
    setScope(config, { workspaces: ['C:/work/**'] })
    const second = await turn(ctx)
    expect(corrections(second)).toHaveLength(1)
  })
})
