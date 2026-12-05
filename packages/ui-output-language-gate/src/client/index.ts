/**
 * Output-language gate surfaces plugin, browser half. Registration surfaces
 * over one Host capability: a composer chip (`conversation.input.left`) that
 * shows and switches the current Session's checked language and register, plus
 * two General-settings rows for the deployment defaults and the check scope.
 * Options come from the Host catalog Remote; the current value reads the
 * Session's `langGate` projection; a pick writes `langGate.set`. Every surface
 * disappears when the Host composes no gate service.
 */
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { SessionId } from '@deepseek-ai/dsh-api-remotes/client'
// Type-only: pulls the ctx.remote merge and the settings wire vocabulary.
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
// Type-only: the settings slot types and the shared describe mirror (this
// package registers a General row).
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
// Type-only: the conversation-owned composer slot declaration.
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
// Type-only: locale plugin's Context merge (ctx.locale).
import type {} from '@deepseek-ai/dsh-client-locale/client'
// Type-only: the renderer's Context merge (ctx.slots) and the slot declarations.
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots'
import { LangGateCatalogDirectory } from './catalog.ts'
import type { LangGateSelectionWrite } from './contract.ts'
import { LanguageChip } from './LanguageChip.tsx'
import type { LanguageChipInjected } from './LanguageChip.tsx'
import { LanguageRow } from './LanguageRow.tsx'
import type { LanguageRowInjected } from './LanguageRow.tsx'
import { LanguageScopeRow } from './LanguageScopeRow.tsx'
import type { LanguageScopeRowInjected } from './LanguageScopeRow.tsx'
import {
  LANGUAGE_GATE_NS, LANGUAGE_GATE_SETTINGS_NS, de, en, es, fr, ja, pt, ru, zh,
} from './locales.ts'
import { LanguageGateSettingsController, type LanguageGatePatternKind } from './settings-store.ts'

export type { LanguageChipInjected, LanguageChipProps } from './LanguageChip.tsx'
export type { LanguageRowInjected, LanguageRowProps } from './LanguageRow.tsx'
export type { LanguageScopeRowInjected, LanguageScopeRowProps } from './LanguageScopeRow.tsx'
export type { LangGateCatalogState } from './catalog.ts'
export type {
  LanguageGateSettingsState,
  LanguageGatePatternKind,
} from './settings-store.ts'

/** Required services (cordis fiber inject), including the gate's Remote namespace. */
export const inject = [
  'connection', 'sessions', 'slots', 'locale', 'remote', 'remote.langGate',
  'remote.settings', 'configForms', 'settingsSchema',
]

/**
 * Client plugin body: register the composer chip and the defaults row.
 * @param ctx - client root context.
 */
export function apply(ctx: ClientContext): void {
  const dictionaries = { zh, en, ja, es, fr, de, ru, pt }
  ctx.effect(
    () => ctx.locale.register(LANGUAGE_GATE_NS, dictionaries),
    'ui-output-language-gate: chip dictionaries',
  )
  ctx.effect(
    () => ctx.locale.register(LANGUAGE_GATE_SETTINGS_NS, dictionaries),
    'ui-output-language-gate: settings row dictionaries',
  )

  const catalog = new LangGateCatalogDirectory(ctx)
  ctx.effect(() => () => { catalog.dispose() }, 'ui-output-language-gate: process catalog directory')

  const select = async (sessionId: SessionId, write: LangGateSelectionWrite): Promise<void> => {
    const result = await ctx.remote.langGate.set({ sessionId, ...write })
    if (!result.ok) throw new Error(`${result.error.code}: ${result.error.message}`)
  }

  // The shared ConfigForm mirror updates after document commits and reconnects.
  const controller = new LanguageGateSettingsController(ctx.configForms.describe(), ctx, catalog)
  ctx.effect(() => () => { controller.dispose() }, 'ui-output-language-gate: settings row controller')

  ctx.slots.inject('settings.general.item', () => ctx.slots.register({
    name: 'settings.general.item',
    id: 'language-gate',
    order: -10,
    locale: LANGUAGE_GATE_SETTINGS_NS,
    inject: (): LanguageRowInjected => ({
      hooks: { languageGate: controller.store },
      load: () => controller.load(),
      setEnabled: enabled => controller.setEnabled(enabled),
      selectDefault: id => controller.selectDefault(id),
    }),
  }, LanguageRow))

  // The scope row follows the defaults row and writes the same namespace.
  ctx.slots.inject('settings.general.item', () => ctx.slots.register({
    name: 'settings.general.item',
    id: 'language-gate-scope',
    order: -9,
    locale: LANGUAGE_GATE_SETTINGS_NS,
    inject: (): LanguageScopeRowInjected => ({
      hooks: { languageGate: controller.store },
      load: () => controller.load(),
      setPatterns: (kind: LanguageGatePatternKind, values: readonly string[]) => controller.setPatterns(kind, values),
      toggleCheck: id => controller.toggleCheck(id),
    }),
  }, LanguageScopeRow))

  ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
    name: 'conversation.input.left',
    id: 'language-gate',
    order: 60,
    locale: LANGUAGE_GATE_NS,
    inject: (_sessionId: SessionId): LanguageChipInjected => ({
      hooks: { catalog: catalog.store },
      select,
    }),
  }, LanguageChip))
}
