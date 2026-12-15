// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import {
  allowAllAccess,
  bindSnapshotSelector,
  contextMenuHook,
  makeTranslate,
} from '@deepseek-ai/dsh-client-test-runtime'
import type { GlobalStandardProps } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ThemeSnapshot } from '@deepseek-ai/dsh-client-ui-theme/client'
import { createDocumentPortal } from '@deepseek-ai/dsh-client-ui-renderer/src/client/document-portal.tsx'
import type { LangGateOption, ScopeEntry } from '../src/client/contract.ts'
import type { LanguageGateSettingsState } from '../src/client/settings-store.ts'
import { entryKey } from '../src/client/settings-store.ts'
import {
  LanguageGateSection,
  type LanguageGateSectionProps,
} from '../src/client/LanguageGateSection.tsx'
import { zh } from '../src/client/locales.ts'

afterEach(cleanup)

const OPTIONS: LangGateOption[] = [
  {
    id: 'zh-hk:colloquial',
    label: '繁體中文（香港）口語',
    language: 'zh-hk',
    register: 'colloquial',
  },
  { id: 'en:any', label: 'English', language: 'en', register: 'any' },
]

const GROUPS = [
  { id: 'openai', name: 'OpenAI', models: [{ id: 'gpt-5', name: 'GPT-5' }] },
  {
    id: 'deepseek-official',
    name: 'DeepSeek',
    models: [{ id: 'deepseek-v4-flash', name: 'DeepSeek V4 Flash' }],
  },
]

const ENTRY: ScopeEntry = { provider: 'openai', model: 'gpt-5' }

function baseState(
  overrides: Partial<LanguageGateSettingsState> = {},
): LanguageGateSettingsState {
  return {
    status: 'ready',
    error: null,
    writable: true,
    enabled: true,
    selectionId: 'zh-hk:colloquial',
    options: OPTIONS,
    providers: [],
    models: [],
    workspaces: [],
    entries: [ENTRY],
    checks: ['reply-language', 'tool-name'],
    availableChecks: ['reply-language', 'tool-name'],
    modelLoading: false,
    modelError: null,
    modelGroups: GROUPS,
    revision: 0,
    ...overrides,
  }
}

const t = makeTranslate(zh) as LanguageGateSectionProps['t']

// The root-scope section share carries the global standard kit the framework
// merges; the component reads none of it, so the seats stay inert.
const unused = (): never => {
  throw new Error('unused')
}
const useResource = (() => ({
  status: 'none' as const,
  value: undefined,
  failure: undefined,
  reload: () => {},
})) as GlobalStandardProps['useResource']
const usePanelInfo: GlobalStandardProps['usePanelInfo'] = selector =>
  selector({ activePanelId: null })
const useSessionStatus: GlobalStandardProps['useSessionStatus'] = selector =>
  selector(new Map())
/** The renderer's portal into this test document, as a mounted Slot receives it. */
const Portal = createDocumentPortal(document)
const useTheme: GlobalStandardProps['useTheme'] = selector => selector({} as ThemeSnapshot)
const kit = {
  useSessions: unused as never,
  useWorkspaces: unused as never,
  useSessionRetainInfo: () => undefined,
  useSessionStatus,
  usePanelInfo,
  useResource,
  useContextMenu: contextMenuHook(),
  useDocumentPortal: () => Portal,
  useDocumentViewport: () => ({ width: 0, height: 0 }),
  useTheme,
  useMediaQuery: () => false,
  useMobile: () => false,
  ...allowAllAccess,
}

function setup(overrides: Partial<LanguageGateSettingsState> = {}) {
  const store = createSnapshotStore<LanguageGateSettingsState>(
    baseState(overrides),
  )
  const writers = {
    load: vi.fn(() => Promise.resolve()),
    setEnabled: vi.fn(() => Promise.resolve()),
    selectDefault: vi.fn(() => Promise.resolve()),
    toggleModel: vi.fn(() => Promise.resolve()),
    setEntryLanguage: vi.fn(() => Promise.resolve()),
    toggleEntryCheck: vi.fn(() => Promise.resolve()),
    setWorkspaces: vi.fn(() => Promise.resolve()),
  }
  const props = {
    ...kit,
    close: () => {},
    useLanguageGate: bindSnapshotSelector(store),
    t,
    ...writers,
  }
  const view = render(<LanguageGateSection {...props} />)
  return { store, writers, view }
}

describe('language gate settings section', () => {
  it('renders nothing when the Host exposes no gate settings', () => {
    const { view } = setup({ status: 'unavailable' })
    expect(view.container.innerHTML).toBe('')
  })

  it('loads the section once on mount', () => {
    const { writers } = setup()
    expect(writers.load).toHaveBeenCalledTimes(1)
  })

  it('renders the model catalog grouped by provider', () => {
    setup()
    expect(screen.getByText('OpenAI')).toBeTruthy()
    expect(screen.getByText('DeepSeek')).toBeTruthy()
    expect(screen.getByRole('checkbox', { name: 'GPT-5' })).toBeTruthy()
    expect(
      screen.getByRole('checkbox', { name: 'DeepSeek V4 Flash' }),
    ).toBeTruthy()
  })

  it('shows the entry details only for a checked model', () => {
    setup()
    expect(screen.getByRole('button', { name: '语言对' })).toBeTruthy()
    expect(screen.getByText('启用的检查')).toBeTruthy()
    expect(
      screen.getByRole('checkbox', { name: 'reply-language' }),
    ).toBeTruthy()
    expect(screen.getByRole('checkbox', { name: 'tool-name' })).toBeTruthy()
  })

  it('toggles a model check through the writer', () => {
    const { writers } = setup()
    fireEvent.click(
      screen.getByRole('checkbox', { name: 'DeepSeek V4 Flash' }),
    )
    expect(writers.toggleModel).toHaveBeenCalledWith(
      'deepseek-official',
      'deepseek-v4-flash',
    )
    fireEvent.click(screen.getByRole('checkbox', { name: 'GPT-5' }))
    expect(writers.toggleModel).toHaveBeenCalledWith('openai', 'gpt-5')
  })

  it('toggles an entry check through the writer', () => {
    const { writers } = setup()
    fireEvent.click(screen.getByRole('checkbox', { name: 'reply-language' }))
    expect(writers.toggleEntryCheck).toHaveBeenCalledWith(
      entryKey('openai', 'gpt-5'),
      'reply-language',
    )
  })

  it('toggles the deployment switch', () => {
    const { writers } = setup()
    fireEvent.click(screen.getByRole('switch', { name: '启用语言检查' }))
    expect(writers.setEnabled).toHaveBeenCalledWith(false)
  })

  it('selects a new default pair from the default menu', () => {
    const { writers } = setup()
    fireEvent.click(screen.getByRole('button', { name: '默认回复语言' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'English' }))
    expect(writers.selectDefault).toHaveBeenCalledWith('en:any')
  })

  it('does not rewrite the already-selected default pair', () => {
    const { writers } = setup()
    fireEvent.click(screen.getByRole('button', { name: '默认回复语言' }))
    fireEvent.click(
      screen.getByRole('menuitem', { name: '繁體中文（香港）口語' }),
    )
    expect(writers.selectDefault).not.toHaveBeenCalled()
  })

  it('toggles the default menu open and closed', () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: '默认回复语言' }))
    expect(screen.getAllByRole('menuitem').length).toBe(2)
    fireEvent.click(screen.getByRole('button', { name: '默认回复语言' }))
    expect(screen.queryByRole('menuitem')).toBeNull()
  })

  it('closes an open menu on an outside pointer', () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: '默认回复语言' }))
    expect(screen.getAllByRole('menuitem').length).toBe(2)
    fireEvent.pointerDown(document.body)
    expect(screen.queryByRole('menuitem')).toBeNull()
  })

  it('labels the selected default pair', () => {
    setup()
    expect(
      screen.getByRole('button', { name: '默认回复语言' }).textContent,
    ).toContain('繁體中文（香港）口語')
  })

  it('labels an unadvertised default pair with its custom wording', () => {
    setup({ selectionId: '__custom:ja:any' })
    expect(
      screen.getByRole('button', { name: '默认回复语言' }).textContent,
    ).toContain('ja 不限')
  })

  it('labels the default while the section is loading', () => {
    setup({ status: 'loading' })
    expect(
      screen.getByRole('button', { name: '默认回复语言' }).textContent,
    ).toContain('加载中')
  })

  it('disables the default selector when no pair is advertised', () => {
    setup({ options: [] })
    const selector = screen.getByRole('button', {
      name: '默认回复语言',
    }) as HTMLButtonElement
    expect(selector.disabled).toBe(true)
  })

  it('shows the settings error alert', () => {
    setup({ status: 'error', error: 'write refused' })
    expect(screen.getByRole('alert').textContent).toBe('write refused')
  })

  it('falls back to the generic save failure when the error is empty', () => {
    setup({ status: 'error', error: '' })
    expect(screen.getByRole('alert').textContent).toBe('无法保存语言检查设置')
  })

  it('shows the model catalog error alert', () => {
    setup({ modelError: 'session/rejected: catalog refused' })
    expect(screen.getByRole('alert').textContent).toBe(
      'session/rejected: catalog refused',
    )
  })

  it('shows the model loading hint', () => {
    setup({ modelLoading: true })
    expect(screen.getByText('正在加载模型')).toBeTruthy()
  })

  it('shows the empty model hint', () => {
    setup({ modelGroups: [] })
    expect(screen.getByText('没有可用的模型')).toBeTruthy()
  })

  it('shows the empty checks hint', () => {
    setup({ availableChecks: [] })
    expect(screen.getByText('没有可用的检查')).toBeTruthy()
  })

  it('shows the legacy pattern hint when entries and patterns coexist', () => {
    setup({ providers: ['deepseek*'], models: ['Qwen4*'] })
    expect(
      screen.getByText('已按模型设定检查范围时，提供商/模型 pattern 不生效'),
    ).toBeTruthy()
  })

  it('hides the legacy hint without legacy patterns', () => {
    setup()
    expect(
      screen.queryByText('已按模型设定检查范围时，提供商/模型 pattern 不生效'),
    ).toBeNull()
  })

  it('shows the legacy-active status when entries are empty but patterns exist', () => {
    setup({ entries: [], providers: ['deepseek*'], models: ['Qwen4*'] })
    expect(
      screen.getByText(
        '目前检查范围由旧 pattern 决定（deepseek* / Qwen4*）。勾选任何模型就会改用逐模型条目。',
      ),
    ).toBeTruthy()
  })

  it('hides the legacy-active status when per-model entries exist', () => {
    setup({ providers: ['deepseek*'], models: ['Qwen4*'] })
    expect(screen.queryByText(/目前检查范围由旧 pattern 决定/)).toBeNull()
  })

  it('hides the legacy-active status without legacy patterns', () => {
    setup({ entries: [] })
    expect(screen.queryByText(/目前检查范围由旧 pattern 决定/)).toBeNull()
  })

  it('inherits the deployment default from the entry picker', () => {
    const { writers } = setup()
    fireEvent.click(screen.getByRole('button', { name: '语言对' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '继承部署默认' }))
    expect(writers.setEntryLanguage).toHaveBeenCalledWith(
      entryKey('openai', 'gpt-5'),
      null,
    )
  })

  it('picks an advertised pair for the entry', () => {
    const { writers } = setup()
    fireEvent.click(screen.getByRole('button', { name: '语言对' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'English' }))
    expect(writers.setEntryLanguage).toHaveBeenCalledWith(
      entryKey('openai', 'gpt-5'),
      'en:any',
    )
  })

  it('labels a matched entry pair with its advertised label', () => {
    setup({
      entries: [
        {
          provider: 'openai',
          model: 'gpt-5',
          language: 'zh-hk',
          register: 'colloquial',
        },
      ],
    })
    expect(
      screen.getByRole('button', { name: '语言对' }).textContent,
    ).toContain('繁體中文（香港）口語')
  })

  it('labels an unmatched entry pair with its recorded wording', () => {
    setup({
      entries: [
        {
          provider: 'openai',
          model: 'gpt-5',
          language: 'ja',
          register: 'formal',
        },
      ],
    })
    expect(
      screen.getByRole('button', { name: '语言对' }).textContent,
    ).toContain('ja 书面语')
  })

  it('labels an entry pair without a register as any', () => {
    setup({
      entries: [{ provider: 'openai', model: 'gpt-5', language: 'ja' }],
    })
    expect(
      screen.getByRole('button', { name: '语言对' }).textContent,
    ).toContain('ja 不限')
  })

  it('commits parsed workspace globs on blur', () => {
    const { writers } = setup()
    const input = screen.getByPlaceholderText('~/work/*, /repo/*')
    fireEvent.change(input, { target: { value: '~/work/*, /repo/*' } })
    fireEvent.blur(input)
    expect(writers.setWorkspaces).toHaveBeenCalledWith(['~/work/*', '/repo/*'])
  })

  it('commits workspace globs on Enter', () => {
    const { writers } = setup()
    const input = screen.getByPlaceholderText('~/work/*, /repo/*')
    fireEvent.change(input, { target: { value: '/repo/*' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(writers.setWorkspaces).toHaveBeenCalledWith(['/repo/*'])
  })

  it('does not commit workspace globs on a non-Enter key', () => {
    const { writers } = setup()
    const input = screen.getByPlaceholderText('~/work/*, /repo/*')
    fireEvent.change(input, { target: { value: '/repo/*' } })
    fireEvent.keyDown(input, { key: 'a' })
    expect(writers.setWorkspaces).not.toHaveBeenCalled()
  })

  it('resyncs the workspace draft when the stored value changes', () => {
    const { store } = setup()
    const input = screen.getByPlaceholderText('~/work/*, /repo/*')
    act(() => {
      store.set({ ...baseState({ workspaces: ['/repo/*'] }) })
    })
    expect((input as HTMLInputElement).value).toBe('/repo/*')
  })

  it('disables the controls while a save is in flight', () => {
    setup({ status: 'saving' })
    const toggle = screen.getByRole('switch', {
      name: '启用语言检查',
    }) as HTMLButtonElement
    expect(toggle.disabled).toBe(true)
    const model = screen.getByRole('checkbox', {
      name: 'GPT-5',
    }) as HTMLInputElement
    expect(model.disabled).toBe(true)
    const workspaces = screen.getByPlaceholderText(
      '~/work/*, /repo/*',
    ) as HTMLInputElement
    expect(workspaces.disabled).toBe(true)
  })

  it('disables the controls when the namespace is read-only', () => {
    setup({ writable: false })
    const toggle = screen.getByRole('switch', {
      name: '启用语言检查',
    }) as HTMLButtonElement
    expect(toggle.disabled).toBe(true)
  })

  it('closes the entry picker on an outside pointer', () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: '语言对' }))
    expect(screen.getAllByRole('menuitem').length).toBe(3)
    fireEvent.pointerDown(document.body)
    expect(screen.queryByRole('menuitem')).toBeNull()
  })

  it('disables the entry picker while busy', () => {
    setup({ status: 'saving' })
    const picker = screen.getByRole('button', {
      name: '语言对',
    }) as HTMLButtonElement
    expect(picker.disabled).toBe(true)
  })
})
