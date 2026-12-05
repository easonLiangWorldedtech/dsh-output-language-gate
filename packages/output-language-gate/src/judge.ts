/**
 * The auxiliary language judge: one bounded, logged model request that
 * arbitrates a classification the heuristic could not settle.
 *
 * @module @deepseek-ai/dsh-output-language-gate/judge
 */

import type { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import { BlockAssembler, createUserMessage } from '@deepseek-ai/dsh-llm'
import { extractTextContent } from '@deepseek-ai/dsh-llm/message'
import type { Message, ReasoningEffortId } from '@deepseek-ai/dsh-llm'
import type { Session } from '@deepseek-ai/dsh-session'
import { JUDGE_SYSTEM, judgeText } from './messages.ts'

/** Deployment judge route and arbitration policy. */
export interface JudgeSettings {
  /** Provider route of the judging model. */
  provider: string
  /** Model id of the judging model. */
  model: string
  /** Optional adapter-owned reasoning effort. */
  reasoningEffort?: string
  /** Output-token cap for the one-word answer. */
  maxTokens?: number
  /** End-to-end deadline for the judging request. */
  timeoutMs?: number
  /** Verdict used when the judge cannot answer. */
  onError: 'allow' | 'reject'
}

/** One judgement request. */
export interface JudgeRequest {
  /** Required language label, including its register. */
  label: string
  /** Prose under review. */
  text: string
  /** Session that owns the auxiliary request record. */
  session: Session
  /** Caller cancellation. */
  signal: AbortSignal
}

/** One judgement outcome. */
export interface JudgeResult {
  /** Whether the text satisfies the requirement. */
  verdict: 'pass' | 'fail'
  /** The judge's raw reply, recorded with the request. */
  response: string
}

/**
 * Ask the configured judge whether one text satisfies a language label.
 * @param ctx - context exposing the LLM service.
 * @param settings - judge route, bounds, and error policy.
 * @param request - label, text, owning session, and cancellation.
 * @returns the judged verdict; exceptions are the caller's to map through `onError`.
 * @throws when the LLM service is absent, route preparation fails, the deadline
 *   expires, cancellation occurs, or the stream reports an operational failure.
 */
export async function runLanguageJudge(ctx: Context, settings: JudgeSettings, request: JudgeRequest): Promise<JudgeResult> {
  const llm = ctx.get('llm')
  if (llm === undefined) throw new Error('output-language-gate: the judge requires the LLM service')
  const timeoutMs = settings.timeoutMs ?? 20_000
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(timeoutMs)])
  const call = await llm.prepareCall({
    provider: settings.provider,
    model: settings.model,
    ...settings.reasoningEffort === undefined
      ? {}
      : { reasoningEffort: brandString<ReasoningEffortId>(settings.reasoningEffort) },
    ...settings.maxTokens === undefined ? {} : { maxTokens: settings.maxTokens },
  }, signal)
  const messages: Message[] = [createUserMessage({
    content: [{ type: 'text', text: judgeText(request.label, request.text) }],
    source: { kind: 'output-language-gate' },
  })]
  signal.throwIfAborted()
  const assembler = new BlockAssembler()
  for await (const chunk of call.stream({
    ...call.config,
    messages,
    system: JUDGE_SYSTEM,
    sessionId: request.session.id,
    purpose: 'output-language-gate-judge',
    signal,
  })) {
    signal.throwIfAborted()
    assembler.push(chunk)
  }
  signal.throwIfAborted()
  const finish = assembler.finish
  if (finish.kind === 'error' || finish.kind === 'aborted') {
    throw new Error(`output-language-gate: the judge stream failed: ${finish.failure.message}`)
  }
  const response = extractTextContent(assembler.blocks()).trim()
  return { verdict: /^\W*(?:yes|pass|true)\b/iu.test(response) ? 'pass' : 'fail', response }
}

/**
 * Whether the judge's arbitration error policy admits the text.
 * @param settings - the resolved judge settings.
 * @returns true when a judge failure fails open (`allow`).
 */
export function judgeFailOpen(settings: JudgeSettings): boolean {
  return settings.onError !== 'reject'
}
