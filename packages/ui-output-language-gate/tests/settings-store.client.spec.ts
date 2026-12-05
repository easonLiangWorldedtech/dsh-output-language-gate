import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { describe, expect, it, vi } from 'vitest'
import type { SettingsNamespaceView } from '@deepseek-ai/dsh-api-remotes/client'
import { SettingsDescribeMirror } from '@deepseek-ai/dsh-client-ui-settings/src/client/settings-mirror.ts'
import { RemoteError } from '@deepseek-ai/dsh-client-test-runtime'
import { LANG_GATE_FIELDS, type LangGateCatalog } from '../src/client/contract.ts'
import {
  availableChecksOf, LanguageGateSettingsController, languageGateDefaultsOf, type LanguageGatePatternKind,
} from '../src/client/settings-store.ts'

const CATALOG: LangGateCatalog = {
  enabled: true,
  defaultLanguage: 'zh-hk',
  defaultRegister: 'colloquial',
  checks: ['reply-language'],
  options: [
    { id: 'zh-hk:colloquial', label: '繁體中文（香港）口語', language: 'zh-hk', register: 'colloquial' },
    { id: 'en:any', label: 'English', language: 'en', register: 'any' },
  ],
}

const directory = {
  store: createSnapshotStore<{ value: LangGateCatalog | null }>({ value: CATALOG }),
  load: () => Promise.resolve(CATALOG),
}

const DEFAULTS = { enabled: true, defaultLanguage: 'zh-hk', defaultRegister: 'colloquial' }

function view(value: SettingsNamespaceView['value'], revision = 0): SettingsNamespaceView {
  return {
    ns: 'output-language-gate',
    schema: { uid: 1, refs: {} },
    value,
    base: {},
    autoGenerate: true,
    applies: 'live',
    secrets: [],
    revision,
  }
}

/** The settings namespace answers over the Remote carrier, which has no envelope. */
function ok<T>(value: T) {
  return { ok: true as const, value }
}

/** The gate controller over a real mirror and one scripted context. */
function bench(options: {
  namespaces?: SettingsNamespaceView[]
  writable?: boolean
  mutate?: () => Promise<unknown>
  describe?: () => Promise<unknown>
  directory?: typeof directory
} = {}) {
  const describe = options.describe
    ? vi.fn(options.describe)
    : vi.fn(() => Promise.resolve(ok({
      writable: options.writable ?? true,
      hasDocument: false,
      namespaces: options.namespaces ?? [view(DEFAULTS, 4)],
    })))
  const mutate = vi.fn(options.mutate ?? (() => Promise.resolve(ok(view(DEFAULTS, 5)))))
  const ctx = { remote: { settings: { describe, mutate } } } as never
  const mirror = new SettingsDescribeMirror(ctx)
  const controller = new LanguageGateSettingsController(mirror, ctx, options.directory ?? directory)
  return { controller, describe, mutate, mirror }
}

describe('language gate settings defaults', () => {
  it('derives the effective default pair and selection from the Host view', () => {
    expect(languageGateDefaultsOf(
      view({ enabled: false, defaultLanguage: 'zh-hk', defaultRegister: 'colloquial' }, 7),
      CATALOG,
    )).toEqual({ enabled: false, selectionId: 'zh-hk:colloquial', options: CATALOG.options })
  })

  it('falls back to the Host catalog when the view carries no fields', () => {
    expect(languageGateDefaultsOf(view({}, 7), CATALOG)).toEqual({
      enabled: true, selectionId: 'zh-hk:colloquial', options: CATALOG.options,
    })
  })

  it('marks an unadvertised default pair with a deterministic custom id', () => {
    expect(languageGateDefaultsOf(
      view({ enabled: true, defaultLanguage: 'ja', defaultRegister: 'any' }, 7),
      CATALOG,
    ).selectionId).toBe('__custom:ja:any')
  })

  it('writes one revision-checked enabled mutation', async () => {
    const { controller, mutate } = bench({
      mutate: () => Promise.resolve(ok(view({ ...DEFAULTS, enabled: false }, 5))),
    })
    await controller.load()
    expect(controller.store.getSnapshot()).toMatchObject({
      status: 'ready', writable: true, enabled: true, selectionId: 'zh-hk:colloquial', revision: 4,
    })
    await controller.setEnabled(false)
    expect(mutate).toHaveBeenCalledExactlyOnceWith('output-language-gate', [{
      path: ['enabled'],
      value: false,
      op: 'set',
    }], 4)
    expect(controller.store.getSnapshot()).toMatchObject({
      status: 'ready', enabled: false, selectionId: 'zh-hk:colloquial', options: CATALOG.options,
    })
    controller.dispose()
  })

  it('writes one revision-checked selected default', async () => {
    const { controller, mutate } = bench()
    await controller.load()
    await controller.selectDefault('en:any')
    expect(mutate).toHaveBeenCalledExactlyOnceWith('output-language-gate', [
      { path: ['defaultLanguage'], value: 'en', op: 'set' },
      { path: ['defaultRegister'], value: 'any', op: 'set' },
    ], 4)
    controller.dispose()
  })

  it('surfaces a rejected describe read', async () => {
    const { controller } = bench({
      describe: () => Promise.reject(new RemoteError('settings/rejected', 'describe refused', { ns: 'output-language-gate' })),
    })
    await controller.load()
    expect(controller.store.getSnapshot()).toMatchObject({ status: 'error', error: 'describe refused' })
    controller.dispose()
  })

  it('fails the row when the catalog cannot be read', async () => {
    const failing = {
      store: createSnapshotStore<{ value: LangGateCatalog | null }>({ value: CATALOG }),
      load: () => Promise.reject(new Error('catalog down')),
    }
    const { controller } = bench({ directory: failing })
    await controller.load()
    expect(controller.store.getSnapshot()).toMatchObject({ status: 'error', error: 'catalog down' })
    controller.dispose()
  })

  it('surfaces a refused mutation', async () => {
    const { controller } = bench({
      mutate: () => Promise.resolve({ ok: false as const, error: 'stale plain' }),
    })
    await controller.load()
    await controller.setEnabled(false)
    expect(controller.store.getSnapshot()).toMatchObject({ status: 'error', error: 'stale plain' })
    controller.dispose()
  })

  it('keeps loading while the catalog has no value', async () => {
    const empty = {
      store: createSnapshotStore<{ value: LangGateCatalog | null }>({ value: null }),
      load: () => Promise.resolve(CATALOG),
    }
    const { controller } = bench({ directory: empty })
    await controller.load()
    expect(controller.store.getSnapshot().status).toBe('loading')
    controller.dispose()
  })

  it('fails the row when the defaults view carries no value', async () => {
    const { controller } = bench({
      namespaces: [view(null, 4)],
    })
    await controller.load()
    expect(controller.store.getSnapshot().status).toBe('error')
    controller.dispose()
  })

  it('re-derives when the catalog republishes', async () => {
    const { controller } = bench()
    await controller.load()
    directory.store.set({ value: { ...CATALOG, options: [] } })
    expect(controller.store.getSnapshot().selectionId).toBe('__custom:zh-hk:colloquial')
    controller.dispose()
  })

  it('skips derives while a save is in flight and after disposal', async () => {
    const pending = Promise.withResolvers<unknown>()
    const { controller, mirror, describe } = bench({ mutate: () => pending.promise })
    await controller.load()
    void controller.setEnabled(false)
    mirror.acceptView(view(DEFAULTS, 6))
    pending.resolve(ok(view(DEFAULTS, 7)))
    await vi.waitFor(() => { expect(controller.store.getSnapshot().revision).toBe(7) })
    controller.dispose()
    const calls = describe.mock.calls.length
    await controller.load()
    expect(describe).toHaveBeenCalledTimes(calls)
  })

  it('keeps a derive during the initial read in the loading state', async () => {
    const { controller } = bench()
    const inFlight = controller.load()
    directory.store.set({ value: { ...CATALOG } })
    await inFlight
    expect(controller.store.getSnapshot()).toMatchObject({ status: 'ready' })
    controller.dispose()
  })

  it('ignores a withdrawn default without mutating', async () => {
    const { controller, mutate } = bench()
    await controller.load()
    await controller.selectDefault('withdrawn')
    expect(mutate).not.toHaveBeenCalled()
    controller.dispose()
  })

  it('reports an unavailable namespace instead of inventing a value', async () => {
    const { controller, mutate } = bench({ namespaces: [] })
    await controller.load()
    expect(controller.store.getSnapshot()).toMatchObject({ status: 'unavailable', writable: false })
    await controller.setEnabled(false)
    expect(mutate).not.toHaveBeenCalled()
    controller.dispose()
  })

  it('keeps a read-only namespace readable and never mutates it', async () => {
    const { controller, mutate } = bench({ writable: false })
    await controller.load()
    expect(controller.store.getSnapshot()).toMatchObject({ status: 'ready', writable: false })
    await controller.setEnabled(false)
    expect(mutate).not.toHaveBeenCalled()
    controller.dispose()
  })

  it('surfaces a rejected mutation and ignores writes after disposal', async () => {
    const { controller, mutate } = bench({
      mutate: () => Promise.reject(new RemoteError('settings/rejected', 'write refused', { ns: 'output-language-gate' })),
    })
    await controller.load()
    await controller.setEnabled(false)
    expect(controller.store.getSnapshot()).toMatchObject({ status: 'error', error: 'write refused' })
    controller.dispose()
    mutate.mockClear()
    await controller.setEnabled(true)
    expect(mutate).not.toHaveBeenCalled()
  })
})

describe('language gate check scope', () => {
  it('reads advertised checks and tolerates a catalog without the field', () => {
    expect(availableChecksOf({ checks: ['reply-language', 'tool-name'] })).toEqual(['reply-language', 'tool-name'])
    expect(availableChecksOf({})).toEqual([])
  })

  it('derives scope patterns and enabled checks from the defaults view', async () => {
    const { controller } = bench({
      namespaces: [view({
        ...DEFAULTS,
        scope: { providers: ['deepseek*'], models: ['Qwen4*'], workspaces: ['~/work/*'] },
        enable: ['reply-language', 'tool-name'],
      }, 4)],
    })
    await controller.load()
    expect(controller.store.getSnapshot()).toMatchObject({
      status: 'ready',
      providers: ['deepseek*'],
      models: ['Qwen4*'],
      workspaces: ['~/work/*'],
      checks: ['reply-language', 'tool-name'],
      availableChecks: ['reply-language'],
    })
    controller.dispose()
  })

  it('writes the requested pattern kind to its own scope path', async () => {
    const cases: readonly (readonly [LanguageGatePatternKind, readonly string[]])[] = [
      ['providers', ['deepseek*', 'openai*']],
      ['models', ['Qwen4*']],
      ['workspaces', ['~/work/*', '/repo/*']],
    ]
    for (const [kind, values] of cases) {
      const { controller, mutate } = bench()
      await controller.load()
      await controller.setPatterns(kind, values)
      expect(mutate).toHaveBeenCalledExactlyOnceWith('output-language-gate', [{
        path: LANG_GATE_FIELDS[kind], value: values, op: 'set',
      }], 4)
      controller.dispose()
    }
  })

  it('toggles a check id across the full enabled list', async () => {
    const { controller, mutate } = bench({
      namespaces: [view({ ...DEFAULTS, enable: ['reply-language'] }, 4)],
    })
    await controller.load()
    expect(controller.store.getSnapshot().checks).toEqual(['reply-language'])
    await controller.toggleCheck('reply-language')
    expect(mutate).toHaveBeenCalledExactlyOnceWith('output-language-gate', [{
      path: LANG_GATE_FIELDS.enable, value: [], op: 'set',
    }], 4)
    controller.dispose()
  })

  it('appends a check id that is not yet enabled', async () => {
    const { controller, mutate } = bench({
      namespaces: [view({ ...DEFAULTS, enable: ['reply-language'] }, 4)],
    })
    await controller.load()
    await controller.toggleCheck('tool-name')
    expect(mutate).toHaveBeenCalledExactlyOnceWith('output-language-gate', [{
      path: LANG_GATE_FIELDS.enable, value: ['reply-language', 'tool-name'], op: 'set',
    }], 4)
    controller.dispose()
  })
})
