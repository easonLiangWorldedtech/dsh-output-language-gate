import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { describe, expect, it, vi } from 'vitest'
import type { SettingsNamespaceView } from '@deepseek-ai/dsh-api-remotes/client'
import { SettingsDescribeMirror } from '@deepseek-ai/dsh-client-ui-settings/src/client/settings-mirror.ts'
import { RemoteError } from '@deepseek-ai/dsh-client-test-runtime'
import {
  LANG_GATE_FIELDS,
  type LangGateCatalog,
} from '../src/client/contract.ts'
import {
  availableChecksOf,
  entryKey,
  LanguageGateSettingsController,
  languageGateDefaultsOf,
  scopeEntriesOf,
} from '../src/client/settings-store.ts'

const CATALOG: LangGateCatalog = {
  enabled: true,
  defaultLanguage: 'zh-hk',
  defaultRegister: 'colloquial',
  checks: ['reply-language'],
  options: [
    {
      id: 'zh-hk:colloquial',
      label: '繁體中文（香港）口語',
      language: 'zh-hk',
      register: 'colloquial',
    },
    { id: 'en:any', label: 'English', language: 'en', register: 'any' },
  ],
}

/** One Host model catalog answer: two provider groups, one model each. */
const MODELS = {
  default: { provider: 'deepseek-official', model: 'deepseek-v4-flash' },
  routableProviders: ['deepseek-official', 'openai'],
  groups: [
    {
      id: 'deepseek-official',
      name: 'DeepSeek',
      models: [{ id: 'deepseek-v4-flash', name: 'DeepSeek V4 Flash' }],
    },
    { id: 'openai', name: 'OpenAI', models: [{ id: 'gpt-5', name: 'GPT-5' }] },
  ],
  failures: [],
}

const directory = {
  store: createSnapshotStore<{ value: LangGateCatalog | null }>({
    value: CATALOG,
  }),
  load: () => Promise.resolve(CATALOG),
}

const DEFAULTS = {
  enabled: true,
  defaultLanguage: 'zh-hk',
  defaultRegister: 'colloquial',
}

function view(
  value: SettingsNamespaceView['value'],
  revision = 0,
): SettingsNamespaceView {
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
function bench(
  options: {
    namespaces?: SettingsNamespaceView[]
    writable?: boolean
    mutate?: () => Promise<unknown>
    describe?: () => Promise<unknown>
    directory?: typeof directory
    modelCatalog?: () => Promise<unknown>
  } = {},
) {
  const describe = options.describe
    ? vi.fn(options.describe)
    : vi.fn(() =>
      Promise.resolve(
        ok({
          writable: options.writable ?? true,
          hasDocument: false,
          namespaces: options.namespaces ?? [view(DEFAULTS, 4)],
        }),
      ),
    )
  const mutate = vi.fn(
    options.mutate ?? (() => Promise.resolve(ok(view(DEFAULTS, 5)))),
  )
  const modelCatalog = vi.fn(
    options.modelCatalog ?? (() => Promise.resolve(ok(MODELS))),
  )
  const ctx = {
    remote: { settings: { describe, mutate }, models: { catalog: modelCatalog } },
  } as never
  const mirror = new SettingsDescribeMirror(ctx)
  const controller = new LanguageGateSettingsController(
    mirror,
    ctx,
    options.directory ?? directory,
  )
  return { controller, describe, mutate, mirror, modelCatalog }
}

describe('language gate settings defaults', () => {
  it('derives the effective default pair and selection from the Host view', () => {
    expect(
      languageGateDefaultsOf(
        view(
          {
            enabled: false,
            defaultLanguage: 'zh-hk',
            defaultRegister: 'colloquial',
          },
          7,
        ),
        CATALOG,
      ),
    ).toEqual({
      enabled: false,
      selectionId: 'zh-hk:colloquial',
      options: CATALOG.options,
    })
  })

  it('falls back to the Host catalog when the view carries no fields', () => {
    expect(languageGateDefaultsOf(view({}, 7), CATALOG)).toEqual({
      enabled: true,
      selectionId: 'zh-hk:colloquial',
      options: CATALOG.options,
    })
  })

  it('marks an unadvertised default pair with a deterministic custom id', () => {
    expect(
      languageGateDefaultsOf(
        view(
          { enabled: true, defaultLanguage: 'ja', defaultRegister: 'any' },
          7,
        ),
        CATALOG,
      ).selectionId,
    ).toBe('__custom:ja:any')
  })

  it('writes one revision-checked enabled mutation', async () => {
    const { controller, mutate } = bench({
      mutate: () =>
        Promise.resolve(ok(view({ ...DEFAULTS, enabled: false }, 5))),
    })
    await controller.load()
    expect(controller.store.getSnapshot()).toMatchObject({
      status: 'ready',
      writable: true,
      enabled: true,
      selectionId: 'zh-hk:colloquial',
      revision: 4,
    })
    await controller.setEnabled(false)
    expect(mutate).toHaveBeenCalledExactlyOnceWith(
      'output-language-gate',
      [
        {
          path: ['enabled'],
          value: false,
          op: 'set',
        },
      ],
      4,
    )
    expect(controller.store.getSnapshot()).toMatchObject({
      status: 'ready',
      enabled: false,
      selectionId: 'zh-hk:colloquial',
      options: CATALOG.options,
    })
    controller.dispose()
  })

  it('writes one revision-checked selected default', async () => {
    const { controller, mutate } = bench()
    await controller.load()
    await controller.selectDefault('en:any')
    expect(mutate).toHaveBeenCalledExactlyOnceWith(
      'output-language-gate',
      [
        { path: ['defaultLanguage'], value: 'en', op: 'set' },
        { path: ['defaultRegister'], value: 'any', op: 'set' },
      ],
      4,
    )
    controller.dispose()
  })

  it('surfaces a rejected describe read', async () => {
    const { controller } = bench({
      describe: () =>
        Promise.reject(
          new RemoteError('settings/rejected', 'describe refused', {
            ns: 'output-language-gate',
          }),
        ),
    })
    await controller.load()
    expect(controller.store.getSnapshot()).toMatchObject({
      status: 'error',
      error: 'describe refused',
    })
    controller.dispose()
  })

  it('fails the row when the catalog cannot be read', async () => {
    const failing = {
      store: createSnapshotStore<{ value: LangGateCatalog | null }>({
        value: CATALOG,
      }),
      load: () => Promise.reject(new Error('catalog down')),
    }
    const { controller } = bench({ directory: failing })
    await controller.load()
    expect(controller.store.getSnapshot()).toMatchObject({
      status: 'error',
      error: 'catalog down',
    })
    controller.dispose()
  })

  it('surfaces a refused mutation', async () => {
    const { controller } = bench({
      mutate: () =>
        Promise.resolve({ ok: false as const, error: 'stale plain' }),
    })
    await controller.load()
    await controller.setEnabled(false)
    expect(controller.store.getSnapshot()).toMatchObject({
      status: 'error',
      error: 'stale plain',
    })
    controller.dispose()
  })

  it('keeps loading while the catalog has no value', async () => {
    const empty = {
      store: createSnapshotStore<{ value: LangGateCatalog | null }>({
        value: null,
      }),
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
    const fresh = {
      store: createSnapshotStore<{ value: LangGateCatalog | null }>({
        value: CATALOG,
      }),
      load: () => Promise.resolve(CATALOG),
    }
    const { controller } = bench({ directory: fresh })
    await controller.load()
    fresh.store.set({ value: { ...CATALOG, options: [] } })
    expect(controller.store.getSnapshot().selectionId).toBe(
      '__custom:zh-hk:colloquial',
    )
    controller.dispose()
  })

  it('skips derives while a save is in flight and after disposal', async () => {
    const pending = Promise.withResolvers<unknown>()
    const { controller, mirror, describe } = bench({
      mutate: () => pending.promise,
    })
    await controller.load()
    void controller.setEnabled(false)
    mirror.acceptView(view(DEFAULTS, 6))
    pending.resolve(ok(view(DEFAULTS, 7)))
    await vi.waitFor(() => {
      expect(controller.store.getSnapshot().revision).toBe(7)
    })
    controller.dispose()
    const calls = describe.mock.calls.length
    await controller.load()
    expect(describe).toHaveBeenCalledTimes(calls)
  })

  it('keeps a derive during the initial read in the loading state', async () => {
    const fresh = {
      store: createSnapshotStore<{ value: LangGateCatalog | null }>({
        value: CATALOG,
      }),
      load: () => Promise.resolve(CATALOG),
    }
    const { controller } = bench({ directory: fresh })
    const inFlight = controller.load()
    fresh.store.set({ value: { ...CATALOG } })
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
    expect(controller.store.getSnapshot()).toMatchObject({
      status: 'unavailable',
      writable: false,
    })
    await controller.setEnabled(false)
    expect(mutate).not.toHaveBeenCalled()
    controller.dispose()
  })

  it('keeps a read-only namespace readable and never mutates it', async () => {
    const { controller, mutate } = bench({ writable: false })
    await controller.load()
    expect(controller.store.getSnapshot()).toMatchObject({
      status: 'ready',
      writable: false,
    })
    await controller.setEnabled(false)
    expect(mutate).not.toHaveBeenCalled()
    controller.dispose()
  })

  it('surfaces a rejected mutation and ignores writes after disposal', async () => {
    const { controller, mutate } = bench({
      mutate: () =>
        Promise.reject(
          new RemoteError('settings/rejected', 'write refused', {
            ns: 'output-language-gate',
          }),
        ),
    })
    await controller.load()
    await controller.setEnabled(false)
    expect(controller.store.getSnapshot()).toMatchObject({
      status: 'error',
      error: 'write refused',
    })
    controller.dispose()
    mutate.mockClear()
    await controller.setEnabled(true)
    expect(mutate).not.toHaveBeenCalled()
  })
})
describe('language gate check scope', () => {
  it('reads advertised checks and tolerates a catalog without the field', () => {
    expect(
      availableChecksOf({ checks: ['reply-language', 'tool-name'] }),
    ).toEqual(['reply-language', 'tool-name'])
    expect(availableChecksOf({})).toEqual([])
  })

  it('derives scope patterns, entries, and enabled checks from the defaults view', async () => {
    const { controller } = bench({
      namespaces: [
        view(
          {
            ...DEFAULTS,
            scope: {
              providers: ['deepseek*'],
              models: ['Qwen4*'],
              workspaces: ['~/work/*'],
              entries: [{ provider: 'openai', model: 'gpt-5' }],
            },
            enable: ['reply-language', 'tool-name'],
          },
          4,
        ),
      ],
    })
    await controller.load()
    expect(controller.store.getSnapshot()).toMatchObject({
      status: 'ready',
      providers: ['deepseek*'],
      models: ['Qwen4*'],
      workspaces: ['~/work/*'],
      entries: [{ provider: 'openai', model: 'gpt-5' }],
      checks: ['reply-language', 'tool-name'],
      availableChecks: ['reply-language'],
      modelGroups: MODELS.groups,
    })
    controller.dispose()
  })

  it('validates the wire entries value into scope entries', () => {
    expect(scopeEntriesOf(undefined)).toEqual([])
    expect(scopeEntriesOf({ nope: true })).toEqual([])
    expect(
      scopeEntriesOf([null, 'row', [], { provider: 'a' }, { model: 'b' }]),
    ).toEqual([])
    expect(
      scopeEntriesOf([
        {
          provider: 'a',
          model: 'b',
          language: 'zh',
          register: 'colloquial',
          enable: ['c', 1, 'd'],
        },
      ]),
    ).toEqual([
      {
        provider: 'a',
        model: 'b',
        language: 'zh',
        register: 'colloquial',
        enable: ['c', 'd'],
      },
    ])
    expect(
      scopeEntriesOf([{ provider: 'a', model: 'b', register: 'nope' }]),
    ).toEqual([{ provider: 'a', model: 'b' }])
    expect(scopeEntriesOf([{ provider: 'a', model: 'b', enable: [] }])).toEqual(
      [{ provider: 'a', model: 'b' }],
    )
  })

  it('keys an entry by its provider and model pair', () => {
    expect(entryKey('openai', 'gpt-5')).toBe(
      JSON.stringify(['openai', 'gpt-5']),
    )
  })

  it('adds a checked model to scope.entries', async () => {
    const { controller, mutate } = bench({
      namespaces: [view({ ...DEFAULTS, scope: { entries: [] } }, 4)],
    })
    await controller.load()
    await controller.toggleModel('openai', 'gpt-5')
    expect(mutate).toHaveBeenCalledExactlyOnceWith(
      'output-language-gate',
      [
        {
          path: LANG_GATE_FIELDS.entries,
          value: [{ provider: 'openai', model: 'gpt-5' }],
          op: 'set',
        },
      ],
      4,
    )
    controller.dispose()
  })

  it('removes an unchecked model from scope.entries', async () => {
    const { controller, mutate } = bench({
      namespaces: [
        view(
          {
            ...DEFAULTS,
            scope: { entries: [{ provider: 'openai', model: 'gpt-5' }] },
          },
          4,
        ),
      ],
    })
    await controller.load()
    await controller.toggleModel('openai', 'gpt-5')
    expect(mutate).toHaveBeenCalledExactlyOnceWith(
      'output-language-gate',
      [
        {
          path: LANG_GATE_FIELDS.entries,
          value: [],
          op: 'set',
        },
      ],
      4,
    )
    controller.dispose()
  })

  it('sets an entry language pair from an advertised option', async () => {
    const { controller, mutate } = bench({
      namespaces: [
        view(
          {
            ...DEFAULTS,
            scope: { entries: [{ provider: 'openai', model: 'gpt-5' }] },
          },
          4,
        ),
      ],
    })
    await controller.load()
    await controller.setEntryLanguage(
      entryKey('openai', 'gpt-5'),
      'zh-hk:colloquial',
    )
    expect(mutate).toHaveBeenCalledExactlyOnceWith(
      'output-language-gate',
      [
        {
          path: LANG_GATE_FIELDS.entries,
          value: [
            {
              provider: 'openai',
              model: 'gpt-5',
              language: 'zh-hk',
              register: 'colloquial',
            },
          ],
          op: 'set',
        },
      ],
      4,
    )
    controller.dispose()
  })

  it('leaves sibling entries untouched when one entry pair changes', async () => {
    const { controller, mutate } = bench({
      namespaces: [
        view(
          {
            ...DEFAULTS,
            scope: {
              entries: [
                { provider: 'openai', model: 'gpt-5' },
                { provider: 'deepseek-official', model: 'deepseek-v4-flash' },
              ],
            },
          },
          4,
        ),
      ],
    })
    await controller.load()
    await controller.setEntryLanguage(
      entryKey('openai', 'gpt-5'),
      'zh-hk:colloquial',
    )
    expect(mutate).toHaveBeenCalledExactlyOnceWith(
      'output-language-gate',
      [
        {
          path: LANG_GATE_FIELDS.entries,
          value: [
            {
              provider: 'openai',
              model: 'gpt-5',
              language: 'zh-hk',
              register: 'colloquial',
            },
            { provider: 'deepseek-official', model: 'deepseek-v4-flash' },
          ],
          op: 'set',
        },
      ],
      4,
    )
    controller.dispose()
  })

  it('inherits the deployment default when an entry pair is null', async () => {
    const { controller, mutate } = bench({
      namespaces: [
        view(
          {
            ...DEFAULTS,
            scope: {
              entries: [
                {
                  provider: 'openai',
                  model: 'gpt-5',
                  language: 'en',
                  register: 'any',
                },
              ],
            },
          },
          4,
        ),
      ],
    })
    await controller.load()
    await controller.setEntryLanguage(entryKey('openai', 'gpt-5'), null)
    expect(mutate).toHaveBeenCalledExactlyOnceWith(
      'output-language-gate',
      [
        {
          path: LANG_GATE_FIELDS.entries,
          value: [{ provider: 'openai', model: 'gpt-5' }],
          op: 'set',
        },
      ],
      4,
    )
    controller.dispose()
  })

  it('treats a withdrawn pair id as inherit and keeps the enabled list', async () => {
    const { controller, mutate } = bench({
      namespaces: [
        view(
          {
            ...DEFAULTS,
            scope: {
              entries: [
                {
                  provider: 'openai',
                  model: 'gpt-5',
                  language: 'en',
                  register: 'any',
                  enable: ['reply-language'],
                },
              ],
            },
          },
          4,
        ),
      ],
    })
    await controller.load()
    await controller.setEntryLanguage(entryKey('openai', 'gpt-5'), 'withdrawn')
    expect(mutate).toHaveBeenCalledExactlyOnceWith(
      'output-language-gate',
      [
        {
          path: LANG_GATE_FIELDS.entries,
          value: [
            { provider: 'openai', model: 'gpt-5', enable: ['reply-language'] },
          ],
          op: 'set',
        },
      ],
      4,
    )
    controller.dispose()
  })

  it('ignores an entry language write for an unknown entry', async () => {
    const { controller, mutate } = bench()
    await controller.load()
    await controller.setEntryLanguage('nope', 'en:any')
    expect(mutate).not.toHaveBeenCalled()
    controller.dispose()
  })

  it('adds a check id to an entry enabled list', async () => {
    const { controller, mutate } = bench({
      namespaces: [
        view(
          {
            ...DEFAULTS,
            scope: { entries: [{ provider: 'openai', model: 'gpt-5' }] },
          },
          4,
        ),
      ],
    })
    await controller.load()
    await controller.toggleEntryCheck(
      entryKey('openai', 'gpt-5'),
      'reply-language',
    )
    expect(mutate).toHaveBeenCalledExactlyOnceWith(
      'output-language-gate',
      [
        {
          path: LANG_GATE_FIELDS.entries,
          value: [
            { provider: 'openai', model: 'gpt-5', enable: ['reply-language'] },
          ],
          op: 'set',
        },
      ],
      4,
    )
    controller.dispose()
  })

  it('leaves sibling entries untouched when one entry check toggles', async () => {
    const { controller, mutate } = bench({
      namespaces: [
        view(
          {
            ...DEFAULTS,
            scope: {
              entries: [
                { provider: 'openai', model: 'gpt-5' },
                { provider: 'deepseek-official', model: 'deepseek-v4-flash' },
              ],
            },
          },
          4,
        ),
      ],
    })
    await controller.load()
    await controller.toggleEntryCheck(
      entryKey('openai', 'gpt-5'),
      'reply-language',
    )
    expect(mutate).toHaveBeenCalledExactlyOnceWith(
      'output-language-gate',
      [
        {
          path: LANG_GATE_FIELDS.entries,
          value: [
            { provider: 'openai', model: 'gpt-5', enable: ['reply-language'] },
            { provider: 'deepseek-official', model: 'deepseek-v4-flash' },
          ],
          op: 'set',
        },
      ],
      4,
    )
    controller.dispose()
  })

  it('removes a check id and inherits the deployment list when empty', async () => {
    const { controller, mutate } = bench({
      namespaces: [
        view(
          {
            ...DEFAULTS,
            scope: {
              entries: [
                {
                  provider: 'openai',
                  model: 'gpt-5',
                  enable: ['reply-language'],
                },
              ],
            },
          },
          4,
        ),
      ],
    })
    await controller.load()
    await controller.toggleEntryCheck(
      entryKey('openai', 'gpt-5'),
      'reply-language',
    )
    expect(mutate).toHaveBeenCalledExactlyOnceWith(
      'output-language-gate',
      [
        {
          path: LANG_GATE_FIELDS.entries,
          value: [{ provider: 'openai', model: 'gpt-5' }],
          op: 'set',
        },
      ],
      4,
    )
    controller.dispose()
  })

  it('keeps an entry language and register while toggling checks', async () => {
    const { controller, mutate } = bench({
      namespaces: [
        view(
          {
            ...DEFAULTS,
            scope: {
              entries: [
                {
                  provider: 'openai',
                  model: 'gpt-5',
                  language: 'en',
                  register: 'any',
                },
              ],
            },
          },
          4,
        ),
      ],
    })
    await controller.load()
    await controller.toggleEntryCheck(entryKey('openai', 'gpt-5'), 'tool-name')
    expect(mutate).toHaveBeenCalledExactlyOnceWith(
      'output-language-gate',
      [
        {
          path: LANG_GATE_FIELDS.entries,
          value: [
            {
              provider: 'openai',
              model: 'gpt-5',
              language: 'en',
              register: 'any',
              enable: ['tool-name'],
            },
          ],
          op: 'set',
        },
      ],
      4,
    )
    controller.dispose()
  })

  it('ignores an entry check write for an unknown entry', async () => {
    const { controller, mutate } = bench()
    await controller.load()
    await controller.toggleEntryCheck('nope', 'reply-language')
    expect(mutate).not.toHaveBeenCalled()
    controller.dispose()
  })

  it('writes parsed workspace globs', async () => {
    const { controller, mutate } = bench()
    await controller.load()
    await controller.setWorkspaces(['~/work/*', '/repo/*'])
    expect(mutate).toHaveBeenCalledExactlyOnceWith(
      'output-language-gate',
      [
        {
          path: LANG_GATE_FIELDS.workspaces,
          value: ['~/work/*', '/repo/*'],
          op: 'set',
        },
      ],
      4,
    )
    controller.dispose()
  })

  it('merges the settings entries, catalog options, and model catalog', async () => {
    const { controller } = bench({
      namespaces: [
        view(
          {
            ...DEFAULTS,
            scope: {
              entries: [{ provider: 'openai', model: 'gpt-5' }],
              workspaces: ['~/work/*'],
            },
          },
          4,
        ),
      ],
    })
    await controller.load()
    const snapshot = controller.store.getSnapshot()
    expect(snapshot.entries).toEqual([{ provider: 'openai', model: 'gpt-5' }])
    expect(snapshot.options).toEqual(CATALOG.options)
    expect(snapshot.modelGroups).toEqual(MODELS.groups)
    expect(snapshot.workspaces).toEqual(['~/work/*'])
    expect(snapshot.availableChecks).toEqual(['reply-language'])
    expect(snapshot.modelError).toBeNull()
    controller.dispose()
  })

  it('isolates a refused model catalog read from the settings state', async () => {
    const { controller } = bench({
      modelCatalog: () =>
        Promise.resolve({
          ok: false as const,
          error: { code: 'session/rejected', message: 'catalog refused' },
        }),
    })
    await controller.load()
    expect(controller.store.getSnapshot()).toMatchObject({
      status: 'ready',
      modelError: 'session/rejected: catalog refused',
      modelGroups: [],
    })
    controller.dispose()
  })

  it('isolates a thrown model catalog read', async () => {
    const { controller } = bench({
      modelCatalog: () => Promise.reject(new Error('socket down')),
    })
    await controller.load()
    expect(controller.store.getSnapshot()).toMatchObject({
      status: 'ready',
      modelError: 'socket down',
      modelGroups: [],
    })
    controller.dispose()
  })

  it('stringifies a non-Error model catalog rejection', async () => {
    const { controller } = bench({
      // oxlint-disable-next-line typescript/prefer-promise-reject-errors -- the non-Error rejection is the case under test.
      modelCatalog: () => Promise.reject('plain failure'),
    })
    await controller.load()
    expect(controller.store.getSnapshot()).toMatchObject({
      status: 'ready',
      modelError: 'plain failure',
      modelGroups: [],
    })
    controller.dispose()
  })

  it('reports model loading while the catalog read is in flight', async () => {
    const pending = Promise.withResolvers<unknown>()
    const { controller } = bench({ modelCatalog: () => pending.promise })
    const loading = controller.load()
    await vi.waitFor(() => {
      expect(controller.store.getSnapshot().modelLoading).toBe(true)
    })
    pending.resolve(ok(MODELS))
    await loading
    expect(controller.store.getSnapshot()).toMatchObject({
      modelLoading: false,
      modelGroups: MODELS.groups,
    })
    controller.dispose()
  })

  it('collapses a concurrent model read into the in-flight one', async () => {
    const pending = Promise.withResolvers<unknown>()
    let calls = 0
    const fresh = {
      store: createSnapshotStore<{ value: LangGateCatalog | null }>({
        value: CATALOG,
      }),
      load: () => Promise.resolve(CATALOG),
    }
    const { controller } = bench({
      directory: fresh,
      modelCatalog: () => {
        calls += 1
        return pending.promise
      },
    })
    const loading = controller.load()
    await vi.waitFor(() => {
      expect(calls).toBe(1)
    })
    fresh.store.set({ value: { ...CATALOG, enabled: false } })
    await Promise.resolve()
    expect(calls).toBe(1)
    pending.resolve(ok(MODELS))
    await loading
    expect(calls).toBe(1)
    controller.dispose()
  })

  it('stops deriving models once disposed mid-load', async () => {
    const gate = Promise.withResolvers<LangGateCatalog>()
    const held = {
      store: createSnapshotStore<{ value: LangGateCatalog | null }>({
        value: CATALOG,
      }),
      load: () => gate.promise,
    }
    const { controller, modelCatalog } = bench({ directory: held })
    const loading = controller.load()
    controller.dispose()
    gate.resolve(CATALOG)
    await loading
    expect(modelCatalog).not.toHaveBeenCalled()
  })

  it('discards a model read that settles after disposal', async () => {
    const pending = Promise.withResolvers<unknown>()
    const { controller } = bench({ modelCatalog: () => pending.promise })
    const loading = controller.load()
    await vi.waitFor(() => {
      expect(controller.store.getSnapshot().modelLoading).toBe(true)
    })
    controller.dispose()
    pending.resolve(ok(MODELS))
    await loading
    expect(controller.store.getSnapshot().modelGroups).toEqual([])
  })

  it('skips a write issued while another save is in flight', async () => {
    const pending = Promise.withResolvers<unknown>()
    const { controller, mutate } = bench({ mutate: () => pending.promise })
    await controller.load()
    void controller.setEnabled(false)
    void controller.setEnabled(true)
    await vi.waitFor(() => {
      expect(mutate).toHaveBeenCalledTimes(1)
    })
    pending.resolve(ok(view(DEFAULTS, 5)))
    await vi.waitFor(() => {
      expect(controller.store.getSnapshot().status).toBe('ready')
    })
    controller.dispose()
  })
})
