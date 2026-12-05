import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { LangGateCatalog } from '../src/client/contract.ts'
import { LangGateCatalogDirectory } from '../src/client/catalog.ts'

const FIRST: LangGateCatalog = {
  enabled: true,
  defaultLanguage: 'zh-hk',
  defaultRegister: 'colloquial',
  checks: ['reply-language'],
  options: [{ id: 'zh-hk:colloquial', label: 'a', language: 'zh-hk', register: 'colloquial' }],
}
const SECOND: LangGateCatalog = {
  enabled: true,
  defaultLanguage: 'en',
  defaultRegister: 'any',
  checks: ['reply-language'],
  options: [{ id: 'en:any', label: 'b', language: 'en', register: 'any' }],
}

class Generation {
  readonly #store = createSnapshotStore<{ id?: number }>({})
  readonly #listeners = new Set<() => void>()
  readonly #subscriptions = new Set<() => void>()
  getSnapshot(): { id?: number } { return this.#store.getSnapshot() }
  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener)
    this.#subscriptions.add(() => this.#listeners.delete(listener))
    return () => { this.#listeners.delete(listener); this.#subscriptions.delete(() => this.#listeners.delete(listener)) }
  }
  publish(id?: number): void {
    this.#store.set(id === undefined ? {} : { id })
    for (const listener of this.#listeners) listener()
  }
  unsubscribeAll(): void { for (const unsubscribe of this.#subscriptions) unsubscribe() }
}

function fixture(catalogs: (LangGateCatalog | Error)[]) {
  let call = 0
  const generation = new Generation()
  const ctx = {
    get: (name: string) => name === 'connection' ? { generation } : undefined,
    remote: { langGate: { catalog: () => {
      const result = catalogs[Math.min(call++, catalogs.length - 1)]
      return Promise.resolve(result instanceof Error ? { ok: false as const, error: result } : { ok: true as const, value: result })
    } } },
  }
  return { ctx, generation }
}

let directory: LangGateCatalogDirectory | undefined

afterEach(() => {
  directory?.dispose()
  directory = undefined
})

describe('LangGateCatalogDirectory', () => {
  it('settles a read against one Host generation and fences later replies', async () => {
    const { ctx, generation } = fixture([FIRST, SECOND])
    generation.publish(1)
    directory = new LangGateCatalogDirectory(ctx as never)
    expect(await directory.load()).toEqual(FIRST)
    generation.publish(undefined)
    await expect(directory.load()).rejects.toThrow('no active Host connection')
  })

  it('surfaces a rejected catalog read', async () => {
    const { ctx, generation } = fixture([new Error('gateway/unavailable')])
    generation.publish(1)
    directory = new LangGateCatalogDirectory(ctx as never)
    await expect(directory.load()).rejects.toThrow('gateway/unavailable')
  })

  it('re-reads a complete value after a generation change', async () => {
    const { ctx, generation } = fixture([FIRST, SECOND])
    generation.publish(1)
    directory = new LangGateCatalogDirectory(ctx as never)
    expect(await directory.load()).toEqual(FIRST)
    generation.publish(2)
    expect(await directory.load()).toEqual(SECOND)
    expect(directory.store.getSnapshot().value).toEqual(SECOND)
  })

  it('drops the cached value on disconnect and keeps reading after reconnect', async () => {
    const { ctx, generation } = fixture([FIRST, SECOND])
    generation.publish(1)
    directory = new LangGateCatalogDirectory(ctx as never)
    expect(await directory.load()).toEqual(FIRST)
    generation.publish(undefined)
    expect(directory.store.getSnapshot().value).toBeNull()
    generation.publish(3)
    expect(await directory.load()).toEqual(SECOND)
  })

  it('refreshes a fresh complete read for the active generation', async () => {
    const { ctx, generation } = fixture([FIRST, SECOND])
    generation.publish(1)
    directory = new LangGateCatalogDirectory(ctx as never)
    const dir = directory
    expect(await directory.load()).toEqual(FIRST)
    directory.refresh()
    await vi.waitFor(() => { expect(dir.store.getSnapshot().value).toEqual(SECOND) })
  })

  it('skips refresh and rejects load without an active generation', async () => {
    const { ctx, generation } = fixture([FIRST])
    generation.publish(1)
    directory = new LangGateCatalogDirectory(ctx as never)
    expect(await directory.load()).toEqual(FIRST)
    generation.publish(undefined)
    directory.refresh()
    await expect(directory.load()).rejects.toThrow('no active Host connection')
  })

  it('ignores refresh after disposal', async () => {
    const { ctx, generation } = fixture([FIRST])
    generation.publish(1)
    directory = new LangGateCatalogDirectory(ctx as never)
    expect(await directory.load()).toEqual(FIRST)
    directory.dispose()
    directory.refresh()
    expect(directory.store.getSnapshot().value).toEqual(FIRST)
  })

  it('clears and re-reads when the generation changes, ignoring repeats', async () => {
    const { ctx, generation } = fixture([FIRST, SECOND])
    generation.publish(undefined)
    directory = new LangGateCatalogDirectory(ctx as never)
    const dir = directory
    generation.publish(1)
    await vi.waitFor(() => { expect(dir.store.getSnapshot().value).toEqual(FIRST) })
    generation.publish(1)
    generation.publish(2)
    await vi.waitFor(() => { expect(dir.store.getSnapshot().value).toEqual(SECOND) })
  })

  it('drops a late settlement whose generation already changed', async () => {
    const settle = Promise.withResolvers<{ ok: true; value: LangGateCatalog }>()
    let calls = 0
    const generation = new Generation()
    generation.publish(1)
    const ctx = {
      get: (name: string) => name === 'connection' ? { generation } : undefined,
      remote: { langGate: { catalog: () => {
        calls += 1
        return calls === 1 ? Promise.resolve({ ok: true as const, value: FIRST }) : settle.promise
      } } },
    }
    directory = new LangGateCatalogDirectory(ctx as never)
    const dir = directory
    expect(await directory.load()).toEqual(FIRST)
    generation.publish(2)
    generation.publish(3)
    settle.reject(new Error('late'))
    await vi.waitFor(() => { expect(dir.store.getSnapshot().value).toBeNull() })
    expect(calls).toBe(3)
  })

  it('ignores generation publishes after disposal', async () => {
    const { ctx, generation } = fixture([FIRST, SECOND])
    generation.publish(1)
    directory = new LangGateCatalogDirectory(ctx as never)
    expect(await directory.load()).toEqual(FIRST)
    directory.dispose()
    generation.publish(2)
    expect(directory.store.getSnapshot().value).toEqual(FIRST)
  })

  it('names a non-Error catalog rejection', async () => {
    const generation = new Generation()
    generation.publish(1)
    const ctx = {
      get: (name: string) => name === 'connection' ? { generation } : undefined,
      remote: { langGate: { catalog: () => Promise.resolve().then(() => { throw 'boom' }) } },
    }
    directory = new LangGateCatalogDirectory(ctx as never)
    await expect(directory.load()).rejects.toThrow('boom')
  })

  it('keeps an in-flight read fenced by disposal', async () => {
    const { ctx, generation } = fixture([FIRST])
    generation.publish(1)
    directory = new LangGateCatalogDirectory(ctx as never)
    const pending = directory.load()
    directory.dispose()
    await expect(pending).rejects.toThrow('catalog directory is disposed')
  })
})
