/**
 * General-settings language-gate section: the deployment defaults, the
 * per-model check scope, and the workspace patterns, one settings card per
 * topic. Current-Session switches remain on the composer chip.
 */

import { useEffect, useState } from 'react'
import clsx from 'clsx'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type {
  InjectFace,
  PropsLocale,
  PropsRuntime,
} from '@deepseek-ai/dsh-client-ui-slots'
import {
  Checkbox,
  IconChevronDownOutlineRegular,
  Input,
  Menu,
  Switch,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { MenuEntry } from '@deepseek-ai/dsh-client-ui-primitives'
import type { LangGateOption, ScopeEntry } from './contract.ts'
import {
  customSelectionOf,
  INHERIT_CHOICE,
  labelOf,
  parsePatterns,
  registerLabel,
} from './presentation.ts'
import { entryKey, type LanguageGateSettingsState } from './settings-store.ts'
import css from './LanguageGateSection.module.css'

/** Bound locale lookup the section and its helpers call. */
type SectionTranslate = PropsLocale<'settings.languageGate'>['t']

/** Registration-side business face for the section's writers. */
export interface LanguageGateSectionInjected {
  hooks: {
    /** Section snapshot bound by the renderer as useLanguageGate. */
    languageGate: SnapshotStore<LanguageGateSettingsState>
  }
  /** Load the descriptor, catalog, and model list when the page first renders. */
  load: () => Promise<void>
  /** Persist the deployment-wide switch. */
  setEnabled: (enabled: boolean) => Promise<void>
  /** Persist the deployment default language pair. */
  selectDefault: (id: string) => Promise<void>
  /** Add or remove one model's check-scope entry. */
  toggleModel: (provider: string, model: string) => Promise<void>
  /** Set one entry's language pair; null inherits the deployment default. */
  setEntryLanguage: (key: string, pairId: string | null) => Promise<void>
  /** Toggle one check id in one entry's enabled list. */
  toggleEntryCheck: (key: string, id: string) => Promise<void>
  /** Persist the workspace directory globs. */
  setWorkspaces: (values: readonly string[]) => Promise<void>
}

/** Full component props. */
export type LanguageGateSectionProps = PropsRuntime<'settings.section'> &
  PropsLocale<'settings.languageGate'> &
  InjectFace<LanguageGateSectionInjected>

/**
 * One settings-card heading: the green accent bar beside the title and the
 * optional tertiary description line beneath it.
 * @param props.title - the card's localized heading.
 * @param props.description - the card's localized description line, when the card has one.
 * @returns the heading block.
 */
function CardHead({ title, description }: {
  title: string
  description?: string
}) {
  return (
    <div className={css.cardHead}>
      <div className={css.cardTitleRow}>
        <span className={css.cardBar} aria-hidden="true" />
        <h3 className={css.cardTitle}>{title}</h3>
      </div>
      {description !== undefined && (
        <p className={css.cardDesc}>{description}</p>
      )}
    </div>
  )
}

/**
 * One entry's language-pair picker: inherit the deployment default or pick
 * an advertised pair.
 * @param props.entry - the checked model's scope entry.
 * @param props.options - every advertised language pair.
 * @param props.disabled - whether the control refuses changes.
 * @param props.open - whether the picker menu is open.
 * @param props.onToggle - toggle the picker menu.
 * @param props.onSelect - the chosen pair id, or null to inherit.
 * @param props.t - bound locale lookup.
 * @returns the picker button with its menu.
 */
function EntryLanguagePicker({
  entry,
  options,
  disabled,
  open,
  onToggle,
  onSelect,
  t,
}: {
  entry: ScopeEntry
  options: readonly LangGateOption[]
  disabled: boolean
  open: boolean
  onToggle: () => void
  onSelect: (pairId: string | null) => void
  t: SectionTranslate
}) {
  const match = options.find(
    option =>
      option.language === entry.language && option.register === entry.register,
  )
  const items: MenuEntry[] = [
    { id: INHERIT_CHOICE, label: t('scope.inheritLanguage') },
    ...options.map(option => ({ id: option.id, label: option.label })),
  ]
  const selectedId =
    match?.id ?? (entry.language === undefined ? INHERIT_CHOICE : undefined)
  const label =
    match?.label ??
    (entry.language === undefined
      ? t('scope.inheritLanguage')
      : `${entry.language} ${registerLabel(entry.register ?? 'any', t)}`)
  return (
    <Menu
      open={open}
      onClose={() => {
        onToggle()
      }}
      items={items}
      selectedId={selectedId}
      onSelect={(id) => {
        onToggle()
        onSelect(id === INHERIT_CHOICE ? null : id)
      }}
      align="start"
      portal
      anchor={
        <button
          type="button"
          className={clsx(css.selector, css.entrySelector)}
          aria-label={t('scope.entryLanguage')}
          aria-haspopup="menu"
          aria-expanded={open}
          disabled={disabled}
          onClick={onToggle}
        >
          {label}
          <IconChevronDownOutlineRegular className={css.chevron} />
        </button>
      }
    />
  )
}

/** One workspace-pattern field holding a comma-or-space separated draft. */
function WorkspacesField({
  placeholder,
  value,
  disabled,
  onCommit,
}: {
  placeholder: string
  value: readonly string[]
  disabled: boolean
  onCommit: (values: string[]) => void
}) {
  const serialized = value.join(', ')
  const [draft, setDraft] = useState(serialized)
  const [lastSerialized, setLastSerialized] = useState(serialized)
  // Resync the draft only when the stored value changes underneath the field,
  // never while the user types a draft the store has not accepted yet.
  if (serialized !== lastSerialized) {
    setLastSerialized(serialized)
    setDraft(serialized)
  }
  const commit = (): void => {
    const parsed = parsePatterns(draft)
    setDraft(parsed.join(', '))
    onCommit(parsed)
  }
  return (
    <Input
      className={css.fieldControl as string}
      value={draft}
      placeholder={placeholder}
      disabled={disabled}
      onChange={(event) => {
        setDraft(event.target.value)
      }}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault()
          commit()
        }
      }}
    />
  )
}

/**
 * Render the language-gate settings section: defaults, per-model check scope,
 * and workspace patterns, one card per topic.
 * @param props - composed slot props.
 * @returns the section, or null when the host exposes no gate settings.
 */
export function LanguageGateSection({
  load,
  setEnabled,
  selectDefault,
  toggleModel,
  setEntryLanguage,
  toggleEntryCheck,
  setWorkspaces,
  useLanguageGate,
  t,
}: LanguageGateSectionProps) {
  const state = useLanguageGate(snapshot => snapshot)
  const [openMenu, setOpenMenu] = useState<string | null>(null)

  useEffect(() => {
    void load()
  }, [load])

  if (state.status === 'unavailable') return null
  const busy = state.status === 'loading' || state.status === 'saving'
  const disabled = busy || !state.writable
  const selected = state.options.find(
    option => option.id === state.selectionId,
  )
  const selectionLabel =
    state.status === 'loading'
      ? t('loading')
      : selected !== undefined
        ? selected.label
        : labelOf(
          state.selectionId,
          customSelectionOf(state.selectionId),
          state.options,
          t,
        )
  const defaultItems: MenuEntry[] = state.options.map(option => ({
    id: option.id,
    label: option.label,
  }))
  const legacyPatternGroups: string[] = []
  if (state.providers.length > 0) {
    legacyPatternGroups.push(state.providers.join(', '))
  }
  if (state.models.length > 0) {
    legacyPatternGroups.push(state.models.join(', '))
  }
  const legacyPatterns = legacyPatternGroups.join(' / ')

  return (
    <div className={css.page}>
      <div className={css.pageHeader}>
        <h2 className={css.pageTitle}>{t('nav')}</h2>
        <p className={css.pageIntro}>{t('description')}</p>
      </div>
      {state.error !== null && (
        <div className={css.error} role="alert">
          {state.error || t('saveFailed')}
        </div>
      )}
      <section className={css.card}>
        <CardHead
          title={t('defaults.title')}
          description={t('defaults.description')}
        />
        <div className={css.rows}>
          <div className={css.row}>
            <span className={css.rowTitle}>{t('enabled')}</span>
            <Switch
              checked={state.enabled}
              onChange={(next) => {
                void setEnabled(next)
              }}
              label={t('enabled')}
              disabled={disabled}
            />
          </div>
          <div className={css.row}>
            <span className={css.rowTitle}>{t('language')}</span>
            <Menu
              open={openMenu === 'default'}
              onClose={() => {
                setOpenMenu(null)
              }}
              items={defaultItems}
              selectedId={state.selectionId}
              onSelect={(id) => {
                setOpenMenu(null)
                if (id === state.selectionId) return
                void selectDefault(id)
              }}
              align="end"
              portal
              anchor={
                <button
                  type="button"
                  className={css.selector}
                  aria-label={t('language')}
                  aria-haspopup="menu"
                  aria-expanded={openMenu === 'default'}
                  disabled={disabled || state.options.length === 0}
                  onClick={() => {
                    setOpenMenu(value =>
                      value === 'default' ? null : 'default',
                    )
                  }}
                >
                  {selectionLabel}
                  <IconChevronDownOutlineRegular className={css.chevron} />
                </button>
              }
            />
          </div>
        </div>
      </section>
      <section className={css.card}>
        <CardHead
          title={t('scope.title')}
          description={t('scope.description')}
        />
        {state.entries.length === 0 &&
          (state.providers.length > 0 || state.models.length > 0) && (
          <div className={css.hint}>
            {t('scope.legacyActive', { patterns: legacyPatterns })}
          </div>
        )}
        {state.modelError !== null && (
          <div className={css.error} role="alert">
            {state.modelError}
          </div>
        )}
        {state.modelLoading && (
          <div className={css.hint}>{t('scope.modelsLoading')}</div>
        )}
        {!state.modelLoading &&
          state.modelError === null &&
          state.modelGroups.length === 0 && (
          <div className={css.hint}>{t('scope.modelsEmpty')}</div>
        )}
        <div className={css.groups}>
          {state.modelGroups.map(group => (
            <div key={group.id} className={css.group}>
              <div className={css.groupName}>{group.name}</div>
              <div className={css.models}>
                {group.models.map((model) => {
                  const key = entryKey(group.id, model.id)
                  const entry = state.entries.find(
                    row => row.provider === group.id && row.model === model.id,
                  )
                  return (
                    <div key={key} className={css.modelBlock}>
                      <Checkbox
                        className={css.modelCheckbox}
                        checked={entry !== undefined}
                        onChange={() => {
                          void toggleModel(group.id, model.id)
                        }}
                        label={model.name}
                        disabled={disabled}
                      />
                      {entry !== undefined && (
                        <div className={css.details}>
                          <div className={css.detailRow}>
                            <span className={css.detailLabel}>
                              {t('scope.entryLanguage')}
                            </span>
                            <EntryLanguagePicker
                              entry={entry}
                              options={state.options}
                              disabled={disabled}
                              open={openMenu === key}
                              onToggle={() => {
                                setOpenMenu(value => (value === key ? null : key))
                              }}
                              onSelect={(pairId) => {
                                void setEntryLanguage(key, pairId)
                              }}
                              t={t}
                            />
                          </div>
                          <div className={css.checks}>
                            <div className={css.checksTitle}>
                              {t('checks.title')}
                            </div>
                            {state.availableChecks.length === 0 ? (
                              <div className={css.hint}>{t('checks.empty')}</div>
                            ) : (
                              <div className={css.checksList}>
                                {state.availableChecks.map(id => (
                                  <Checkbox
                                    key={id}
                                    checked={entry.enable?.includes(id) === true}
                                    onChange={() => {
                                      void toggleEntryCheck(key, id)
                                    }}
                                    label={id}
                                    disabled={disabled}
                                  />
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
        {state.entries.length > 0 &&
          (state.providers.length > 0 || state.models.length > 0) && (
          <div className={css.hint}>{t('scope.legacyPatterns')}</div>
        )}
      </section>
      <section className={css.card}>
        <CardHead title={t('scope.workspaces')} />
        <label className={css.row}>
          <span className={css.rowDesc}>{t('workspaces.description')}</span>
          <WorkspacesField
            placeholder={t('scope.workspacesPlaceholder')}
            value={state.workspaces}
            disabled={disabled}
            onCommit={(values) => {
              void setWorkspaces(values)
            }}
          />
        </label>
      </section>
    </div>
  )
}
