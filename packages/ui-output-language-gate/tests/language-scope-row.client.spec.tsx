// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { allowAllAccess, bindSnapshotSelector, contextMenuHook } from '@deepseek-ai/dsh-client-test-runtime'
import type { GlobalStandardProps } from '@deepseek-ai/dsh-client-ui-slots'
import type { LangGateOption } from '../src/client/contract.ts'
import type { LanguageScopeRowProps } from '../src/client/LanguageScopeRow.tsx'
import { LanguageScopeRow } from '../src/client/LanguageScopeRow.tsx'
import { zh } from '../src/client/locales.ts'
import type { LanguageGateSettingsState } from '../src/client/settings-store.ts'

afterEach(cleanup)

const OPTIONS: readonly LangGateOption[] = [
  { id: 'zh-hk:colloquial', label: '繁體中文（香港）口語', language: 'zh-hk', register: 'colloquial' as const },
  { id: 'en:any', label: 'English', language: 'en', register: 'any' as const },
]

// Every fixture carries the global-seat kit the adapters merge into the slot shares.
const useResource = (() => ({ status: 'none' as const, value: undefined, failure: undefined, reload: () => {} })) as GlobalStandardProps['useResource']
const usePanelInfo: GlobalStandardProps['usePanelInfo'] = selector => selector({ activePanelId: null })
type AttentionSnapshot = Parameters<Parameters<LanguageScopeRowProps['useSessionStatus']>[0]>[0]
const noAttention: AttentionSnapshot = new Map()
const useSessionStatus: LanguageScopeRowProps['useSessionStatus'] = selector => selector(noAttention)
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
    status: 'ready',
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
    setPatterns: vi.fn(() => Promise.resolve()),
    toggleCheck: vi.fn(() => Promise.resolve()),
    t: ((key: keyof typeof zh) => zh[key]) as LanguageScopeRowProps['t'],
  }
  const view = render(<LanguageScopeRow {...props} />)
  return { store, load: props.load, setPatterns: props.setPatterns, toggleCheck: props.toggleCheck, view }
}

const fields = (): HTMLInputElement[] => screen.getAllByRole('textbox') as HTMLInputElement[]
const boxes = (): HTMLInputElement[] => screen.getAllByRole('checkbox') as HTMLInputElement[]

describe('LanguageScopeRow', () => {
  it('loads the descriptor and catalog when the row renders', () => {
    const { load } = setup()
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('renders three enabled pattern fields and the advertised checks', () => {
    setup({
      providers: ['deepseek*'], models: ['Qwen4*'], workspaces: ['~/work/*'],
      availableChecks: ['reply-language', 'tool-name'], checks: ['reply-language'],
    })
    expect(screen.getByText(zh['scope.title'])).toBeDefined()
    expect(screen.getByText(zh['scope.description'])).toBeDefined()
    expect(screen.queryByRole('alert')).toBeNull()
    const inputs = fields()
    const providers = inputs[0]!
    const models = inputs[1]!
    const workspaces = inputs[2]!
    expect(providers.value).toBe('deepseek*')
    expect(models.value).toBe('Qwen4*')
    expect(workspaces.value).toBe('~/work/*')
    expect(providers.disabled).toBe(false)
    expect(boxes()[0]?.checked).toBe(true)
    expect(boxes()[1]?.checked).toBe(false)
  })

  it('commits each pattern field to its own kind on Enter or blur', () => {
    const { setPatterns } = setup()
    const inputs = fields()
    const providers = inputs[0]!
    const models = inputs[1]!
    const workspaces = inputs[2]!
    fireEvent.change(providers, { target: { value: 'deepseek*' } })
    fireEvent.keyDown(providers, { key: 'Enter' })
    fireEvent.change(models, { target: { value: 'Qwen4*' } })
    fireEvent.blur(models)
    fireEvent.change(workspaces, { target: { value: '~/work/*' } })
    fireEvent.keyDown(workspaces, { key: 'Enter' })
    expect(setPatterns).toHaveBeenCalledWith('providers', ['deepseek*'])
    expect(setPatterns).toHaveBeenCalledWith('models', ['Qwen4*'])
    expect(setPatterns).toHaveBeenCalledWith('workspaces', ['~/work/*'])
  })

  it('normalizes a messy draft and shows the parsed list on Enter', () => {
    const { setPatterns } = setup()
    const input = fields()[0]!
    fireEvent.change(input, { target: { value: 'deepseek*,  openai* ,deepseek*' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(setPatterns).toHaveBeenCalledExactlyOnceWith('providers', ['deepseek*', 'openai*'])
    expect(input.value).toBe('deepseek*, openai*')
  })

  it('ignores a non-Enter key in a pattern field', () => {
    const { setPatterns } = setup()
    const input = fields()[0]!
    fireEvent.change(input, { target: { value: 'deepseek*' } })
    fireEvent.keyDown(input, { key: 'a' })
    expect(setPatterns).not.toHaveBeenCalled()
  })

  it('toggles a check through the writer', () => {
    const { toggleCheck } = setup({ availableChecks: ['reply-language'], checks: [] })
    fireEvent.click(boxes()[0]!)
    expect(toggleCheck).toHaveBeenCalledExactlyOnceWith('reply-language')
  })

  it('shows the empty-checks copy when the catalog advertises none', () => {
    setup({ availableChecks: [] })
    expect(screen.getByText(zh['checks.empty'])).toBeDefined()
    expect(screen.queryByRole('checkbox')).toBeNull()
  })

  it('resyncs a field draft when the stored value changes underneath', () => {
    const { store } = setup({ providers: ['deepseek*'] })
    const input = fields()[0]!
    expect(input.value).toBe('deepseek*')
    act(() => { store.set({ ...store.getSnapshot(), providers: ['openai*'] }) })
    expect(input.value).toBe('openai*')
  })

  it('renders nothing when the host exposes no gate settings', () => {
    const { view } = setup({ status: 'unavailable' })
    expect(view.container.innerHTML).toBe('')
  })

  it('disables the fields while loading, saving, or read-only', () => {
    const loading = setup({ status: 'loading', availableChecks: ['reply-language'] })
    expect(fields().every(input => input.disabled)).toBe(true)
    expect(boxes().every(box => box.disabled)).toBe(true)
    cleanup()
    setup({ status: 'saving', availableChecks: ['reply-language'] })
    expect(fields().every(input => input.disabled)).toBe(true)
    cleanup()
    setup({ writable: false, availableChecks: ['reply-language'] })
    expect(fields().every(input => input.disabled)).toBe(true)
    expect(boxes().every(box => box.disabled)).toBe(true)
    expect(loading.setPatterns).toBeDefined()
  })

  it('surfaces a write failure beside the description', () => {
    setup({ status: 'error', error: 'write refused' })
    expect(screen.getByRole('alert').textContent).toContain('write refused')
  })

  it('falls back to the save-failed copy when the error carries no message', () => {
    setup({ status: 'error', error: '' })
    expect(screen.getByRole('alert').textContent).toContain(zh['saveFailed'])
  })
})
