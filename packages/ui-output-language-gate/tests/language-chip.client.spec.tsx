// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { allowAllAccess, bindSnapshotSelector, contextMenuHook, makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import type { GlobalStandardProps } from '@deepseek-ai/dsh-client-ui-slots/client'
import { createDocumentPortal } from '@deepseek-ai/dsh-client-ui-renderer/src/client/document-portal.tsx'
import type { ThemeSnapshot } from '@deepseek-ai/dsh-client-ui-theme/client'
import type { SessionId } from '@deepseek-ai/dsh-api-remotes/client'
import type { LangGateCatalog, LangGateSelection, LangGateSelectionWrite } from '../src/client/contract.ts'
import type { LangGateCatalogState } from '../src/client/catalog.ts'
import { LanguageChip, type LanguageChipProps } from '../src/client/LanguageChip.tsx'
import { zh } from '../src/client/locales.ts'

afterEach(cleanup)

const CATALOG: LangGateCatalog = {
  enabled: true,
  defaultLanguage: 'zh-hk',
  defaultRegister: 'colloquial',
  checks: ['reply-language'],
  options: [
    { id: 'zh-hk:colloquial', label: '繁體中文（香港）口語', language: 'zh-hk', register: 'colloquial' },
    { id: 'zh-hk:formal', label: '繁體中文（香港）書面語', language: 'zh-hk', register: 'formal' },
    { id: 'en:any', label: 'English', language: 'en', register: 'any' },
  ],
}

const t = makeTranslate(zh) as LanguageChipProps['t']
const sid = (k: string): SessionId => k as SessionId

// Hand-built props carry the framework kit the adapters merge into the slot shares.
const unused = (): never => { throw new Error('unused') }
const useResource = (() => ({ status: 'none' as const, value: undefined, failure: undefined, reload: () => {} })) as GlobalStandardProps['useResource']
const usePanelInfo: GlobalStandardProps['usePanelInfo'] = selector => selector({ activePanelId: null })
const useSessionStatus: LanguageChipProps['useSessionStatus'] = selector => selector(new Map())
/** The renderer's portal into this test document, as a mounted Slot receives it. */
const Portal = createDocumentPortal(document)
const useTheme: GlobalStandardProps['useTheme'] = selector => selector({} as ThemeSnapshot)
const kit = {
  useSession: unused as never,
  useConversation: unused as never,
  useInput: unused as never,
  inputActions: unused as never,
  useChat: unused as never,
  useTrajectory: unused as never,
  useSessions: unused as never,
  useWorkspaces: unused as never,
  useSessionRetainInfo: () => undefined,
  useSessionStatus, usePanelInfo, useResource,
  useContextMenu: contextMenuHook(),
  useDocumentPortal: () => Portal,
  useDocumentViewport: () => ({ width: 0, height: 0 }),
  useTheme,
  useMediaQuery: () => false,
  useMobile: () => false,
  ...allowAllAccess,
}

function setup(options: {
  selection?: LangGateSelection | null | undefined
  catalog?: LangGateCatalog | null
  select?: (sessionId: string, write: LangGateSelectionWrite) => Promise<void>
} = {}) {
  const selection = createSnapshotStore<{ value: LangGateSelection | null | undefined }>({
    value: 'selection' in options ? options.selection : { enabled: true, language: 'zh-hk', register: 'colloquial' },
  })
  const catalog = createSnapshotStore<LangGateCatalogState>({
    value: options.catalog === undefined ? CATALOG : options.catalog,
  })
  const select = vi.fn(options.select ?? (() => Promise.resolve()))
  const props = {
    ...kit,
    sessionId: sid('session-1'),
    useProjection: (key: string) => (key === 'langGate' ? selection.getSnapshot().value : undefined),
    useCatalog: bindSnapshotSelector(catalog),
    select,
    t,
  }
  const view = render(<LanguageChip {...props} />)
  return { catalog, props, select, selection, view }
}

function trigger(): HTMLButtonElement {
  return screen.getByRole('button', { name: /^语言检查/ }) as HTMLButtonElement
}

describe('LanguageChip', () => {
  it('renders only when the Session selection and the catalog both exist', () => {
    const missingSelection = setup({ selection: undefined })
    expect(missingSelection.view.container.innerHTML).toBe('')
    cleanup()
    const missingCatalog = setup({ catalog: null })
    expect(missingCatalog.view.container.innerHTML).toBe('')
  })

  it('shows the current pair and submits a pick optimistically', async () => {
    const submitted = Promise.withResolvers<undefined>()
    const { select } = setup({ select: () => submitted.promise })
    expect(trigger().textContent).toBe('繁體中文（香港）口語')
    expect(trigger().getAttribute('aria-label')).toBe('语言检查，当前：繁體中文（香港）口語')

    fireEvent.click(trigger())
    expect(screen.getAllByRole('menuitem').map(item => item.textContent))
      .toEqual(['跟随部署默认', '关闭', '繁體中文（香港）口語', '繁體中文（香港）書面語', 'English'])
    fireEvent.click(screen.getByRole('menuitem', { name: '繁體中文（香港）書面語' }))

    expect(select).toHaveBeenCalledExactlyOnceWith('session-1', {
      enabled: true, language: 'zh-hk', register: 'formal',
    })
    expect(trigger().textContent).toBe('繁體中文（香港）書面語')
    expect(trigger().disabled).toBe(true)
    submitted.resolve(undefined)
    await act(async () => { await submitted.promise })
    expect(trigger().disabled).toBe(false)
  })

  it('sends the inherit and off selections', async () => {
    const { select } = setup()
    fireEvent.click(trigger())
    fireEvent.click(screen.getByRole('menuitem', { name: '关闭' }))
    expect(select).toHaveBeenLastCalledWith('session-1', { enabled: false })
    await act(async () => {})
    fireEvent.click(trigger())
    fireEvent.click(screen.getByRole('menuitem', { name: '跟随部署默认' }))
    expect(select).toHaveBeenLastCalledWith('session-1', { enabled: null, language: null, register: null })
    await act(async () => {})
  })

  it('ignores the already-current row', () => {
    const { select } = setup()
    fireEvent.click(trigger())
    fireEvent.click(screen.getByRole('menuitem', { name: '繁體中文（香港）口語' }))
    expect(select).not.toHaveBeenCalled()
  })

  it('reverts a rejected pick and reports the failure beside the trigger', async () => {
    const rejected = Promise.withResolvers<undefined>()
    const { select } = setup({ select: () => rejected.promise })
    fireEvent.click(trigger())
    fireEvent.click(screen.getByRole('menuitem', { name: 'English' }))
    expect(trigger().textContent).toBe('English')
    rejected.reject(new Error('gateway/rejected'))
    await act(async () => { await rejected.promise.catch(() => {}) })
    expect(trigger().textContent).toBe('繁體中文（香港）口語')
    expect(screen.getByRole('alert').textContent).toBe(zh['chip.error'])
    expect(select).toHaveBeenCalledTimes(1)
  })

  it('shows an inheriting and a switching-off Session without a pair', () => {
    setup({ selection: null })
    expect(trigger().textContent).toBe('跟随部署默认')
    cleanup()
    setup({ selection: { enabled: false, language: null, register: null } })
    expect(trigger().textContent).toBe('关闭')
  })

  it('describes a selection no advertised pair matches instead of showing a stale option', () => {
    setup({ selection: { enabled: null, language: 'ja', register: null } })
    expect(trigger().textContent).toBe('ja 不限')
  })

  it('revokes an optimistic pick the catalog withdraws and survives a vanished catalog', async () => {
    const pending = Promise.withResolvers<undefined>()
    const { catalog, view } = setup({ select: () => pending.promise })
    fireEvent.click(trigger())
    fireEvent.click(screen.getByRole('menuitem', { name: 'English' }))
    expect(trigger().textContent).toBe('English')
    act(() => {
      catalog.set({
        value: { ...CATALOG, options: CATALOG.options.filter(option => option.id !== 'en:any') },
      })
    })
    expect(trigger().textContent).toBe('繁體中文（香港）口語')
    pending.resolve(undefined)
    await act(async () => { await pending.promise })
    act(() => { catalog.set({ value: null }) })
    expect(view.container.innerHTML).toBe('')
  })

  it('closes an open menu on an outside pointer and toggles from the trigger', () => {
    setup()
    fireEvent.click(trigger())
    expect(screen.getAllByRole('menuitem')).toHaveLength(5)
    fireEvent.pointerDown(document.body)
    expect(screen.queryByRole('menuitem')).toBeNull()
    fireEvent.click(trigger())
    fireEvent.click(trigger())
    expect(screen.queryByRole('menuitem')).toBeNull()
  })
})
