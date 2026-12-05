/**
 * Language-check preference row: the deployment-wide switch and the default
 * language pair for Sessions that inherit defaults. Current-Session switches
 * remain on the composer chip.
 */

import { useEffect, useState } from 'react'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { IconChevronDownOutlineRegular, Menu, Switch } from '@deepseek-ai/dsh-client-ui-primitives'
import type { MenuEntry } from '@deepseek-ai/dsh-client-ui-primitives'
import { customSelectionOf, labelOf } from './presentation.ts'
import type { LanguageGateSettingsState } from './settings-store.ts'
import css from './LanguageRow.module.css'

/** Registration-side business face for the host-backed defaults. */
export interface LanguageRowInjected {
  hooks: {
    /** Defaults snapshot bound by the renderer as useLanguageGate. */
    languageGate: SnapshotStore<LanguageGateSettingsState>
  }
  /** Load the descriptor and catalog when the row first renders. */
  load: () => Promise<void>
  /** Persist the deployment-wide switch. */
  setEnabled: (enabled: boolean) => Promise<void>
  /** Persist the deployment default language pair. */
  selectDefault: (id: string) => Promise<void>
}

/** Full component props. */
export type LanguageRowProps =
  PropsRuntime<'settings.general.item'>
  & PropsLocale<'settings.languageGate'>
  & InjectFace<LanguageRowInjected>

/**
 * Render the deployment-wide language-check defaults.
 * @param props - composed slot props.
 * @returns the row, or null when the host exposes no gate settings.
 */
export function LanguageRow({ load, setEnabled, selectDefault, useLanguageGate, t }: LanguageRowProps) {
  const state = useLanguageGate(snapshot => snapshot)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    void load()
  }, [load])

  if (state.status === 'unavailable') return null
  const busy = state.status === 'loading' || state.status === 'saving'
  const selected = state.options.find(option => option.id === state.selectionId)
  const selectionLabel = state.status === 'loading'
    ? t('loading')
    : selected !== undefined ? selected.label
      : labelOf(state.selectionId, customSelectionOf(state.selectionId), state.options, t)
  const description: string = state.error === null ? t('description') : (state.error || t('saveFailed'))
  const items: MenuEntry[] = state.options.map(option => ({ id: option.id, label: option.label }))

  return (
    <div className={css.row}>
      <div className={css.rowText}>
        <div className={css.title}>{t('title')}</div>
        <div className={css.desc} role={state.error === null ? undefined : 'alert'}>{description}</div>
      </div>
      <div className={css.controls}>
        <Switch
          checked={state.enabled}
          onChange={(next) => { void setEnabled(next) }}
          label={t('enabled')}
          disabled={busy || !state.writable}
        />
        <Menu
          open={open}
          onClose={() => { setOpen(false) }}
          items={items}
          selectedId={state.selectionId}
          onSelect={(id) => {
            setOpen(false)
            if (id === state.selectionId) return
            void selectDefault(id)
          }}
          align="end"
          portal
          anchor={(
            <button
              type="button"
              className={css.selector}
              aria-label={t('language')}
              aria-haspopup="menu"
              aria-expanded={open}
              disabled={busy || !state.writable || state.options.length === 0}
              onClick={() => { setOpen(value => !value) }}
            >
              {selectionLabel}
              <IconChevronDownOutlineRegular className={css.chevron} />
            </button>
          )}
        />
      </div>
    </div>
  )
}
