/**
 * Check-scope preference row: the provider, model, and workspace patterns that
 * narrow which Sessions the gate checks, plus the reply checks the deployment
 * enables. The deployment-wide switch and default pair stay on the sibling row.
 */

import { useEffect, useState } from 'react'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { Checkbox, Input } from '@deepseek-ai/dsh-client-ui-primitives'
import { parsePatterns } from './presentation.ts'
import type { LanguageGatePatternKind, LanguageGateSettingsState } from './settings-store.ts'
import css from './LanguageScopeRow.module.css'

/** Registration-side business face for the scope and check writers. */
export interface LanguageScopeRowInjected {
  hooks: {
    /** Shared defaults snapshot bound by the renderer as useLanguageGate. */
    languageGate: SnapshotStore<LanguageGateSettingsState>
  }
  /** Load the descriptor and catalog when the row first renders. */
  load: () => Promise<void>
  /** Persist one scope pattern list. */
  setPatterns: (kind: LanguageGatePatternKind, values: readonly string[]) => Promise<void>
  /** Toggle one check id in the enabled list. */
  toggleCheck: (id: string) => Promise<void>
}

/** Full component props. */
export type LanguageScopeRowProps =
  PropsRuntime<'settings.general.item'>
  & PropsLocale<'settings.languageGate'>
  & InjectFace<LanguageScopeRowInjected>

/** One labeled pattern field holding a comma-or-space separated draft. */
function PatternField({ label, placeholder, value, disabled, onCommit }: {
  label: string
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
    <label className={css.field}>
      <span className={css.fieldLabel}>{label}</span>
      <Input
        className={css.fieldControl as string}
        value={draft}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(event) => { setDraft(event.target.value) }}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            commit()
          }
        }}
      />
    </label>
  )
}

/**
 * Render the check-scope patterns and the enabled reply checks.
 * @param props - composed slot props.
 * @returns the row, or null when the host exposes no gate settings.
 */
export function LanguageScopeRow({ load, setPatterns, toggleCheck, useLanguageGate, t }: LanguageScopeRowProps) {
  const state = useLanguageGate(snapshot => snapshot)

  useEffect(() => {
    void load()
  }, [load])

  if (state.status === 'unavailable') return null
  const busy = state.status === 'loading' || state.status === 'saving'
  const disabled = busy || !state.writable
  const description: string = state.error === null ? t('scope.description') : (state.error || t('saveFailed'))

  return (
    <div className={css.row}>
      <div className={css.rowText}>
        <div className={css.title}>{t('scope.title')}</div>
        <div className={css.desc} role={state.error === null ? undefined : 'alert'}>{description}</div>
      </div>
      <div className={css.fields}>
        <PatternField
          label={t('scope.providers')}
          placeholder={t('scope.providersPlaceholder')}
          value={state.providers}
          disabled={disabled}
          onCommit={(values) => { void setPatterns('providers', values) }}
        />
        <PatternField
          label={t('scope.models')}
          placeholder={t('scope.modelsPlaceholder')}
          value={state.models}
          disabled={disabled}
          onCommit={(values) => { void setPatterns('models', values) }}
        />
        <PatternField
          label={t('scope.workspaces')}
          placeholder={t('scope.workspacesPlaceholder')}
          value={state.workspaces}
          disabled={disabled}
          onCommit={(values) => { void setPatterns('workspaces', values) }}
        />
      </div>
      <div className={css.checks} role="group" aria-label={t('checks.title')}>
        <div className={css.checksTitle}>{t('checks.title')}</div>
        <div className={css.checksList}>
          {state.availableChecks.length === 0
            ? <div className={css.checksEmpty}>{t('checks.empty')}</div>
            : state.availableChecks.map(id => (
              <Checkbox
                key={id}
                checked={state.checks.includes(id)}
                label={id}
                disabled={disabled}
                onChange={() => { void toggleCheck(id) }}
              />
            ))}
        </div>
      </div>
    </div>
  )
}
