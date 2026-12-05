/**
 * Controller for the General-settings language-check rows: the defaults row's
 * switch and default pair, and the check-scope row's pattern lists and enabled
 * checks. The descriptor comes from the shared describe mirror and the
 * selectable pairs and advertised checks from the gate's catalog; writes go
 * through the Host Settings API and fold their answer back into the mirror.
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { SettingsNamespaceView, SettingsPathOpView } from '@deepseek-ai/dsh-api-remotes/client'
import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { SettingsDescribeFace } from '@deepseek-ai/dsh-client-ui-settings/client'
import type { LangGateCatalogDirectory } from './catalog.ts'
import {
  LANG_GATE_FIELDS, LANG_GATE_SETTINGS_NS,
  type LangGateCatalog, type LangGateOption, type SelectionRegister,
} from './contract.ts'
import { customChoiceId, INHERIT_CHOICE } from './presentation.ts'

/** Shared snapshot behind the defaults and check-scope rows. */
export interface LanguageGateSettingsState {
  status: 'idle' | 'loading' | 'ready' | 'saving' | 'unavailable' | 'error'
  error: string | null
  writable: boolean
  /** Effective deployment-wide switch for the gate. */
  enabled: boolean
  /** `__inherit`, an advertised pair id, or a custom pair id the deployment defaults to. */
  selectionId: string
  /** Every advertised language-and-register pair. */
  options: readonly LangGateOption[]
  /** Provider route patterns narrowing which Sessions the gate checks. */
  providers: readonly string[]
  /** Model route patterns narrowing which Sessions the gate checks. */
  models: readonly string[]
  /** Workspace directory patterns narrowing which Sessions the gate checks. */
  workspaces: readonly string[]
  /** Enabled check ids from the deployment's `enable` list. */
  checks: readonly string[]
  /** Every check id the current Host catalog advertises. */
  availableChecks: readonly string[]
  revision: number
}

/** Host fields the row reads and writes inside the gate's settings namespace. */
interface LanguageGateDefaults {
  enabled?: boolean
  defaultLanguage?: string | null
  defaultRegister?: SelectionRegister | null
  /** Enabled check ids; absent before the deployment enables any. */
  enable?: readonly string[]
  /** Session-route and workspace scope; an absent field narrows nothing. */
  scope?: {
    providers?: readonly string[]
    models?: readonly string[]
    workspaces?: readonly string[]
  }
}

/** The three scope pattern lists the row writes. */
export type LanguageGatePatternKind = 'providers' | 'models' | 'workspaces'

/**
 * Resolve the check ids a catalog advertises. A Host generation that predates
 * the checks field exposes none, so the read tolerates its absence.
 * @param catalog - the process catalog; only its checks field is read.
 * @returns the advertised check ids, empty when the Host exposes none.
 */
export function availableChecksOf(catalog: { checks?: readonly string[] } & Partial<LangGateCatalog>): readonly string[] {
  return catalog.checks ?? []
}

/**
 * Resolve the deployment defaults from one settings view.
 * @param view - live configuration descriptor for the gate namespace.
 * @param catalog - advertised language pairs.
 * @returns the effective switch, the selected pair id, and the pair list.
 */
export function languageGateDefaultsOf(
  view: SettingsNamespaceView,
  catalog: LangGateCatalog,
): { enabled: boolean; selectionId: string; options: readonly LangGateOption[] } {
  const value = view.value as LanguageGateDefaults
  const language = value.defaultLanguage ?? catalog.defaultLanguage
  const register = value.defaultRegister ?? catalog.defaultRegister
  const match = catalog.options.find(option => option.language === language && option.register === register)
  return {
    enabled: value.enabled ?? catalog.enabled,
    selectionId: match?.id ?? customChoiceId(language, register),
    options: catalog.options,
  }
}

/** Controller deriving the row from the shared mirror and writing defaults through it. */
export class LanguageGateSettingsController {
  /** Row snapshot consumed through a bound selector hook. */
  readonly store: SnapshotStore<LanguageGateSettingsState> = createSnapshotStore({
    status: 'idle',
    error: null,
    writable: false,
    enabled: true,
    selectionId: INHERIT_CHOICE,
    options: [],
    providers: [],
    models: [],
    workspaces: [],
    checks: [],
    availableChecks: [],
    revision: 0,
  })

  private following: (() => void) | undefined
  private followingCatalog: (() => void) | undefined
  private saving = false
  private disposed = false

  /**
   * @param describeFace - the shared mirror's read/fold face.
   * @param ctx - the row plugin's context, whose `remote.settings` writes the defaults.
   * @param catalog - the shared language directory.
   */
  constructor(
    private readonly describeFace: SettingsDescribeFace,
    private readonly ctx: ClientContext,
    private readonly catalog: Pick<LangGateCatalogDirectory, 'store' | 'load'>,
  ) {}

  /**
   * Begin following the mirror and the catalog, then reflect their current answer.
   * @returns settlement once the snapshot reflects both sources.
   */
  async load(): Promise<void> {
    if (this.disposed) return
    this.following ??= this.describeFace.subscribe(() => { this.derive() })
    this.followingCatalog ??= this.catalog.store.subscribe(() => { this.derive() })
    this.store.update((state) => {
      state.status = 'loading'
      state.error = null
    })
    await this.describeFace.ensure()
    try { await this.catalog.load() } catch (error) { this.fail(error); return }
    this.derive()
  }

  /**
   * Persist the deployment-wide gate switch.
   * @param enabled - the next switch value.
   * @returns nothing; {@link store} carries success or failure.
   */
  async setEnabled(enabled: boolean): Promise<void> {
    await this.write([{ op: 'set', path: LANG_GATE_FIELDS.enabled, value: enabled }])
  }

  /**
   * Persist the deployment default language pair.
   * @param id - an advertised pair id; unknown ids are ignored.
   * @returns nothing; {@link store} carries success or failure.
   */
  async selectDefault(id: string): Promise<void> {
    const option = this.store.getSnapshot().options.find(entry => entry.id === id)
    if (option === undefined) return
    await this.write([
      { op: 'set', path: LANG_GATE_FIELDS.defaultLanguage, value: option.language },
      { op: 'set', path: LANG_GATE_FIELDS.defaultRegister, value: option.register },
    ])
  }

  /**
   * Persist one scope pattern list.
   * @param kind - which pattern list the write replaces.
   * @param values - the parsed, deduplicated patterns.
   * @returns nothing; {@link store} carries success or failure.
   */
  async setPatterns(kind: LanguageGatePatternKind, values: readonly string[]): Promise<void> {
    await this.write([{ op: 'set', path: LANG_GATE_FIELDS[kind], value: [...values] }])
  }

  /**
   * Toggle one check id in the deployment's enabled list.
   * @param id - the check id to add or remove.
   * @returns nothing; {@link store} carries success or failure.
   */
  async toggleCheck(id: string): Promise<void> {
    const current = this.store.getSnapshot().checks
    const next = current.includes(id)
      ? current.filter(entry => entry !== id)
      : [...current, id]
    await this.write([{ op: 'set', path: LANG_GATE_FIELDS.enable, value: next }])
  }

  /** Stop following both sources; later publishes leave the snapshot alone. */
  dispose(): void {
    this.disposed = true
    this.following?.()
    this.following = undefined
    this.followingCatalog?.()
    this.followingCatalog = undefined
  }

  private async write(operations: readonly SettingsPathOpView[]): Promise<void> {
    if (this.disposed) return
    const state = this.store.getSnapshot()
    const view = this.view()
    if (view === undefined || !state.writable || this.saving) return
    this.saving = true
    this.store.update((draft) => {
      draft.status = 'saving'
      draft.error = null
    })
    let response
    try {
      response = await this.ctx.remote.settings.mutate(LANG_GATE_SETTINGS_NS, [...operations], view.revision)
    } catch (error) {
      // A rejected write is a failed save, not an unhandled rejection: the row
      // keeps its last readable state and names the failure.
      this.fail(error)
      return
    } finally {
      // Cleared before the fold below, whose publish reaches `derive` through
      // this row's own subscription and is skipped while a save is pending.
      this.saving = false
    }
    if (!response.ok) {
      this.fail(response.error)
      return
    }
    this.describeFace.acceptView(response.value)
  }

  private view(): SettingsNamespaceView | undefined {
    return this.describeFace.getSnapshot().view?.namespaces.find(entry => entry.ns === LANG_GATE_SETTINGS_NS)
  }

  private derive(): void {
    if (this.disposed || this.saving) return
    const mirrored = this.describeFace.getSnapshot()
    if (mirrored.view === undefined) {
      // A held failure with no answer is a failed row; without one the read is
      // still in flight and the row keeps its loading state.
      if (mirrored.error !== null) this.fail(new Error(mirrored.error))
      return
    }
    const view = this.view()
    if (view === undefined) {
      this.store.update((state) => {
        state.status = 'unavailable'
        state.writable = false
        state.enabled = true
        state.selectionId = INHERIT_CHOICE
        state.options = []
        state.providers = []
        state.models = []
        state.workspaces = []
        state.checks = []
        state.availableChecks = []
      })
      return
    }
    try {
      const catalog = this.catalog.store.getSnapshot().value
      if (catalog === null) return
      const resolved = languageGateDefaultsOf(view, catalog)
      const value = view.value as LanguageGateDefaults
      const scope = value.scope ?? {}
      const { writable } = mirrored.view
      this.store.update((state) => {
        state.status = 'ready'
        state.error = null
        state.writable = writable
        state.enabled = resolved.enabled
        state.selectionId = resolved.selectionId
        state.options = resolved.options
        state.providers = scope.providers ?? []
        state.models = scope.models ?? []
        state.workspaces = scope.workspaces ?? []
        state.checks = value.enable ?? []
        state.availableChecks = availableChecksOf(catalog)
        state.revision = view.revision
      })
    } catch (error) {
      this.fail(error)
    }
  }

  private fail(error: unknown): void {
    this.store.update((state) => {
      state.status = 'error'
      state.error = error instanceof Error ? error.message : String(error)
    })
  }
}
