// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { allowAllAccess, bindSnapshotSelector, contextMenuHook } from '@deepseek-ai/dsh-client-test-runtime'
import type { GlobalStandardProps } from '@deepseek-ai/dsh-client-ui-slots'
import type { LanguageRowProps } from '../src/client/LanguageRow.tsx'
import { LanguageRow } from '../src/client/LanguageRow.tsx'
import { zh } from '../src/client/locales.ts'
import type { LangGateOption } from '../src/client/contract.ts'
import type { LanguageGateSettingsState } from '../src/client/settings-store.ts'

afterEach(cleanup)

const OPTIONS: readonly LangGateOption[] = [
  { id: 'zh-hk:colloquial', label: '繁體中文（香港）口語', language: 'zh-hk', register: 'colloquial' as const },
  { id: 'en:any', label: 'English', language: 'en', register: 'any' as const },
]

// Every fixture carries the global-seat kit the adapters merge into GlobalStandardProps.
const useResource = (() => ({ status: 'none' as const, value: undefined, failure: undefined, reload: () => {} })) as GlobalStandardProps['useResource']
const usePanelInfo: GlobalStandardProps['usePanelInfo'] = selector => selector({ activePanelId: null })
type AttentionSnapshot = Parameters<Parameters<LanguageRowProps['useSessionStatus']>[0]>[0]
const noAttention: AttentionSnapshot = new Map()
const useSessionStatus: LanguageRowProps['useSessionStatus'] = selector => selector(noAttention)
const runtime = {
  useSessions: (() => { throw new Error('unused') }) as never,
  useSessionStatus,
  usePanelInfo, useSessionRetainInfo: () => undefined, useResource,
  useWorkspaces: (() => { throw new Error('unused') }) as never,
  ...allowAllAccess,
  useContextMenu: contextMenuHook(),
}

function setup(state: Partial<LanguageGateSettingsState> = {}) {
  const defaults: LanguageGateSettingsState = {
    status: 'ready' as const,
    error: null,
    writable: true,
    enabled: true,
    selectionId: 'zh-hk:colloquial',
    options: OPTIONS,
    providers: [],
    models: [],
    workspaces: [],
    checks: [],
    availableChecks: [],
    revision: 0,
  }
  const store = createSnapshotStore({ ...defaults, ...state })
  const props = {
    ...runtime,
    useLanguageGate: bindSnapshotSelector(store),
    load: vi.fn(() => Promise.resolve()),
    setEnabled: vi.fn(() => Promise.resolve()),
    selectDefault: vi.fn(() => Promise.resolve()),
    t: ((key: keyof typeof zh) => zh[key]) as LanguageRowProps['t'],
  }
  const view = render(<LanguageRow {...props} />)
  return { store, setEnabled: props.setEnabled, selectDefault: props.selectDefault, view }
}

function selector(): HTMLButtonElement {
  return screen.getByRole('button', { name: '默认回复语言' }) as HTMLButtonElement
}

describe('LanguageRow', () => {
  it('renders a ready row with its switch and current default', () => {
    const { view } = setup()
    expect(view.container.textContent).toContain('语言检查')
    expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('true')
    expect(selector().textContent).toContain('繁體中文（香港）口語')
  })

  it('describes a custom deployment default pair', () => {
    setup({ selectionId: '__custom:ja:any' })
    expect(selector().textContent).toContain('ja 不限')
  })

  it('toggles the switch and selects a default', async () => {
    const { setEnabled, selectDefault } = setup()
    fireEvent.click(screen.getByRole('switch'))
    fireEvent.click(selector())
    fireEvent.click(screen.getByRole('menuitem', { name: 'English' }))
    expect(setEnabled).toHaveBeenCalledExactlyOnceWith(false)
    expect(selectDefault).toHaveBeenCalledExactlyOnceWith('en:any')
  })

  it('falls back to the save-failed copy when the failure carries no message', () => {
    setup({ status: 'error', error: '' })
    expect(screen.getByRole('alert').textContent).toContain(zh['saveFailed'])
  })

  it('closes the menu on an outside pointer and ignores the current row', () => {
    const { selectDefault } = setup()
    fireEvent.click(selector())
    expect(screen.getByRole('menuitem', { name: 'English' }))
    fireEvent.pointerDown(document.body)
    expect(screen.queryByRole('menuitem')).toBeNull()
    fireEvent.click(selector())
    fireEvent.click(screen.getByRole('menuitem', { name: '繁體中文（香港）口語' }))
    expect(selectDefault).not.toHaveBeenCalled()
  })

  it('keeps loading and unavailable states legible without controls', () => {
    const loading = setup({ status: 'loading' })
    expect(loading.view.container.textContent).toContain('加载中')
    expect(selector().disabled).toBe(true)
    cleanup()
    setup({ status: 'unavailable' })
    expect(screen.queryByRole('switch')).toBeNull()
  })

  it('surfaces a failed load beside the row description', () => {
    const { store } = setup({ status: 'error', error: 'write refused' })
    expect(screen.getByRole('alert').textContent).toContain('write refused')
    act(() => { store.set({ ...store.getSnapshot(), status: 'unavailable' }) })
    expect(screen.queryByRole('switch')).toBeNull()
  })

  it('disables controls while a write is in flight or the namespace is read-only', () => {
    const inFlight = setup({ status: 'saving' })
    expect(screen.getByRole('switch')).toHaveProperty('disabled', true)
    expect(selector()).toHaveProperty('disabled', true)
    fireEvent.click(screen.getByRole('switch'))
    expect(inFlight.setEnabled).not.toHaveBeenCalled()
    act(() => { inFlight.store.set({ ...inFlight.store.getSnapshot(), status: 'ready' }) })
    expect(screen.getByRole('switch')).toHaveProperty('disabled', false)
    cleanup()

    const readOnly = setup({ writable: false, enabled: false })
    expect(screen.getByRole('switch')).toHaveProperty('disabled', true)
    fireEvent.click(screen.getByRole('switch'))
    expect(readOnly.setEnabled).not.toHaveBeenCalled()
  })
})
