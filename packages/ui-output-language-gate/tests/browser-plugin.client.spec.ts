/**
 * ui-output-language-gate browser half on a real cordis Context with fake
 * session/connection faces: the plugin registers the composer chip and the
 * General-settings row over the Host catalog Remote, both leave with the fiber
 * (HMR safety), and a rejected selection write surfaces to the caller.
 */
import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import type { SessionId } from '@deepseek-ai/dsh-api-remotes/client'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { TestRemote } from '@deepseek-ai/dsh-client-test-runtime'
import { remoteDefaultResponses } from '@deepseek-ai/dsh-client-test-runtime/src/assembly/remote-default-responses.ts'
import { RemoteMock } from '@deepseek-ai/dsh-remote-mock'
import { apply as settingsApply, inject as settingsInject } from '@deepseek-ai/dsh-client-ui-settings/client'
import { LanguageChip } from '../src/client/LanguageChip.tsx'
import { LanguageRow } from '../src/client/LanguageRow.tsx'
import { LanguageScopeRow } from '../src/client/LanguageScopeRow.tsx'
import { apply, inject } from '../src/client/index.ts'
import { LANGUAGE_GATE_NS } from '../src/client/locales.ts'
import type { LangGateCatalog, LangGateSelectionWrite } from '../src/client/contract.ts'

const sid = (k: string): SessionId => k as SessionId

type SetWrite = { sessionId: SessionId } & LangGateSelectionWrite
type SetResult =
  | { ok: true; value: SetWrite }
  | { ok: false; error: { code: string; message: string; details: Record<string, unknown> } }

interface ChipInjected {
  hooks: { catalog: { getSnapshot(): { value: LangGateCatalog | null } } }
  select: (id: SessionId, write: LangGateSelectionWrite) => Promise<void>
}
interface RowInjected {
  hooks: { languageGate: { getSnapshot(): { status: string } } }
  load: () => Promise<void>
  setEnabled: (enabled: boolean) => Promise<void>
  selectDefault: (id: string) => Promise<void>
}
interface ChipEntry {
  options?: { id: string; order: number }
  inject?: (sessionId: SessionId) => ChipInjected
}
interface RowEntry {
  options?: { id: string; order: number }
  inject?: () => RowInjected
}
interface ScopeRowInjected {
  hooks: { languageGate: { getSnapshot(): { status: string } } }
  load: () => Promise<void>
  setPatterns: (kind: string, values: readonly string[]) => Promise<void>
  toggleCheck: (id: string) => Promise<void>
}
interface ScopeRowEntry {
  options?: { id: string; order: number }
  inject?: () => ScopeRowInjected
}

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

async function bench() {
  const ctx = new Context()
  await ctx.plugin(SlotRegistry)
  const locale = new LocaleRuntime(ctx)
  locale.setLocale('en')
  ctx.provide('locale', locale)
  const mock = RemoteMock.create().load(remoteDefaultResponses)
  onTestFinished(() => { mock.assertNoUnmatched() })
  let catalog = CATALOG
  let catalogCalls = 0
  const set = vi.fn((request: SetWrite): Promise<SetResult> => Promise.resolve({ ok: true, value: request }))
  const langGate = {
    catalog: () => {
      catalogCalls += 1
      return Promise.resolve({ ok: true as const, value: catalog })
    },
    set,
  }
  new TestRemote(ctx, { settings: mock.remote.settings, langGate })
  ctx.provide('connection', {
    generation: {
      getSnapshot: () => ({ id: 1, host: { home: '/host', isLoopback: true } }),
      subscribe: () => () => {},
    },
  } as never)
  ctx.slots.register({
    name: 'root',
    children: {
      'settings.general.item': { kind: 'list', scope: 'root' },
      'conversation.input.left': { kind: 'list', scope: 'session' },
    },
  } as never, () => null)
  await ctx.plugin({ inject: [...settingsInject], apply: settingsApply }).await()
  const values = new Map<SessionId, unknown>()
  ctx.provide('sessions', {
    binding: (id: SessionId) => (values.has(id)
      ? {
        sessionId: id,
        session: {
          projections: {
            faceOf: (key: string) => ({
              getSnapshot: () => (key === 'langGate' ? values.get(id) : undefined),
              subscribe: () => () => {},
            }),
          },
        },
      }
      : undefined),
  })
  const fiber = ctx.plugin({ inject: [...inject], apply })
  await fiber.await()
  await vi.waitFor(() => { expect(catalogCalls).toBe(1) })
  return {
    ctx, fiber, locale, values, set,
    chip: () => ctx.slots.entries('conversation.input.left')
      .find(entry => entry.component === LanguageChip) as ChipEntry | undefined,
    row: () => ctx.slots.entries('settings.general.item')
      .find(entry => entry.component === LanguageRow) as RowEntry | undefined,
    scopeRow: () => ctx.slots.entries('settings.general.item')
      .find(entry => entry.component === LanguageScopeRow) as ScopeRowEntry | undefined,
    setCatalog: (value: LangGateCatalog) => { catalog = value },
  }
}

describe('ui-output-language-gate browser plugin', () => {
  it('registers the composer chip with its catalog and writers', async () => {
    const b = await bench()
    const row = b.row()!
    expect(row.options).toEqual({ id: 'language-gate', order: -10 })
    const chip = b.chip()!
    expect(chip.options).toEqual({ id: 'language-gate', order: 60 })
    const injected = chip.inject!(sid('s1'))
    expect(injected.hooks.catalog.getSnapshot().value).toEqual(CATALOG)
    await expect(injected.select(sid('s1'), { enabled: true, language: 'en', register: 'any' })).resolves.toBeUndefined()
    expect(b.set).toHaveBeenCalledExactlyOnceWith({
      sessionId: sid('s1'), enabled: true, language: 'en', register: 'any',
    })
  })

  it('surfaces a rejected selection write to the caller', async () => {
    const b = await bench()
    b.set.mockImplementationOnce(() => Promise.resolve({
      ok: false as const,
      error: { code: 'gateway/internal', message: 'write refused', details: {} },
    }))
    const injected = b.chip()!.inject!(sid('s1'))
    await expect(injected.select(sid('s1'), { enabled: false }))
      .rejects.toThrow('gateway/internal: write refused')
  })

  it('registers the settings row over the shared settings mirror', async () => {
    const b = await bench()
    const injected = b.row()!.inject!()
    expect(typeof injected.load).toBe('function')
    await injected.load()
    // The scripted Host keeps no gate settings namespace, so the row reports
    // itself unavailable instead of claiming a value.
    expect(injected.hooks.languageGate.getSnapshot().status).toBe('unavailable')
    await injected.setEnabled(false)
    await injected.selectDefault('en:any')
  })

  it('registers the check-scope row after the defaults row', async () => {
    const b = await bench()
    const scope = b.scopeRow()!
    expect(scope.options).toEqual({ id: 'language-gate-scope', order: -9 })
    const injected = scope.inject!()
    expect(typeof injected.load).toBe('function')
    expect(typeof injected.setPatterns).toBe('function')
    expect(typeof injected.toggleCheck).toBe('function')
    await injected.load()
    expect(injected.hooks.languageGate.getSnapshot().status).toBe('unavailable')
    await injected.setPatterns('providers', ['deepseek*'])
    await injected.toggleCheck('reply-language')
  })

  it('publishes both namespaces through the locale service', async () => {
    const b = await bench()
    expect(b.locale.bind(LANGUAGE_GATE_NS)('off')).toBe('Off')
    expect(b.locale.bind('settings.languageGate')('title')).toBe('Language check')
  })

  it('removes every contribution when the fiber disposes (HMR safety)', async () => {
    const b = await bench()
    expect(b.chip()).toBeDefined()
    expect(b.row()).toBeDefined()
    expect(b.scopeRow()).toBeDefined()
    await b.fiber.dispose()
    expect(b.chip()).toBeUndefined()
    expect(b.row()).toBeUndefined()
    expect(b.scopeRow()).toBeUndefined()
  })
})
