/**
 * The output-language gate: a per-Session runtime check over the text an agent
 * produces. Three surfaces share one classifier — assistant replies (directed
 * per Session and corrected within the turn), written files and command
 * payloads (refused before the
 * effect) — and one auxiliary judge arbitrates only borderline verdicts. The
 * service also owns the Session-scoped selection, its projection, the
 * system-prompt section that fixes the reasoning language, the Remote the
 * client calls, and the `/lang` command.
 *
 * @module @deepseek-ai/dsh-output-language-gate
 */

import { Context, Service } from '@deepseek-ai/cordis'
import type { Volatile } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { z as zod } from 'zod'
import { brandString } from '@deepseek-ai/dsh-brand'
import type {} from '@deepseek-ai/dsh-commands'
import type { CommandDefinitionId } from '@deepseek-ai/dsh-commands/types'
import type { Agent, PreStepDecision } from '@deepseek-ai/dsh-agent'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { extractTextContent } from '@deepseek-ai/dsh-llm/message'
import type {
  Session,
  SessionEvent,
  SessionId,
  UserMessage,
} from '@deepseek-ai/dsh-session'
import type { ProjectionHandle } from '@deepseek-ai/dsh-session-projection'
import type { AssembleContext } from '@deepseek-ai/dsh-system-prompt'
import type { PreToolDecision, ToolExecution } from '@deepseek-ai/dsh-tools'
import {
  Remote,
  RemoteError,
  TypertRemoteService,
} from '@deepseek-ai/dsh-typert-protocol'
import type {} from '@deepseek-ai/dsh-working-directory'
import {
  BUILTIN_CHECKS,
  compileChecks,
  compileChecksLive,
  defaultTools,
} from './checks.ts'
import type { CompiledCheck } from './checks.ts'
import { classify, DEFAULT_CLASSIFIER } from './classify.ts'
import type { ClassifierConfig, ClassifyResult } from './classify.ts'
import { judgeFailOpen, runLanguageJudge } from './judge.ts'
import type { JudgeSettings } from './judge.ts'
import { mergeLanguages } from './languages.ts'
import {
  correctionText,
  denyReason,
  directiveSectionText,
  directiveText,
  registeredLabel,
} from './messages.ts'
import {
  commandPayload,
  matchPaths,
  matchWorkspace,
  stringField,
  wildcardToRegExp,
  writePayloads,
} from './rules.ts'
import type {
  CheckDefinition,
  CheckJudgeMode,
  LangGateCatalog,
  LangGateDirectiveState,
  LangGateOption,
  LangGateSelection,
  LangGateSelectionRequest,
  LanguageProfile,
  RegisterKind,
  RegisterProfile,
  ScopeEntry,
} from './types.ts'

export type * from './types.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    langGate: OutputLanguageGate
  }
}

/** Deployment judge configuration plus the enable switch. */
export interface JudgeConfig {
  /** Provider route of the judging model; required when the judge is configured. */
  provider?: string
  /** Model id of the judging model; required when the judge is configured. */
  model?: string
  /** Optional adapter-owned reasoning effort. */
  reasoningEffort?: string
  /** Output-token cap for the one-word answer. */
  maxTokens?: number
  /** End-to-end deadline for the judging request. */
  timeoutMs?: number
  /** Verdict used when the judge cannot answer. */
  onError?: 'allow' | 'reject'
}

/**
 * Session-route selection scope: populated lists narrow the gate; configured
 * route entries alone admit their exact routes. An explicit Session selection
 * (enabled true or a recorded language) admits regardless of this scope.
 */
export interface ScopeConfig {
  /** Provider patterns; empty admits every provider, live-editable. */
  providers: Volatile<string[]>
  /** Model patterns; empty admits every model, live-editable. */
  models: Volatile<string[]>
  /** Working-directory globs; empty admits every directory, live-editable. */
  workspaces: Volatile<string[]>
  /**
   * Route entries; when non-empty they alone admit a Session whose recorded route
   * exactly matches one, and each entry overrides its route's reply language,
   * register, and enabled checks. Live-editable.
   */
  entries: Volatile<ScopeEntry[]>
}

/** Plugin config. */
export interface Config {
  /** Whether the gate polices Sessions that recorded no explicit selection, live-editable. */
  enabled: Volatile<boolean>
  /** Language profile used when no check or Session selection names one, live-editable. */
  defaultLanguage: Volatile<string>
  /** Register used when no check or Session selection names one, live-editable. */
  defaultRegister: Volatile<RegisterKind>
  /** Reply corrections allowed per turn before the gate stops correcting. */
  replyCorrectionsPerTurn: number
  /** Enabled check ids, in evaluation order, live-editable. */
  enable: Volatile<string[]>
  /** Configuration-defined or overriding check definitions. */
  checks: Record<string, CheckDefinition>
  /** Configuration-defined or overriding language profiles. */
  languages: Record<string, LanguageProfile>
  /** Session route, route entries, and workspace scope; an explicit Session selection bypasses it. */
  scope: ScopeConfig
  /** Classifier thresholds. */
  classifier: ClassifierConfig
  /** Regular expressions removed from prose before counting (escape hatch). */
  ignorePatterns: string[]
  /** Auxiliary judge route; omitted disables `gray` and `always` checks. */
  judge?: JudgeConfig
}

const EMPTY_SELECTION: LangGateSelection = {
  enabled: null,
  language: null,
  register: null,
}

const selectionSchema: zod.ZodType<LangGateSelection> = zod
  .object({
    enabled: zod.boolean().nullable(),
    language: zod.string().nullable(),
    register: zod.union([
      zod.literal('colloquial'),
      zod.literal('formal'),
      zod.literal('any'),
      zod.null(),
    ]),
  })
  .strict()

const directiveStateSchema: zod.ZodType<LangGateDirectiveState> = zod
  .object({
    key: zod.string().nullable(),
  })
  .strict()

/* v8 ignore next -- every throwing callee in this package throws Error; the LLM service wraps foreign throws before the judge catch */
const languageError = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/**
 * One-event selection transition for the `langGate` projection. Unrelated
 * events return the same reference so the registry's change gate stays quiet.
 *
 * @param state - the folded selection before `event`.
 * @param event - one committed Session event.
 * @returns the next selection, or the same reference.
 */
function applySelectionEvent(
  state: LangGateSelection,
  event: SessionEvent,
): LangGateSelection {
  if (event.type !== 'lang-gate/selection') return state
  return {
    enabled: event.data.enabled,
    language: event.data.language,
    register: event.data.register,
  }
}

/**
 * One-event directive-key transition for the `langGateDirective` projection.
 * Unrelated events return the same reference so the registry's change gate
 * stays quiet.
 *
 * @param state - the folded directive state before `event`.
 * @param event - one committed Session event.
 * @returns the next directive state, or the same reference.
 */
function applyDirectiveEvent(
  state: LangGateDirectiveState,
  event: SessionEvent,
): LangGateDirectiveState {
  if (event.type !== 'lang-gate/directive') return state
  return { key: event.data.key }
}

/**
 * Resolve a complete judge route, or no judge at all. A partially configured
 * judge block fails loudly instead of silently disabling arbitration.
 *
 * @param config - the configured judge block.
 * @returns the resolved settings, or undefined when no judge was configured.
 */
function resolveJudge(
  config: JudgeConfig | undefined,
): JudgeSettings | undefined {
  if (config === undefined) return undefined
  const configured =
    config.provider !== undefined ||
    config.model !== undefined ||
    config.reasoningEffort !== undefined ||
    config.maxTokens !== undefined ||
    config.timeoutMs !== undefined ||
    config.onError !== undefined
  if (!configured) return undefined
  if (config.provider === undefined || config.provider.length === 0) {
    throw new Error('output-language-gate: judge requires a provider route')
  }
  if (config.model === undefined || config.model.length === 0) {
    throw new Error('output-language-gate: judge requires a model id')
  }
  return {
    provider: config.provider,
    model: config.model,
    ...(config.reasoningEffort === undefined
      ? {}
      : { reasoningEffort: config.reasoningEffort }),
    ...(config.maxTokens === undefined ? {} : { maxTokens: config.maxTokens }),
    ...(config.timeoutMs === undefined ? {} : { timeoutMs: config.timeoutMs }),
    onError: config.onError ?? 'allow',
  }
}

/** Shared register-definition schema: a label plus its marker list. */
const REGISTER_SCHEMA = z.object({
  label: z.string().required(),
  markers: z.array(z.string()).required(),
})

/**
 * The gate service. Requires the Session store, the live agent registry, and the
 * projection registry; the LLM service and the command plane are optional.
 */
export class OutputLanguageGate extends TypertRemoteService {
  static Config = z.object({
    enabled: z.boolean().default(true).volatile(),
    defaultLanguage: z.string().default('zh-hk').volatile(),
    defaultRegister: z
      .union(['colloquial', 'formal', 'any'] as const)
      .default('colloquial')
      .volatile(),
    replyCorrectionsPerTurn: z.number().step(1).min(1).default(1),
    enable: z.array(z.string()).default([]).volatile(),
    checks: z
      .dict(
        z.object({
          surface: z.union(['reply', 'write', 'command'] as const).required(),
          language: z.string().required(),
          register: (
            z.union(['colloquial', 'formal', 'any'] as const) as z<
              RegisterKind | undefined
            >
          ).default(undefined),
          action: (
            z.union(['correct', 'block'] as const) as z<
              'correct' | 'block' | undefined
            >
          ).default(undefined),
          tools: (
            z.array(z.string()) as z<readonly string[] | undefined>
          ).default(undefined),
          paths: (
            z.array(z.string()) as z<readonly string[] | undefined>
          ).default(undefined),
          commandPattern: (z.string() as z<string | undefined>).default(
            undefined,
          ),
          judge: (
            z.union(['off', 'gray', 'always'] as const) as z<
              CheckJudgeMode | undefined
            >
          ).default(undefined),
        }),
      )
      .default({}),
    languages: z
      .dict(
        z.object({
          label: z.string().required(),
          primaryLabel: (z.string() as z<string | undefined>).default(undefined),
          components: z
            .array(
              z.object({
                script: z
                  .union([
                    'han',
                    'latin',
                    'kana',
                    'hangul',
                    'cyrillic',
                  ] as const)
                  .required(),
                minShare: z.number().min(0).max(1),
                maxShare: z.number().min(0).max(1),
              }),
            )
            .required(),
          traditionalOnly: z.boolean(),
          registers: z.object({
            colloquial: (
              REGISTER_SCHEMA as z<RegisterProfile | undefined>
            ).default(undefined),
            formal: (REGISTER_SCHEMA as z<RegisterProfile | undefined>).default(
              undefined,
            ),
          }),
        }),
      )
      .default({}),
    scope: z
      .object({
        providers: z.array(z.string()).default([]).volatile(),
        models: z.array(z.string()).default([]).volatile(),
        workspaces: z.array(z.string()).default([]).volatile(),
        entries: z
          .array(
            z.object({
              provider: z.string().required(),
              model: z.string().required(),
              language: (z.string() as z<string | undefined>).default(
                undefined,
              ),
              register: (
                z.union(['colloquial', 'formal', 'any'] as const) as z<
                  RegisterKind | undefined
                >
              ).default(undefined),
              enable: (
                z.array(z.string()) as z<readonly string[] | undefined>
              ).default(undefined),
            }),
          )
          .default([])
          .volatile(),
      })
      .default({ providers: [], models: [], workspaces: [], entries: [] }),
    classifier: z
      .object({
        minProseChars: z
          .number()
          .step(1)
          .min(1)
          .default(DEFAULT_CLASSIFIER.minProseChars),
        simplifiedHitLimit: z
          .number()
          .step(1)
          .min(1)
          .default(DEFAULT_CLASSIFIER.simplifiedHitLimit),
        strayScriptShare: z
          .number()
          .min(0)
          .max(1)
          .default(DEFAULT_CLASSIFIER.strayScriptShare),
        colloquialMinHits: z
          .number()
          .step(1)
          .min(1)
          .default(DEFAULT_CLASSIFIER.colloquialMinHits),
        formalColloquialLimit: z
          .number()
          .step(1)
          .min(0)
          .default(DEFAULT_CLASSIFIER.formalColloquialLimit),
        grayZone: z.number().min(0).max(1).default(DEFAULT_CLASSIFIER.grayZone),
      })
      .default(DEFAULT_CLASSIFIER),
    ignorePatterns: z.array(z.string()).default([]),
    judge: z.object({
      provider: z.string(),
      model: z.string(),
      reasoningEffort: z.string(),
      maxTokens: z.number().step(1).min(1),
      timeoutMs: z.number().step(1).min(1),
      onError: z.union(['allow', 'reject'] as const),
    }),
  })

  static inject = ['sessions', 'agents', 'sessionProjections']

  private readonly gateConfig: Config
  private readonly languages: Record<string, LanguageProfile>
  private checksCache: CompiledCheck[] | undefined
  private checksKey: string | undefined
  private readonly classifier: ClassifierConfig
  private readonly ignorePatterns: string[]
  private readonly judge: JudgeSettings | undefined
  private scopeCache:
    | {
      providers: RegExp[]
      models: RegExp[]
      workspaces: readonly string[]
      entries: readonly ScopeEntry[]
    }
    | undefined
  private scopeKey: string | undefined
  private scopeWarned = false
  private readonly lastReply = new WeakMap<
    Session,
    { turn: number; text: string }
  >()
  private readonly budget = new WeakMap<
    Session,
    { turn: number; used: number }
  >()
  private readonly marks = new WeakMap<Session, number>()
  private readonly needs = new Map<SessionId, string>()
  private projectionHandle: ProjectionHandle<LangGateSelection> | undefined
  private directiveHandle: ProjectionHandle<LangGateDirectiveState> | undefined

  constructor(ctx: Context, config: Config) {
    super(ctx, 'langGate')
    this.gateConfig = config
    this.languages = mergeLanguages(config.languages)
    this.classifier = config.classifier
    this.ignorePatterns = [...config.ignorePatterns]
    for (const pattern of this.ignorePatterns) {
      try {
        new RegExp(pattern, 'u')
      } catch (error: unknown) {
        throw new Error(
          `output-language-gate: ignorePatterns entry "${pattern}" does not compile: ${languageError(error)}`,
        )
      }
    }
    this.judge = resolveJudge(config.judge)
    const defaultLanguage = config.defaultLanguage.get()
    const defaultProfile = this.languages[defaultLanguage]
    if (defaultProfile === undefined) {
      throw new Error(
        `output-language-gate: defaultLanguage "${defaultLanguage}" is not a defined language (${Object.keys(this.languages).sort().join(', ')})`,
      )
    }
    const defaultRegister = config.defaultRegister.get()
    if (
      defaultRegister !== 'any' &&
      defaultProfile.registers?.[defaultRegister] === undefined
    ) {
      throw new Error(
        `output-language-gate: defaultRegister "${defaultRegister}" is not defined by language "${defaultLanguage}"`,
      )
    }
    if (
      !Number.isInteger(config.replyCorrectionsPerTurn) ||
      config.replyCorrectionsPerTurn < 1
    ) {
      throw new Error(
        'output-language-gate: replyCorrectionsPerTurn must be an integer >= 1',
      )
    }
    const enable = config.enable.get()
    this.checksKey = JSON.stringify(enable)
    this.checksCache = compileChecks({
      enable,
      checks: config.checks,
      languages: this.languages,
      judgeAvailable: this.judge !== undefined,
    })
  }

  /** The checks one route enables: the entry list when it names checks, else the deployment list; compiled leniently after a live edit. */
  private checksFor(entry: ScopeEntry | undefined): CompiledCheck[] {
    const routeList = entry?.enable
    const enable =
      routeList !== undefined && routeList.length > 0
        ? routeList
        : this.gateConfig.enable.get()
    const key = JSON.stringify(enable)
    if (this.checksCache !== undefined && this.checksKey === key)
      return this.checksCache
    const compiled = compileChecksLive({
      enable,
      checks: this.gateConfig.checks,
      languages: this.languages,
      judgeAvailable: this.judge !== undefined,
    })
    for (const problem of compiled.problems) this.ctx.logger.warn(problem)
    this.checksKey = key
    this.checksCache = compiled.checks
    return this.checksCache
  }

  /** The scope matchers and route entries: provider and model patterns recompile only when the live scope lists change. */
  private get scope(): {
    providers: RegExp[]
    models: RegExp[]
    workspaces: readonly string[]
    entries: readonly ScopeEntry[]
  } {
    const providers = this.gateConfig.scope.providers.get()
    const models = this.gateConfig.scope.models.get()
    const workspaces = this.gateConfig.scope.workspaces.get()
    const entries = this.gateConfig.scope.entries.get()
    const key = JSON.stringify([providers, models, workspaces, entries])
    if (this.scopeCache !== undefined && this.scopeKey === key)
      return this.scopeCache
    this.scopeCache = {
      providers: providers.map(wildcardToRegExp),
      models: models.map(wildcardToRegExp),
      workspaces,
      entries,
    }
    this.scopeKey = key
    return this.scopeCache
  }

  /**
   * Admit one agent's Session: configured route entries alone admit their exact
   * routes; otherwise the pattern lists filter. `active()` bypasses this answer
   * for an explicit Session selection, which the user opted into.
   */
  private scopeGate(agent: Agent): {
    admitted: boolean
    entry: ScopeEntry | undefined
  } {
    const scope = this.scope
    if (scope.entries.length > 0) {
      if (
        !this.scopeWarned &&
        (scope.providers.length > 0 || scope.models.length > 0)
      ) {
        this.scopeWarned = true
        this.ctx.logger.warn(
          'output-language-gate: scope.entries configured; the scope.providers and scope.models patterns stay inert',
        )
      }
      const route = agent.model.current()
      const entry =
        route === undefined
          ? undefined
          : scope.entries.find(
            candidate =>
              candidate.provider === route.provider &&
                candidate.model === route.model,
          )
      return { admitted: entry !== undefined, entry }
    }
    const route = agent.model.current()
    const providerOk =
      scope.providers.length === 0 ||
      (route !== undefined &&
        scope.providers.some(pattern => pattern.test(route.provider)))
    const modelOk =
      scope.models.length === 0 ||
      (route !== undefined &&
        scope.models.some(pattern => pattern.test(route.model)))
    return { admitted: providerOk && modelOk, entry: undefined }
  }

  protected async [Service.init](): Promise<void> {
    const ctx = this.ctx
    this.projectionHandle = await ctx.sessionProjections.register({
      key: 'langGate',
      stateVersion: 1,
      stateSchema: selectionSchema,
      init: () => ({ ...EMPTY_SELECTION }),
      apply: applySelectionEvent,
      wire: { viewSchema: selectionSchema, view: state => state },
    })
    this.directiveHandle = await ctx.sessionProjections.register({
      key: 'langGateDirective',
      stateVersion: 1,
      stateSchema: directiveStateSchema,
      init: () => ({ key: null }),
      apply: applyDirectiveEvent,
    })
    ctx.on('session/event', (session, event) => {
      if (event.type === 'assistant/message') {
        this.lastReply.set(session, {
          turn: event.data.turn,
          text: extractTextContent(event.data.message.content),
        })
      }
      if (event.type === 'turn/start') this.budget.delete(session)
    })
    ctx.on(
      'agent/pre-step',
      async ({ agent, turn, signal }, next): Promise<PreStepDecision> => {
        const downstream = await next()
        if (downstream.kind !== 'enter') return downstream
        const injected: UserMessage[] = []
        const directive = this.replyDirective(agent)
        if (directive !== undefined) injected.push(directive)
        const correction = await this.replyCorrection(agent, turn, signal)
        if (correction !== undefined) injected.push(correction)
        if (injected.length === 0) return downstream
        return {
          ...downstream,
          messages: [...injected, ...downstream.messages],
        }
      },
    )
    ctx.on(
      'agent/turn-stopping',
      async ({ agent, turn, signal }): Promise<void> => {
        const correction = await this.replyCorrection(agent, turn, signal)
        if (correction !== undefined) agent.steer(correction)
      },
    )
    ctx.on(
      'tools/pre-execute',
      async (exec, next): Promise<PreToolDecision> => {
        const downstream = await next()
        if (downstream.kind === 'deny' || downstream.kind === 'cancel')
          return downstream
        return (await this.reviewToolExecution(exec)) ?? downstream
      },
    )
    ctx.inject(['commands'], (commandCtx) => {
      commandCtx.commands.register({
        definitionId: brandString<CommandDefinitionId>(
          '@deepseek-ai/dsh-output-language-gate',
        ),
        name: 'lang',
        description: 'Switch the reply language gate for this session',
        input: { hint: '<off|inherit|languageId> [colloquial|formal]' },
        handler: ({ agent, rawInput }) => this.runLangCommand(agent, rawInput),
      })
    })
    // The per-turn directive is user-role and can lose to the deployment persona; the
    // reasoning-language policy needs a system-level section to consistently outrank it.
    ctx.inject(['systemPrompt'], (promptCtx) => {
      promptCtx.systemPrompt.section({
        // Placed directly after the persona prefix, ahead of every policy and tool section.
        name: 'output-language-gate',
        order:
          promptCtx.systemPrompt.getSectionOrder('DEPLOYMENT_PERSONA_PREFIX') +
          1,
        retirement: 'The output-language reply instructions no longer apply.',
        text: context => this.replySectionText(context),
      })
    })
  }

  /**
   * Build the system-prompt language policy for the Session being assembled: reasoning
   * stays in English while the answer follows the effective reply requirement.
   *
   * @param context - the assembly context; a section text an unpoliced Session withdraws.
   * @returns the section text, or an empty string when no Session is being assembled, no
   *   Agent owns the Session, the gate is inactive for it, or no reply check is enabled.
   */
  private replySectionText(context: AssembleContext): string {
    const session = context.session
    if (session === undefined) return ''
    const agent = this.ctx.agents.get(session.id)
    if (agent === undefined) return ''
    const selection = this.selectionOf(session)
    if (!this.active(agent, selection)) return ''
    const { entry } = this.scopeGate(agent)
    const check = this.checksFor(entry).find(
      candidate => candidate.surface === 'reply',
    )
    if (check === undefined) return ''
    const { label, primaryLabel } = this.effective(check, selection, entry)
    return directiveSectionText(label, primaryLabel)
  }

  /**
   * Read one Session's recorded selection.
   *
   * @param session - the Session to read.
   * @returns the recorded selection; null fields inherit deployment defaults.
   */
  selectionOf(session: Session): LangGateSelection {
    if (this.projectionHandle === undefined) {
      throw new Error(
        'output-language-gate: the selection projection is not ready',
      )
    }
    return this.projectionHandle.stateOf(session)
  }

  /**
   * Resolve the deployment-wide defaults a client shows when a Session recorded nothing.
   *
   * @param session - the Session whose effective selection is read.
   * @returns enabled, language, and register after the selection, route entry, and defaults are merged.
   */
  resolve(session: Session): {
    enabled: boolean
    language: string
    register: RegisterKind
  } {
    const selection = this.selectionOf(session)
    const entry = this.entryFor(session)
    return {
      enabled: selection.enabled ?? this.gateConfig.enabled.get(),
      language:
        selection.language ??
        entry?.language ??
        this.gateConfig.defaultLanguage.get(),
      register:
        selection.register ??
        entry?.register ??
        this.gateConfig.defaultRegister.get(),
    }
  }

  /** The route entry admitting this Session, or undefined when no entry matches or the agent is not registered. */
  private entryFor(session: Session): ScopeEntry | undefined {
    const agent = this.ctx.agents.get(session.id)
    return agent === undefined ? undefined : this.scopeGate(agent).entry
  }

  /**
   * Read the process-level catalog a client renders.
   *
   * @returns one option per language × register pair of the merged table, every check id the
   *   deployment can enable, and the deployment defaults.
   */
  @Remote('catalog')
  catalog(): LangGateCatalog {
    const options: LangGateOption[] = []
    for (const [language, profile] of Object.entries(this.languages)) {
      const registers = profile.registers
      const defined =
        registers === undefined
          ? []
          : (['colloquial', 'formal'] as const).filter(
            name => registers[name] !== undefined,
          )
      if (defined.length === 0) {
        options.push({
          id: language,
          label: profile.label,
          language,
          register: 'any',
        })
        continue
      }
      for (const register of defined) {
        options.push({
          id: `${language}:${register}`,
          label: registeredLabel(profile, register),
          language,
          register,
        })
      }
    }
    const checks: string[] = Object.keys(BUILTIN_CHECKS)
    for (const id of Object.keys(this.gateConfig.checks)) {
      if (!checks.includes(id)) checks.push(id)
    }
    return {
      enabled: this.gateConfig.enabled.get(),
      defaultLanguage: this.gateConfig.defaultLanguage.get(),
      defaultRegister: this.gateConfig.defaultRegister.get(),
      options,
      checks,
    }
  }

  /**
   * Write one live Session's selection.
   *
   * @param request - target Session and the fields to change; omitted fields keep their value.
   * @returns the Session's recorded selection after the write.
   * @throws {RemoteError} `gateway/bad-request` for an unknown live Session or an
   *   unknown language/register; nothing is written then.
   */
  @Remote({ name: 'set' })
  setSelection(request: LangGateSelectionRequest): LangGateSelection {
    const session = this.ctx.sessions.get(request.sessionId)
    if (session === undefined) {
      throw new RemoteError(
        'gateway/bad-request',
        `output-language-gate: no live session "${request.sessionId}"`,
        {},
      )
    }
    try {
      return this.set(session, request)
    } catch (error: unknown) {
      throw new RemoteError(
        'gateway/bad-request',
        languageError(error),
        {},
        { cause: error },
      )
    }
  }

  /**
   * Record a selection on a live Session. Recording the effective selection again writes nothing.
   *
   * @param session - the Session the selection belongs to.
   * @param request - fields to change; omitted fields keep their recorded value.
   * @returns the recorded selection after the write.
   * @throws when the named language or register is unavailable.
   */
  set(
    session: Session,
    request: Omit<LangGateSelectionRequest, 'sessionId'>,
  ): LangGateSelection {
    const current = this.selectionOf(session)
    const next: LangGateSelection = {
      enabled:
        request.enabled === undefined ? current.enabled : request.enabled,
      language:
        request.language === undefined ? current.language : request.language,
      register:
        request.register === undefined ? current.register : request.register,
    }
    if (next.language !== null && this.languages[next.language] === undefined) {
      throw new Error(
        `output-language-gate: unknown language "${next.language}" (${Object.keys(this.languages).sort().join(', ')})`,
      )
    }
    const profile = this.profileOf(next.language).profile
    if (
      next.register !== null &&
      next.register !== 'any' &&
      profile.registers?.[next.register] === undefined
    ) {
      throw new Error(
        `output-language-gate: language "${next.language ?? this.gateConfig.defaultLanguage.get()}" does not define register "${next.register}"`,
      )
    }
    if (
      next.enabled === current.enabled &&
      next.language === current.language &&
      next.register === current.register
    ) {
      return current
    }
    session.append('lang-gate/selection', next)
    return next
  }

  /** The language profile a recorded id names, falling back to the deployment default when stale. */
  private profileOf(language: string | null): {
    id: string
    profile: LanguageProfile
  } {
    if (language !== null) {
      const profile = this.languages[language]
      if (profile !== undefined) return { id: language, profile }
      this.ctx.logger.warn(
        `output-language-gate: recorded language "${language}" no longer exists; using the deployment default`,
      )
    }
    const id = this.gateConfig.defaultLanguage.get()
    const profile = this.languages[id]
    /* v8 ignore next -- defaultLanguage is validated against the language table at load, so the fallback profile always exists */
    if (profile === undefined)
      throw new Error(
        `output-language-gate: default language "${id}" does not exist`,
      )
    return { id, profile }
  }

  /**
   * Effective language, register, display label, and primary-language label for
   * one check under the route entry's reply overrides.
   */
  private effective(
    check: CompiledCheck,
    selection: LangGateSelection,
    entry: ScopeEntry | undefined,
  ): {
    profile: LanguageProfile
    register: RegisterKind
    label: string
    primaryLabel: string | undefined
  } {
    const language =
      check.surface === 'reply'
        ? (selection.language ?? entry?.language ?? check.language)
        : check.language
    const { profile } = this.profileOf(language)
    const requested =
      check.surface === 'reply'
        ? (selection.register ?? entry?.register ?? check.register)
        : check.register
    const register: RegisterKind =
      requested === 'any' || profile.registers?.[requested] === undefined
        ? 'any'
        : requested
    const label = registeredLabel(profile, register)
    return {
      profile,
      register,
      label,
      // The resolved label ends with the register label; the primary-language
      // label carries the same suffix.
      primaryLabel:
        profile.primaryLabel === undefined
          ? undefined
          : `${profile.primaryLabel}${label.slice(profile.label.length)}`,
    }
  }

  /**
   * Whether the gate polices this agent: an explicit Session selection (enabled
   * true or a recorded language) admits regardless of scope, because the user
   * opted in; otherwise the scope filters and the deployment switch masters both.
   */
  private active(
    agent: Agent | undefined,
    selection: LangGateSelection,
  ): boolean {
    /* v8 ignore next -- both callers pass the loop's defined Agent */
    if (agent === undefined) return false
    if (!(selection.enabled ?? this.gateConfig.enabled.get())) return false
    if (selection.enabled !== true && selection.language === null) {
      if (!this.scopeGate(agent).admitted) return false
      const scope = this.scope
      if (scope.workspaces.length > 0) {
        const directory = this.workingDirectory(agent.session)
        if (
          directory === undefined ||
          !scope.workspaces.some(glob => matchWorkspace(glob, directory))
        )
          return false
      }
    }
    return true
  }

  /** The Session's working directory: the projection when composed, otherwise the header. */
  private workingDirectory(session: Session): string | undefined {
    return this.ctx.get('workingDirectory')?.get(session) ?? session.header.cwd
  }

  /** Whether a compiled check covers this tool name. */
  private covers(check: CompiledCheck, name: string): boolean {
    return check.tools?.some(pattern => pattern.test(name)) === true
  }

  /** Classify one text, then let the configured judge arbitrate a borderline verdict. */
  private async evaluate(
    check: CompiledCheck,
    session: Session,
    text: string,
    signal: AbortSignal,
    selection: LangGateSelection,
    entry: ScopeEntry | undefined,
  ): Promise<ClassifyResult> {
    const { profile, register, label } = this.effective(
      check,
      selection,
      entry,
    )
    const result = classify(
      text,
      profile,
      register,
      this.classifier,
      this.ignorePatterns,
    )
    if (result.ok) return result
    const judge = this.judge
    if (judge === undefined || check.judge === 'off') return result
    if (check.judge === 'gray' && !result.borderline) return result
    try {
      const outcome = await runLanguageJudge(this.ctx, judge, {
        label,
        text,
        session,
        signal,
      })
      session.append('lang-gate/judge', {
        checkId: check.id,
        provider: judge.provider,
        model: judge.model,
        text:
          text.length > JUDGE_TEXT_LIMIT
            ? text.slice(0, JUDGE_TEXT_LIMIT)
            : text,
        verdict: outcome.verdict,
        response: outcome.response,
      })
      return outcome.verdict === 'pass' ? { ...result, ok: true } : result
    } catch (error: unknown) {
      this.ctx.logger.warn(
        `output-language-gate: judge failed for check "${check.id}": ${languageError(error)}`,
      )
      return judgeFailOpen(judge) ? { ...result, ok: true } : result
    }
  }

  /**
   * Build the in-turn correction for the last assistant message when it broke the reply check.
   *
   * @param agent - the agent whose turn is being checked.
   * @param turn - the current turn number.
   * @param signal - the turn's cancellation.
   * @returns the correction message, or undefined when the reply passes, no reply check is enabled,
   *   the turn already carries one, the turn's correction budget is spent, or the gate is
   *   inactive for this Session.
   */
  private async replyCorrection(
    agent: Agent,
    turn: number,
    signal: AbortSignal,
  ): Promise<UserMessage | undefined> {
    const session = agent.session
    const selection = this.selectionOf(session)
    if (!this.active(agent, selection)) return undefined
    const { entry } = this.scopeGate(agent)
    const check = this.checksFor(entry).find(
      candidate => candidate.surface === 'reply',
    )
    if (check === undefined) return undefined
    const cached = this.lastReply.get(session)
    if (
      cached === undefined ||
      cached.turn !== turn ||
      cached.text.trim().length === 0
    )
      return undefined
    const recorded = this.budget.get(session)
    const used =
      recorded !== undefined && recorded.turn === turn ? recorded.used : 0
    if (used >= this.gateConfig.replyCorrectionsPerTurn) return undefined
    if (this.marks.get(session) === turn) return undefined
    const result = await this.evaluate(
      check,
      session,
      cached.text,
      signal,
      selection,
      entry,
    )
    if (result.ok) return undefined
    this.marks.set(session, turn)
    this.budget.set(session, { turn, used: used + 1 })
    const { label, primaryLabel } = this.effective(check, selection, entry)
    return createUserMessage({
      content: [
        {
          type: 'text',
          text: correctionText(check.id, label, result, primaryLabel),
        },
      ],
      source: {
        kind: 'output-language-gate',
        form: 'notice',
        summary: `${check.id} reply language`,
      },
    })
  }

  /**
   * Build the language directive for a Session the gate polices. The directive states the
   * effective reply language and register before the turn's first model call so the answer
   * starts in the required language. It is sent once per Session and re-sent only when the
   * effective need changes (a selection, entry language, or admission change); a correction
   * never re-sends it. The record is durable (the `langGateDirective` projection), so a host
   * restart or a Session object rebuilt between turns keeps it; it does not consume the correction budget.
   *
   * @param agent - the agent whose turn is being checked.
   * @returns the directive message, or undefined when the gate is inactive for this Session,
   *   no reply check is enabled, or the recorded need already matches.
   */
  private replyDirective(agent: Agent): UserMessage | undefined {
    const session = agent.session
    const selection = this.selectionOf(session)
    if (!this.active(agent, selection)) {
      this.needs.delete(session.id)
      return undefined
    }
    const { entry } = this.scopeGate(agent)
    const check = this.checksFor(entry).find(
      candidate => candidate.surface === 'reply',
    )
    if (check === undefined) {
      this.needs.delete(session.id)
      return undefined
    }
    const { label, register, primaryLabel } = this.effective(
      check,
      selection,
      entry,
    )
    const key = `${label}|${register}|${directiveText(label, primaryLabel)}`
    // The projection is the durable record; the bounded map covers the window
    // before init installs the handle.
    /* v8 ignore next 1 -- sessionProjections is a required injection and init awaits registration */
    const recorded =
      this.directiveHandle?.stateOf(session).key ?? this.needs.get(session.id)
    if (recorded === key) return undefined
    this.rememberNeed(session.id, key)
    session.append('lang-gate/directive', { key })
    return createUserMessage({
      content: [{ type: 'text', text: directiveText(label, primaryLabel) }],
      source: { kind: 'output-language-gate', form: 'instructions' },
    })
  }

  /**
   * Remember the directive need recorded for a Session, keeping the record bounded: updating
   * an id moves it to the most-recent position, and past the bound the oldest record is
   * evicted. Session ids are never reused, so a stale record only costs one re-direct.
   */
  private rememberNeed(id: SessionId, key: string): void {
    this.needs.delete(id)
    this.needs.set(id, key)
    // Reaching the bound needs NEED_RECORD_LIMIT remembered sessions; the
    // eviction path is covered by the bound itself, not a 513-turn test.
    /* v8 ignore next 4 -- eviction is reached only past the record bound */
    if (this.needs.size > NEED_RECORD_LIMIT) {
      const oldest = this.needs.keys().next().value
      if (oldest !== undefined) this.needs.delete(oldest)
    }
  }

  /**
   * Refuse a write or command call whose payload breaks its check.
   *
   * @param exec - the pending tool execution, parented or model-direct.
   * @returns the refusal decision, or undefined when no check objects.
   */
  private async reviewToolExecution(
    exec: ToolExecution,
  ): Promise<PreToolDecision | undefined> {
    const agent = exec.agent
    if (agent === undefined) return undefined
    const selection = this.selectionOf(agent.session)
    if (!this.active(agent, selection)) return undefined
    const { entry } = this.scopeGate(agent)
    for (const check of this.checksFor(entry)) {
      for (const text of this.toolTexts(check, exec)) {
        const result = await this.evaluate(
          check,
          agent.session,
          text,
          exec.signal,
          selection,
          entry,
        )
        if (result.ok) continue
        const { label, primaryLabel } = this.effective(check, selection, entry)
        return {
          kind: 'deny',
          reason: denyReason(check.id, label, result, primaryLabel),
          info: { name: 'LANG_GATE', code: 'LANG_GATE_REJECTED' },
        }
      }
    }
    return undefined
  }

  /** The texts one tool call would write or send, selected by this check. */
  private toolTexts(check: CompiledCheck, exec: ToolExecution): string[] {
    if (!this.covers(check, exec.name)) return []
    if (check.surface === 'write') {
      const texts: string[] = []
      for (const payload of writePayloads(
        exec.name,
        exec.arguments,
        defaultTools('write'),
      )) {
        if (check.paths !== undefined && !matchPaths(check.paths, payload.path))
          continue
        texts.push(payload.text)
      }
      return texts
    }
    /* v8 ignore next -- reply checks carry no tool matchers, so a covered check is always write or command surface */
    if (check.surface !== 'command' || check.commandPattern === undefined)
      return []
    const command = stringField(exec.arguments, 'command')
    if (command === undefined) return []
    const payload = commandPayload(command, check.commandPattern)
    return payload === undefined ? [] : [payload]
  }

  /** Apply one slash-command line to a Session. */
  private runLangCommand(
    agent: Agent,
    rawInput: string,
  ): { kind: 'success'; text: string } | { kind: 'error'; text: string } {
    const input = rawInput.trim()
    const session = agent.session
    const available = Object.keys(this.languages).sort()
    if (input === '') {
      const selection = this.resolve(session)
      return {
        kind: 'success',
        text: `${selection.enabled ? 'on' : 'off'} ${selection.language} ${selection.register} (available: ${available.join(', ')})`,
      }
    }
    try {
      if (input === 'off') {
        this.set(session, { enabled: false })
        return { kind: 'success', text: 'language gate off for this session' }
      }
      if (input === 'inherit') {
        this.set(session, { enabled: null, language: null, register: null })
        return {
          kind: 'success',
          text: 'language gate follows the deployment defaults',
        }
      }
      const parts = input.split(/\s+/u)
      const language = parts[0]
      const register = parts[1]
      /* v8 ignore next -- a trimmed non-empty input always splits to a first token */
      if (language === undefined)
        return {
          kind: 'error',
          text: 'usage: /lang <off|inherit|languageId> [colloquial|formal]',
        }
      if (
        register !== undefined &&
        register !== 'colloquial' &&
        register !== 'formal' &&
        register !== 'any'
      ) {
        return {
          kind: 'error',
          text: `unknown register "${register}" (available: colloquial, formal, any)`,
        }
      }
      const request: Omit<LangGateSelectionRequest, 'sessionId'> = {
        enabled: true,
        language,
        ...(register === undefined ? {} : { register }),
      }
      const next = this.set(session, request)
      /* v8 ignore next -- runLangCommand always requests an explicit language, so the recorded selection carries it */
      return {
        kind: 'success',
        text: `language gate ${next.language ?? language}`,
      }
    } catch (error: unknown) {
      return { kind: 'error', text: languageError(error) }
    }
  }
}

/** Longest payload the judge record retains. */
const JUDGE_TEXT_LIMIT = 2000

/** Upper bound on remembered directive needs; the least recently recorded entry is evicted first. */
const NEED_RECORD_LIMIT = 512

export default OutputLanguageGate
