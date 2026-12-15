import { describe, expect, it, onTestFinished } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { Session, SessionId } from '@deepseek-ai/dsh-session'
import {
  createLiveSession,
  mountAgentLoopTestDependencies,
  mountAgentLoopTestHarness,
} from '@deepseek-ai/dsh-agent-loop-testkit'
import { DEFAULT_CLASSIFIER } from '../src/classify.ts'
import OutputLanguageGate from '../src/index.ts'
import { MockAdapter, textResponse } from '../../../core/agent-loop/tests/mock-adapter.ts'

// The section texts are model-visible contract; they are pinned verbatim here.
const SECTION_ZH = 'Think and reason in English; only the answer to the user follows the required language. Write every user-facing answer in 繁體中文（香港）口語. Code, identifiers, file paths, commands, and quoted output stay as-is. Keep numbers, units, sizes, versions, and measurements in Arabic numerals (for example 4096, 39.2 s, 512000).'
const SECTION_EN = 'Think and reason in English; only the answer to the user follows the required language. Write every user-facing answer in English. Code, identifiers, file paths, commands, and quoted output stay as-is. Keep numbers, units, sizes, versions, and measurements in Arabic numerals (for example 4096, 39.2 s, 512000).'
const ANSWER_PREFIX = 'Write every user-facing answer in '
const ZH_HK_LABEL = SECTION_ZH.slice(
  SECTION_ZH.indexOf(ANSWER_PREFIX) + ANSWER_PREFIX.length,
  SECTION_ZH.indexOf('. Code,'),
)
const SECTION_PRIMARY =
  'Think and reason in English; only the answer to the user follows the required language. ' +
  `Write every user-facing answer mainly in ${ZH_HK_LABEL}; English words and technical terms are welcome. ` +
  'Code, identifiers, file paths, commands, and quoted output stay as-is. Keep numbers, units, sizes, versions, and measurements in Arabic numerals (for example 4096, 39.2 s, 512000).'
const RETIREMENT = 'The output-language reply instructions no longer apply.'
const SECTION_NAME = 'output-language-gate'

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

async function harness(over: Record<string, unknown> = {}) {
  const ctx = new Context()
  onTestFinished(async () => {
    await ctx.fiber.dispose()
  })
  await mountAgentLoopTestDependencies(ctx)
  const fiber = await ctx.plugin(OutputLanguageGate, { ...BASE, ...over } as never)
  await mountAgentLoopTestHarness(ctx)
  ctx.llm.registerAdapter(['mock'], new MockAdapter([textResponse('Short English reply body for the gate section tests here.')]))
  return { ctx, fiber }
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

async function turn(ctx: Context): Promise<Agent> {
  const agent = await ctx.agentLoop.create(
    brandString<SessionId>(`section-${sessionCount++}`),
    { provider: 'mock', model: 'mock' },
  )
  agent.followup(createUserMessage({ content: [{ type: 'text', text: 'go' }], source: { kind: 'user' } }))
  await waitForIdle(ctx, agent)
  return agent
}

async function sectionTextOf(ctx: Context, agent: Agent): Promise<string> {
  const assembly = await ctx.systemPrompt.assemble({ agent, session: agent.session })
  return assembly.sections.find(section => section.name === SECTION_NAME)?.text ?? ''
}

describe('system-prompt section', () => {
  it('registers the reasoning policy as a system section in the effective language', async () => {
    const { ctx } = await harness()
    const agent = await turn(ctx)
    const assembly = await ctx.systemPrompt.assemble({ agent, session: agent.session })
    const section = assembly.sections.find(candidate => candidate.name === SECTION_NAME)
    expect(section?.text).toBe(SECTION_ZH)
    expect(section?.order).toBe(ctx.systemPrompt.getSectionOrder('DEPLOYMENT_PERSONA_PREFIX') + 1)
  })

  it('follows a mid-session selection change', async () => {
    const { ctx } = await harness()
    const agent = await turn(ctx)
    expect(await sectionTextOf(ctx, agent)).toBe(SECTION_ZH)
    ctx.langGate.setSelection({ sessionId: agent.session.id, language: 'en', register: 'any' })
    expect(await sectionTextOf(ctx, agent)).toBe(SECTION_EN)
  })

  it('withdraws the section when the deployment switch is off', async () => {
    const { ctx } = await harness({ enabled: false })
    const agent = await turn(ctx)
    expect(await sectionTextOf(ctx, agent)).toBe('')
  })

  it('withdraws the section out of scope without a selection', async () => {
    const { ctx } = await harness({ scope: { providers: ['other*'], models: [], workspaces: [], entries: [] } })
    const agent = await turn(ctx)
    expect(await sectionTextOf(ctx, agent)).toBe('')
  })

  it('withdraws the section when no reply check is enabled', async () => {
    const { ctx } = await harness({ enable: [] })
    const agent = await turn(ctx)
    expect(await sectionTextOf(ctx, agent)).toBe('')
  })

  it('names the primary language in the section when the profile requires a dominant script', async () => {
    const { ctx } = await harness({
      scope: { providers: [], models: [], workspaces: [], entries: [{ provider: 'mock', model: 'mock', language: 'zh-hk+en' }] },
    })
    const agent = await turn(ctx)
    expect(await sectionTextOf(ctx, agent)).toBe(SECTION_PRIMARY)
  })

  it('withdraws the section from assemblies without a Session or Agent', async () => {
    const { ctx } = await harness()
    const bare = await ctx.systemPrompt.assemble()
    expect(bare.sections.find(section => section.name === SECTION_NAME)?.text ?? '').toBe('')
    const solo: Session = await createLiveSession(ctx, { id: brandString<SessionId>(`section-solo-${sessionCount++}`) })
    const soloAssembly = await ctx.systemPrompt.assemble({ session: solo })
    expect(soloAssembly.sections.find(section => section.name === SECTION_NAME)?.text ?? '').toBe('')
  })

  it('retires the section when the gate plugin is disposed', async () => {
    const { ctx, fiber } = await harness()
    const agent = await turn(ctx)
    expect(await sectionTextOf(ctx, agent)).toBe(SECTION_ZH)
    await fiber.dispose()
    const assembly = await ctx.systemPrompt.assemble({ agent, session: agent.session })
    const section = assembly.sections.find(candidate => candidate.name === SECTION_NAME)
    expect(section).toMatchObject({ retire: true, text: RETIREMENT })
  })
})
