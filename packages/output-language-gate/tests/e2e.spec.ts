/**
 * REAL-composition boot: a test-only cordis.yml delivers the gate through the Loader as
 * a profile row (the shim row delegates to the source-plane service the same way a
 * profile's resolver reaches the built package), and the composition is asserted on
 * model-visible output: an off-language reply is corrected in-turn, the projection key
 * exists, `/lang` answers, and a parented native execution is policed through the executor.
 */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, it, onTestFinished } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import Include from '@deepseek-ai/cordis-plugin-include'
import type { PatchOptions } from '@deepseek-ai/cordis-plugin-include'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { createUserMessage, type ToolCallId } from '@deepseek-ai/dsh-llm'
import type { ToolExecutionToken } from '@deepseek-ai/dsh-tools'
import { defineContentToolFixture, executeToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import type { SessionEvent, SessionId } from '@deepseek-ai/dsh-session'
import CommandRuntime from '@deepseek-ai/dsh-commands'
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit'
import { DEFAULT_CLASSIFIER } from '../src/classify.ts'
import OutputLanguageGate from '../src/index.ts'
import { MockAdapter, textResponse } from '../../../core/agent-loop/tests/mock-adapter.ts'

const ENGLISH_REPLY = 'The retry policy of the local model server is documented in the runbook.'
const CHINESE_REPLY = '本地模型伺服器嘅重試政策已經寫咗入 runbook，唔使再查。'
const GH_BODY_ZH = '呢個 pull request 記錄咗本地模型伺服器嘅重試政策，以及主要供應商失敗時用嘅備用次序。'
const GH_BODY_EN = 'This pull request documents the retry policy of the local model server and the fallback order used when the primary provider fails.'

function waitForIdle(ctx: Context, agent: Agent): Promise<void> {
  return new Promise((resolve) => {
    const dispose = ctx.on('agent/status', ({ agent: subject, status }) => {
      if (subject === agent && status === 'idle') { dispose(); resolve() }
    })
  })
}

it('boots through the Loader and gates model-visible output', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-lang-gate-'))
  writeFileSync(join(dir, 'cordis.yml'), '[]\n')
  writeFileSync(join(dir, 'lang-gate.mjs'), [
    "export const name = 'lang-gate-shim'",
    'export function apply(ctx, config) { return globalThis.__mountLangGate(ctx, config) }',
  ].join('\n'))
  const globals = globalThis as { __mountLangGate?: (ctx: Context, config: unknown) => unknown }
  globals.__mountLangGate = (ctx, config) => ctx.plugin(OutputLanguageGate, config as never)
  const ctx = new Context()
  onTestFinished(async () => { rmSync(dir, { recursive: true, force: true }); await ctx.fiber.dispose() })
  await mountAgentLoopTestDependencies(ctx)
  await mountAgentLoopTestHarness(ctx)
  await ctx.plugin(CommandRuntime)
  await ctx.plugin(Loader)
  ctx.loader.builtins.include = Include
  const patches: PatchOptions[] = [{
    insert: [{
      id: 'lang-gate',
      name: pathToFileURL(join(dir, 'lang-gate.mjs')).href,
      config: {
        enabled: true, defaultLanguage: 'zh-hk', defaultRegister: 'colloquial', replyCorrectionsPerTurn: 1,
        enable: ['chat'], checks: {}, languages: {},
        scope: { providers: [], models: [], workspaces: [] }, classifier: { ...DEFAULT_CLASSIFIER }, ignorePatterns: [],
      },
    }],
  }]
  await ctx.loader.create({
    name: 'cordis:include',
    config: { path: pathToFileURL(join(dir, 'cordis.yml')).href, patches: structuredClone(patches) },
  })
  await ctx.loader.await()
  expect(ctx.langGate).toBeDefined()
  expect(ctx.langGate.catalog().options).toHaveLength(6)
  const adapter = new MockAdapter([textResponse(ENGLISH_REPLY), textResponse(CHINESE_REPLY)])
  ctx.llm.registerAdapter(['mock'], adapter)
  const agent = await ctx.agentLoop.create(brandString<SessionId>('e2e-lang'), { provider: 'mock', model: 'mock' })
  agent.followup(createUserMessage({ content: [{ type: 'text', text: 'go' }], source: { kind: 'user' } }))
  await waitForIdle(ctx, agent)
  const corrections = agent.session.snapshotEvents()
    .filter(
      (event): event is SessionEvent<'user/message'> =>
        event.type === 'user/message' &&
        event.data.source.kind === 'output-language-gate' &&
        event.data.source.form === 'notice',
    )
    .map(event => event.data.content.map(block => (block.type === 'text' ? block.text : '')).join(''))
  expect(corrections.length).toBeGreaterThan(0)
  expect(JSON.stringify(corrections)).toContain('not written in the required language')
  expect(ctx.sessionProjections.getProjections(agent.session, ['langGate']).values.langGate).toBeDefined()
  const listed = await ctx.commands.execute(agent, '/lang', [], new AbortController().signal)
  expect(listed?.result).toMatchObject({ kind: 'success' })
})

it('polices a parented native execution through the executor', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-lang-gate-parented-'))
  writeFileSync(join(dir, 'cordis.yml'), '[]\n')
  writeFileSync(join(dir, 'lang-gate.mjs'), [
    "export const name = 'lang-gate-shim'",
    'export function apply(ctx, config) { return globalThis.__mountLangGate(ctx, config) }',
  ].join('\n'))
  const globals = globalThis as { __mountLangGate?: (ctx: Context, config: unknown) => unknown }
  globals.__mountLangGate = (ctx, config) => ctx.plugin(OutputLanguageGate, config as never)
  const ctx = new Context()
  onTestFinished(async () => { rmSync(dir, { recursive: true, force: true }); await ctx.fiber.dispose() })
  await mountAgentLoopTestDependencies(ctx)
  await mountAgentLoopTestHarness(ctx)
  await ctx.plugin(CommandRuntime)
  await ctx.plugin(Loader)
  ctx.loader.builtins.include = Include
  const patches: PatchOptions[] = [{
    insert: [{
      id: 'lang-gate',
      name: pathToFileURL(join(dir, 'lang-gate.mjs')).href,
      config: {
        enabled: true, defaultLanguage: 'zh-hk', defaultRegister: 'colloquial', replyCorrectionsPerTurn: 1,
        enable: ['gh-issue-pr'], checks: {}, languages: {},
        scope: { providers: [], models: [], workspaces: [] }, classifier: { ...DEFAULT_CLASSIFIER }, ignorePatterns: [],
      },
    }],
  }]
  await ctx.loader.create({
    name: 'cordis:include',
    config: { path: pathToFileURL(join(dir, 'cordis.yml')).href, patches: structuredClone(patches) },
  })
  await ctx.loader.await()
  const executed: string[] = []
  ctx.tools.register(defineContentToolFixture({
    name: 'pwsh', description: 'shell', parameters: { command: { type: 'string' } },
    async execute(args) { executed.push(JSON.stringify(args)); return [{ type: 'text', text: 'ran' }] },
  }))
  const agent = await ctx.agentLoop.create(brandString<SessionId>('e2e-parented'), { provider: 'mock', model: 'mock' })
  const parent = Symbol('ptc-dispatch') as ToolExecutionToken
  const signal = new AbortController().signal
  const denied = await executeToolFixture(ctx, {
    callId: brandString<ToolCallId>('parented-gh'), name: 'pwsh', agent,
    parent: { token: parent, host: undefined }, signal,
    arguments: { command: `gh pr create --body "${GH_BODY_ZH}"` },
  })
  expect(denied.isError).toBe(true)
  expect(JSON.stringify(denied.content)).toContain('language gate rejected this call for check')
  expect(denied.error?.info).toMatchObject({ name: 'LANG_GATE', code: 'LANG_GATE_REJECTED' })
  expect(executed).toHaveLength(0)
  const allowed = await executeToolFixture(ctx, {
    callId: brandString<ToolCallId>('parented-gh-ok'), name: 'pwsh', agent,
    parent: { token: parent, host: undefined }, signal,
    arguments: { command: `gh pr create --body "${GH_BODY_EN}"` },
  })
  expect(allowed.isError).toBe(false)
  expect(executed).toHaveLength(1)
})
