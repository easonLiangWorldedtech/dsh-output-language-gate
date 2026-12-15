/**
 * Composer language-check chip: shows the Session's effective language pair
 * and switches it through the Host Remote. The pick is optimistic; a rejected
 * write reverts the label and reports the failure beside the trigger.
 */

import { useCallback, useState } from 'react'
import clsx from 'clsx'
import {
  IconChevronDownOutlineRegular,
  Menu,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { MenuEntry } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type {
  HostObservable,
  InjectFace,
  PropsLocale,
  PropsRuntime,
} from '@deepseek-ai/dsh-client-ui-slots/client'
import type { SessionId } from '@deepseek-ai/dsh-api-remotes/client'
// Type-only: pulls the conversation-owned composer slot declaration and the
// standard Session projection hook into this package's Client face.
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { LangGateCatalogState } from './catalog.ts'
import type {
  LangGateOption,
  LangGateSelection,
  LangGateSelectionWrite,
} from './contract.ts'
import { LANGUAGE_GATE_NS } from './locales.ts'
import {
  choiceOf,
  INHERIT_CHOICE,
  labelOf,
  OFF_CHOICE,
  selectionOf,
} from './presentation.ts'
import css from './LanguageChip.module.css'

/** Business face injected by the gate package's chip registration. */
export interface LanguageChipInjected {
  hooks: {
    /** One process catalog shared with the settings row. */
    catalog: HostObservable<LangGateCatalogState>
  }
  /** Write one Session selection through the Host Remote. */
  select: (
    sessionId: SessionId,
    write: LangGateSelectionWrite,
  ) => Promise<void>
}

/** Complete props derived from the composer slot, injected hooks, and locale. */
export type LanguageChipProps = PropsRuntime<'conversation.input.left'> &
  InjectFace<LanguageChipInjected> &
  PropsLocale<typeof LANGUAGE_GATE_NS>

/** Bound locale lookup the chip and its menu call. */
type ChipTranslate = PropsLocale<typeof LANGUAGE_GATE_NS>['t']

/** Selection, advertised pairs, and writers the chip menu renders. */
interface ChipMenuProps {
  /** Session whose selection the menu writes. */
  sessionId: SessionId
  /** Recorded selection the menu labels; null inherits the deployment defaults. */
  selection: LangGateSelection | null
  /** Every advertised language pair. */
  options: readonly LangGateOption[]
  /** Write one Session selection through the Host Remote. */
  select: (
    sessionId: SessionId,
    write: LangGateSelectionWrite,
  ) => Promise<void>
  /** Bound locale lookup. */
  t: ChipTranslate
}

/**
 * Trigger and menu of one Session's language pair. Every menu callback keeps a
 * stable identity, so the menu does not re-render on each parent render.
 * @param props - the displayed selection, the advertised pairs, and the writers.
 * @returns the chip trigger with its menu and any write failure.
 */
function ChipMenu({ sessionId, selection, options, select, t }: ChipMenuProps) {
  const [pick, setPick] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [failed, setFailed] = useState(false)

  // A withdrawn option cannot stay optimistically displayed: only a pick the
  // catalog still advertises owns the label until the write settles.
  const pendingId =
    pick !== null && options.some(option => option.id === pick) ? pick : null
  const currentId = pendingId ?? choiceOf(selection, options)
  const currentLabel = labelOf(currentId, selection, options, t)
  const busy = pendingId !== null

  const items: MenuEntry[] = [
    { id: INHERIT_CHOICE, label: t('inherit') },
    { id: OFF_CHOICE, label: t('off') },
    ...options.map(option => ({ id: option.id, label: option.label })),
  ]

  const closeMenu = useCallback((): void => {
    setOpen(false)
  }, [])
  const choose = useCallback(
    (id: string): void => {
      setOpen(false)
      if (id === currentId) return
      setFailed(false)
      setPick(id)
      void select(sessionId, selectionOf(id, options))
        .then(() => {
          setPick(null)
        })
        .catch(() => {
          setPick(null)
          setFailed(true)
        })
    },
    [currentId, options, select, sessionId],
  )

  return (
    <span className={css.root}>
      <Menu
        open={open}
        items={items}
        selectedId={currentId}
        onSelect={choose}
        onClose={closeMenu}
        side="top"
        portal
        anchor={
          <button
            type="button"
            className={css.trigger}
            aria-label={t('chip.trigger', { name: currentLabel })}
            aria-haspopup="menu"
            aria-expanded={open}
            disabled={busy}
            onClick={() => {
              setOpen(!open)
            }}
          >
            <span className={css.triggerLabel}>{currentLabel}</span>
            <span
              className={clsx(css.chevron, open && css.chevronOpen)}
              aria-hidden
            >
              <IconChevronDownOutlineRegular />
            </span>
          </button>
        }
      />
      {failed && (
        <span className={css.error} role="alert">
          {t('chip.error')}
        </span>
      )}
    </span>
  )
}

/**
 * Composer language-check chip: shows the Session's effective language pair
 * and switches it through the Host Remote. The pick is optimistic; a rejected
 * write reverts the label and reports the failure beside the trigger.
 * @param props - composed slot props.
 * @returns the chip, or null when the Host exposes no gate selection.
 */
export function LanguageChip({
  sessionId,
  useProjection,
  useCatalog,
  select,
  t,
}: LanguageChipProps) {
  const selection = useProjection('langGate')
  const catalog = useCatalog(state => state.value)
  if (selection === undefined || catalog === null) return null
  return (
    <ChipMenu
      sessionId={sessionId}
      selection={selection}
      options={catalog.options}
      select={select}
      t={t}
    />
  )
}
