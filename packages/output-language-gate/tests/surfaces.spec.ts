/**
 * The write and command surfaces: a model-authored file or shell payload that breaks
 * its check is refused before the effect runs, and a compliant payload executes.
 */

import { describe, expect, it, onTestFinished } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { SessionEvent, SessionId } from '@deepseek-ai/dsh-session'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit'
import { defineContentToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import { DEFAULT_CLASSIFIER } from '../src/classify.ts'
import OutputLanguageGate from '../src/index.ts'
import { MockAdapter, textResponse, toolCallResponse } from '../../../core/agent-loop/tests/mock-adapter.ts'

const ENGLISH = 'This file documents the retry policy of the local model server and the fallback order used when the primary provider fails.'
const CHINESE = '呢個檔案記錄咗本地模型伺服器嘅重試政策，以及主要供應商失敗時用嘅備用次序，唔使擔心。'

async function harness(over: Record<string, unknown> = {}) {
  const ctx = new Context()
  await mountAgentLoopTestDependencies(ctx)
  await mountAgentLoopTestHarness(ctx)
  const executed: { name: string; args: unknown }[] = []
  ctx.tools.register(defineContentToolFixture({
    name: 'write', description: 'write', parameters: { file_path: { type: 'string' }, content: { type: 'string' } },
    async execute(args) { executed.push({ name: 'write', args }); return [{ type: 'text', text: 'written' }]
    },
  }))
  ctx.tools.register(defineContentToolFixture({
    name: 'pwsh', description: 'shell', parameters: { command: { type: 'string' } },
    async execute(args) { executed.push({ name: 'pwsh', args }); return [{ type: 'text', text: 'ran' }]
    },
  }))
  const gate = await ctx.plugin(OutputLanguageGate, {
    enabled: true, defaultLanguage: 'zh-hk', defaultRegister: 'colloquial', replyCorrectionsPerTurn: 1,
    enable: ['docs', 'gh'],
    checks: {
      docs: { surface: 'write', language: 'en', paths: ['**/*.md'] },
      gh: { surface: 'command', language: 'en', tools: ['pwsh'], commandPattern: String.raw`gh\s+(?:issue|pr)\s+(?:create|edit|comment)\b[\s\S]*?--body[=\s]+"([^"]*)"` },
    },
    languages: {}, scope: { providers: [], models: [], workspaces: [] }, classifier: { ...DEFAULT_CLASSIFIER },
    ignorePatterns: [],
    ...over,
  } as never)
  onTestFinished(async () => { await ctx.fiber.dispose() })
  return { ctx, gate, executed }
}

function waitForIdle(ctx: Context, agent: Agent): Promise<void> {
  return new Promise((resolve) => {
    const dispose = ctx.on('agent/status', ({ agent: subject, status }) => {
      if (subject === agent && status === 'idle') { dispose(); resolve() }
    })
  })
}

async function run(ctx: Context, script: ReturnType<typeof textResponse>[]) {
  const adapter = new MockAdapter(script)
  ctx.llm.registerAdapter(['mock'], adapter)
  const agent = await ctx.agentLoop.create(brandString<SessionId>(`s${Math.random().toString(36).slice(2)}`), { provider: 'mock', model: 'mock' })
  agent.followup(createUserMessage({ content: [{ type: 'text', text: 'go' }], source: { kind: 'user' } }))
  await waitForIdle(ctx, agent)
  return { agent, adapter }
}

function toolResultTexts(agent: Agent): string[] {
  return agent.session.snapshotEvents()
    .filter((event): event is SessionEvent<'tool/result'> => event.type === 'tool/result')
    .map(event => JSON.stringify(event.data))
}

describe('write surface', () => {
  it('refuses a matching path whose payload breaks the check', async () => {
    const { ctx, executed } = await harness()
    const { agent } = await run(ctx, [
      toolCallResponse('c1', 'write', { file_path: 'tree/a.md', content: CHINESE satisfies string }),
      textResponse('done'),
    ])
    expect(executed).toHaveLength(0)
    const results = toolResultTexts(agent)
    expect(results.some(text => text.includes('language gate rejected this call for check'))).toBe(true)
  })

  it('lets a compliant payload execute', async () => {
    const { ctx, executed } = await harness()
    const { agent } = await run(ctx, [
      toolCallResponse('c1', 'write', { file_path: 'tree/a.md', content: ENGLISH }),
      textResponse('done'),
    ])
    expect(executed).toHaveLength(1)
    expect(toolResultTexts(agent).some(text => text.includes('language gate rejected'))).toBe(false)
  })

  it('ignores paths the check does not select', async () => {
    const { ctx, executed } = await harness()
    await run(ctx, [
      toolCallResponse('c1', 'write', { file_path: 'src/a.ts', content: CHINESE }),
      textResponse('done'),
    ])
    expect(executed).toHaveLength(1)
  })
})

describe('command surface', () => {
  it('refuses a gh body whose payload breaks the check', async () => {
    const { ctx, executed } = await harness()
    const { agent } = await run(ctx, [
      toolCallResponse('c1', 'pwsh', { command: `gh pr create --body "${CHINESE}"` }),
      textResponse('done'),
    ])
    expect(executed).toHaveLength(0)
    expect(toolResultTexts(agent).some(text => text.includes('language gate rejected this call for check'))).toBe(true)
  })

  it('lets a compliant gh body execute', async () => {
    const { ctx, executed } = await harness()
    await run(ctx, [
      toolCallResponse('c1', 'pwsh', { command: `gh pr create --body "${ENGLISH}"` }),
      textResponse('done'),
    ])
    expect(executed).toHaveLength(1)
  })

  it('ignores commands the pattern does not match', async () => {
    const { ctx, executed } = await harness()
    await run(ctx, [
      toolCallResponse('c1', 'pwsh', { command: `git commit -m "${CHINESE}"` }),
      textResponse('done'),
    ])
    expect(executed).toHaveLength(1)
  })
})
