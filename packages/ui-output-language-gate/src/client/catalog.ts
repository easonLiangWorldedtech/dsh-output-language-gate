/** Identity-stable process catalog of the enabled reply checks' language pairs. */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { ConnectionHandle } from '@deepseek-ai/dsh-client-connection/client'
import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { LangGateCatalog } from './contract.ts'

/** Observable complete catalog for the current Host generation. */
export interface LangGateCatalogState {
  /** Last complete catalog for this generation, or null before one succeeds. */
  value: LangGateCatalog | null
}

/** One latest-result-wins catalog reader shared by the chip and the settings row. */
export class LangGateCatalogDirectory {
  /** Complete snapshot both surfaces read. */
  readonly store: SnapshotStore<LangGateCatalogState> = createSnapshotStore({
    value: null,
  })

  private readonly connection: ConnectionHandle
  private readonly stopGeneration: () => void
  private generationId: number | undefined
  private epoch = 0
  private pending: Promise<void> | undefined
  private failure = new Error('language gate catalog has no complete value')
  private disposed = false

  /**
   * Subscribe to Host generation changes before the first read, closing the
   * install/read race.
   * @param ctx - root Client context carrying Remote and Connection.
   */
  constructor(private readonly ctx: ClientContext) {
    this.connection = ctx.get('connection') as ConnectionHandle
    this.stopGeneration = this.connection.generation.subscribe(() => {
      this.syncGeneration()
    })
    this.syncGeneration()
  }

  /**
   * Resolve a complete current-generation catalog. An active refresh settles
   * before a retained value can be reused.
   * @returns The active Host generation's complete language catalog.
   */
  async load(): Promise<LangGateCatalog> {
    if (this.pending === undefined && this.store.getSnapshot().value === null) this.refresh()
    while (!this.disposed) {
      const generationId = this.connection.generation.getSnapshot()?.id
      if (generationId === undefined) {
        throw new Error('language gate catalog has no active Host connection')
      }
      const pending = this.pending
      if (pending !== undefined) {
        await pending
        continue
      }
      const state = this.store.getSnapshot()
      if (state.value !== null) return state.value
      throw this.failure
    }
    throw new Error('language gate catalog directory is disposed')
  }

  /** Force a fresh complete read for the active connection generation. */
  refresh(): void {
    if (this.disposed) return
    const generationId = this.connection.generation.getSnapshot()?.id
    if (generationId === undefined) return
    this.startRead(generationId)
  }

  /** Stop subscriptions and revoke every late settlement's write access. */
  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    ++this.epoch
    this.pending = undefined
    this.stopGeneration()
  }

  /** Observe generation loss/replacement and hard-clear the old Host value. */
  private syncGeneration(): void {
    const generationId = this.connection.generation.getSnapshot()?.id
    if (this.initialized && generationId === this.generationId) return
    this.initialized = true
    this.generationId = generationId
    ++this.epoch
    this.pending = undefined
    this.failure = new Error('language gate catalog has no complete value')
    this.store.set({ value: null })
    if (generationId !== undefined) this.startRead(generationId)
  }

  /** Start one independent read; the newest epoch in the same generation wins. */
  private startRead(generationId: number): void {
    const epoch = ++this.epoch
    this.failure = new Error('language gate catalog has no complete value')
    const operation = this.ctx.remote.langGate.catalog()
      .then((result) => {
        if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`)
        if (!this.accepts(epoch, generationId)) return
        this.store.set({ value: result.value })
      })
      .catch((error: unknown) => {
        if (!this.accepts(epoch, generationId)) return
        this.failure = error instanceof Error ? error : new Error(String(error))
        this.store.set({ value: null })
      })
      .finally(() => {
        if (this.pending === operation) this.pending = undefined
      })
    this.pending = operation
  }

  /** Fence by disposal, refresh epoch, and the actual Connection generation. */
  private accepts(epoch: number, generationId: number): boolean {
    return !this.disposed
      && epoch === this.epoch
      && generationId === this.generationId
      && this.connection.generation.getSnapshot()?.id === generationId
  }

  /** Whether the directory has entered any Host generation yet. */
  private initialized = false
}
