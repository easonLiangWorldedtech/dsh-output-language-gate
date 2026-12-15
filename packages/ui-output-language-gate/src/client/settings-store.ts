/**
 * Controller for the General-settings language-gate section: the defaults
 * section's switch and default pair, the check-scope section's per-model
 * entries, and the workspace patterns. The descriptor comes from the shared
 * describe mirror, the selectable pairs and advertised checks from the
 * gate's catalog, the model list from the Host session catalog, and writes
 * go through the Host Settings API and fold their answer back into the
 * mirror.
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {
  SettingsNamespaceView,
  SettingsPathOpView,
} from '@deepseek-ai/dsh-api-remotes/client'
import type { ModelProviderGroup } from '@deepseek-ai/dsh-api-settings-controller/types'
import {
  createSnapshotStore,
  type SnapshotStore,
} from '@deepseek-ai/dsh-client-store'
import type { SettingsDescribeFace } from '@deepseek-ai/dsh-client-ui-settings/client'
import type { LangGateCatalogDirectory } from './catalog.ts'
import {
  LANG_GATE_FIELDS,
  LANG_GATE_SETTINGS_NS,
  type LangGateCatalog,
  type LangGateOption,
  type RegisterKind,
  type ScopeEntry,
  type SelectionRegister,
} from './contract.ts'
import { customChoiceId, INHERIT_CHOICE } from './presentation.ts'

/** Shared snapshot behind the settings section's controls. */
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
  /** Legacy provider route patterns; kept while per-model entries exist. */
  providers: readonly string[]
  /** Legacy model route patterns; kept while per-model entries exist. */
  models: readonly string[]
  /** Per-model check-scope entries written through `scope.entries`. */
  entries: readonly ScopeEntry[]
  /** Workspace directory patterns narrowing which Sessions the gate checks. */
  workspaces: readonly string[]
  /** Enabled check ids from the deployment's `enable` list. */
  checks: readonly string[]
  /** Every check id the current Host catalog advertises. */
  availableChecks: readonly string[]
  /** Provider groups from the Host model catalog. */
  modelGroups: readonly ModelProviderGroup[]
  /** Model catalog read failure; the settings state stays usable. */
  modelError: string | null
  /** A model catalog read is in flight. */
  modelLoading: boolean
  revision: number
}

/** Host fields the section reads and writes inside the gate's settings namespace. */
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
    /** Per-model entries; the wire value is validated before use. */
    entries?: SettingsNamespaceView['value']
  }
}

/**
 * Resolve the check ids a catalog advertises. A Host generation that predates
 * the checks field exposes none, so the read tolerates its absence.
 * @param catalog - the process catalog; only its checks field is read.
 * @returns the advertised check ids, empty when the Host exposes none.
 */
export function availableChecksOf(
  catalog: { checks?: readonly string[] } & Partial<LangGateCatalog>,
): readonly string[] {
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
): {
  enabled: boolean
  selectionId: string
  options: readonly LangGateOption[]
} {
  const value = view.value as LanguageGateDefaults
  const language = value.defaultLanguage ?? catalog.defaultLanguage
  const register = value.defaultRegister ?? catalog.defaultRegister
  const match = catalog.options.find(
    option => option.language === language && option.register === register,
  )
  return {
    enabled: value.enabled ?? catalog.enabled,
    selectionId: match?.id ?? customChoiceId(language, register),
    options: catalog.options,
  }
}

/**
 * Stable identity of one scope entry: the provider and model pair.
 * @param provider - the entry's provider route id.
 * @param model - the entry's model id.
 * @returns a key safe for any string content.
 */
export function entryKey(provider: string, model: string): string {
  return JSON.stringify([provider, model])
}

/**
 * Validate the wire `scope.entries` value into scope entries.
 * @param value - the raw JSON value the settings document carries.
 * @returns entries with a string provider and model; malformed rows are dropped.
 */
export function scopeEntriesOf(
  value: SettingsNamespaceView['value'] | undefined,
): ScopeEntry[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item): ScopeEntry[] => {
    if (item === null || typeof item !== 'object' || Array.isArray(item))
      return []
    const provider = item.provider
    const model = item.model
    if (typeof provider !== 'string' || typeof model !== 'string') return []
    const language = item.language
    const register = item.register
    const enable = item.enable
    const ids = Array.isArray(enable)
      ? enable.filter((id): id is string => typeof id === 'string')
      : []
    return [
      {
        provider,
        model,
        ...(typeof language === 'string' ? { language } : {}),
        ...(register === 'colloquial' ||
        register === 'formal' ||
        register === 'any'
          ? { register }
          : {}),
        ...(ids.length > 0 ? { enable: ids } : {}),
      },
    ]
  })
}

/** Serialize scope entries for the write; optional fields ride only when set. */
function serializeEntries(
  entries: readonly ScopeEntry[],
): SettingsNamespaceView['value'][] {
  return entries.map((entry) => {
    const row: {
      provider: string
      model: string
      language?: string
      register?: RegisterKind
      enable?: string[]
    } = {
      provider: entry.provider,
      model: entry.model,
    }
    if (entry.language !== undefined) row.language = entry.language
    if (entry.register !== undefined) row.register = entry.register
    if (entry.enable !== undefined) row.enable = [...entry.enable]
    return row
  })
}

/** Controller deriving the section from the shared mirror and writing through it. */
export class LanguageGateSettingsController {
  /** Section snapshot consumed through a bound selector hook. */
  readonly store: SnapshotStore<LanguageGateSettingsState> =
    createSnapshotStore({
      status: 'idle',
      error: null,
      writable: false,
      enabled: true,
      selectionId: INHERIT_CHOICE,
      options: [],
      providers: [],
      models: [],
      entries: [],
      workspaces: [],
      checks: [],
      availableChecks: [],
      modelGroups: [],
      modelError: null,
      modelLoading: false,
      revision: 0,
    })

  private following: (() => void) | undefined
  private followingCatalog: (() => void) | undefined
  private saving = false
  private disposed = false
  private modelsInFlight: Promise<void> | undefined

  /**
   * @param describeFace - the shared mirror's read/fold face.
   * @param ctx - the section plugin's context, whose `remote.settings` writes
   * the defaults and whose `remote.session` answers the model catalog.
   * @param catalog - the shared language directory.
   */
  constructor(
    private readonly describeFace: SettingsDescribeFace,
    private readonly ctx: ClientContext,
    private readonly catalog: Pick<LangGateCatalogDirectory, 'store' | 'load'>,
  ) {}

  /**
   * Begin following the mirror and the catalog, then reflect their current
   * answer and read the Host model catalog.
   * @returns settlement once the snapshot reflects the settings and catalog.
   */
  async load(): Promise<void> {
    if (this.disposed) return
    this.following ??= this.describeFace.subscribe(() => {
      this.derive()
    })
    this.followingCatalog ??= this.catalog.store.subscribe(() => {
      this.derive()
      void this.deriveModels()
    })
    this.store.update((state) => {
      state.status = 'loading'
      state.error = null
      state.modelError = null
    })
    await this.describeFace.ensure()
    try {
      await this.catalog.load()
    } catch (error) {
      this.fail(error)
      return
    }
    this.derive()
    await this.deriveModels()
  }

  /**
   * Persist the deployment-wide gate switch.
   * @param enabled - the next switch value.
   * @returns nothing; {@link store} carries success or failure.
   */
  async setEnabled(enabled: boolean): Promise<void> {
    await this.write([
      { op: 'set', path: LANG_GATE_FIELDS.enabled, value: enabled },
    ])
  }

  /**
   * Persist the deployment default language pair.
   * @param id - an advertised pair id; unknown ids are ignored.
   * @returns nothing; {@link store} carries success or failure.
   */
  async selectDefault(id: string): Promise<void> {
    const option = this.store
      .getSnapshot()
      .options.find(entry => entry.id === id)
    if (option === undefined) return
    await this.write([
      {
        op: 'set',
        path: LANG_GATE_FIELDS.defaultLanguage,
        value: option.language,
      },
      {
        op: 'set',
        path: LANG_GATE_FIELDS.defaultRegister,
        value: option.register,
      },
    ])
  }

  /**
   * Add or remove one model's check-scope entry.
   * @param provider - the model's provider route id.
   * @param model - the model id within the provider.
   * @returns nothing; {@link store} carries success or failure.
   */
  async toggleModel(provider: string, model: string): Promise<void> {
    const entries = this.store.getSnapshot().entries
    const existing = entries.find(
      entry => entry.provider === provider && entry.model === model,
    )
    const next =
      existing === undefined
        ? [...entries, { provider, model }]
        : entries.filter(
          entry => !(entry.provider === provider && entry.model === model),
        )
    await this.writeEntries(next)
  }

  /**
   * Set one entry's language pair; a null pair inherits the deployment default.
   * @param key - the entry identity from {@link entryKey}.
   * @param pairId - an advertised pair id, or null to inherit.
   * @returns nothing; {@link store} carries success or failure.
   */
  async setEntryLanguage(key: string, pairId: string | null): Promise<void> {
    const entries = this.store.getSnapshot().entries
    const target = entries.find(
      entry => entryKey(entry.provider, entry.model) === key,
    )
    if (target === undefined) return
    const option =
      pairId === null
        ? undefined
        : this.store.getSnapshot().options.find(entry => entry.id === pairId)
    const updated: ScopeEntry = {
      provider: target.provider,
      model: target.model,
      ...(option !== undefined
        ? { language: option.language, register: option.register }
        : {}),
      ...(target.enable !== undefined ? { enable: target.enable } : {}),
    }
    await this.writeEntries(
      entries.map(entry =>
        entryKey(entry.provider, entry.model) === key ? updated : entry,
      ),
    )
  }

  /**
   * Toggle one check id in one entry's enabled list; an empty list inherits
   * the deployment's enabled list.
   * @param key - the entry identity from {@link entryKey}.
   * @param id - the check id to add or remove.
   * @returns nothing; {@link store} carries success or failure.
   */
  async toggleEntryCheck(key: string, id: string): Promise<void> {
    const entries = this.store.getSnapshot().entries
    const target = entries.find(
      entry => entryKey(entry.provider, entry.model) === key,
    )
    if (target === undefined) return
    const current = target.enable ?? []
    const next = current.includes(id)
      ? current.filter(check => check !== id)
      : [...current, id]
    const updated: ScopeEntry = {
      provider: target.provider,
      model: target.model,
      ...(target.language !== undefined ? { language: target.language } : {}),
      ...(target.register !== undefined ? { register: target.register } : {}),
      ...(next.length > 0 ? { enable: next } : {}),
    }
    await this.writeEntries(
      entries.map(entry =>
        entryKey(entry.provider, entry.model) === key ? updated : entry,
      ),
    )
  }

  /**
   * Persist the workspace directory patterns.
   * @param values - the parsed, deduplicated directory globs.
   * @returns nothing; {@link store} carries success or failure.
   */
  async setWorkspaces(values: readonly string[]): Promise<void> {
    await this.write([
      { op: 'set', path: LANG_GATE_FIELDS.workspaces, value: [...values] },
    ])
  }

  /** Stop following both sources; later publishes leave the snapshot alone. */
  dispose(): void {
    this.disposed = true
    this.following?.()
    this.following = undefined
    this.followingCatalog?.()
    this.followingCatalog = undefined
  }

  private async writeEntries(entries: readonly ScopeEntry[]): Promise<void> {
    await this.write([
      {
        op: 'set',
        path: LANG_GATE_FIELDS.entries,
        value: serializeEntries(entries),
      },
    ])
  }

  private async write(
    operations: readonly SettingsPathOpView[],
  ): Promise<void> {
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
      response = await this.ctx.remote.settings.mutate(
        LANG_GATE_SETTINGS_NS,
        [...operations],
        view.revision,
      )
    } catch (error) {
      // A rejected write is a failed save, not an unhandled rejection: the
      // section keeps its last readable state and names the failure.
      this.fail(error)
      return
    } finally {
      // Cleared before the fold below, whose publish reaches `derive` through
      // this section's own subscription and is skipped while a save is pending.
      this.saving = false
    }
    if (!response.ok) {
      this.fail(response.error)
      return
    }
    this.describeFace.acceptView(response.value)
  }

  private view(): SettingsNamespaceView | undefined {
    return this.describeFace
      .getSnapshot()
      .view?.namespaces.find(entry => entry.ns === LANG_GATE_SETTINGS_NS)
  }

  private derive(): void {
    if (this.disposed || this.saving) return
    const mirrored = this.describeFace.getSnapshot()
    if (mirrored.view === undefined) {
      // A held failure with no answer is a failed section; without one the
      // read is still in flight and the section keeps its loading state.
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
        state.entries = []
        state.workspaces = []
        state.checks = []
        state.availableChecks = []
        state.modelGroups = []
        state.modelError = null
        state.modelLoading = false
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
        state.entries = scopeEntriesOf(scope.entries)
        state.workspaces = scope.workspaces ?? []
        state.checks = value.enable ?? []
        state.availableChecks = availableChecksOf(catalog)
        state.revision = view.revision
      })
    } catch (error) {
      this.fail(error)
    }
  }

  /**
   * Read the Host model catalog into the snapshot. A failure isolates to
   * `modelError`; the settings state stays usable.
   * @returns settlement once this read's answer is published.
   */
  private async deriveModels(): Promise<void> {
    if (this.disposed) return
    this.modelsInFlight ??= this.readModelsInto()
    await this.modelsInFlight
  }

  private async readModelsInto(): Promise<void> {
    this.store.update((state) => {
      state.modelLoading = true
    })
    const result = await this.readModels()
    this.modelsInFlight = undefined
    if (this.disposed) return
    this.store.update((state) => {
      state.modelLoading = false
      state.modelGroups = result.groups
      state.modelError = result.error
    })
  }

  private async readModels(): Promise<{
    groups: readonly ModelProviderGroup[]
    error: string | null
  }> {
    try {
      const response = await this.ctx.remote.models.catalog()
      if (!response.ok)
        return {
          groups: [],
          error: `${response.error.code}: ${response.error.message}`,
        }
      return { groups: response.value.groups, error: null }
    } catch (error) {
      return {
        groups: [],
        error: error instanceof Error ? error.message : String(error),
      }
    }
  }

  private fail(error: unknown): void {
    this.store.update((state) => {
      state.status = 'error'
      state.error = error instanceof Error ? error.message : String(error)
    })
  }
}
