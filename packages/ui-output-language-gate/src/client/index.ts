/**
 * Output-language gate surfaces plugin, browser half. Registration surfaces
 * over one Host capability: a composer chip (`conversation.input.left`) that
 * shows and switches the current Session's checked language and register, plus
 * a General-settings section for the deployment defaults, the per-model check
 * scope, and the workspace patterns. Options come from the Host catalog
 * Remote; the model list from the Host session catalog; the current value
 * reads the Session's `langGate` projection; a pick writes `langGate.set`.
 * Every surface disappears when the Host composes no gate service.
 */
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { SessionId } from '@deepseek-ai/dsh-api-remotes/client'
// Type-only: pulls the ctx.remote merge and the settings wire vocabulary.
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
// Type-only: the settings slot types and the shared describe mirror (this
// package registers a General-settings section).
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
// Type-only: the conversation-owned composer slot declaration.
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
// Type-only: locale plugin's Context merge (ctx.locale).
import type {} from '@deepseek-ai/dsh-client-locale/client'
// Type-only: the renderer's Context merge (ctx.slots) and the slot declarations.
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'
import { LangGateCatalogDirectory } from './catalog.ts'
import type { LangGateSelectionWrite } from './contract.ts'
import { LanguageChip } from './LanguageChip.tsx'
import type { LanguageChipInjected } from './LanguageChip.tsx'
import { LanguageGateSection } from './LanguageGateSection.tsx'
import type { LanguageGateSectionInjected } from './LanguageGateSection.tsx'
import {
  LANGUAGE_GATE_NS,
  LANGUAGE_GATE_SETTINGS_NS,
  de,
  en,
  es,
  fr,
  ja,
  pt,
  ru,
  zh,
} from './locales.ts'
import { LanguageGateSettingsController } from './settings-store.ts'

export type {
  LanguageChipInjected,
  LanguageChipProps,
} from './LanguageChip.tsx'
export type {
  LanguageGateSectionInjected,
  LanguageGateSectionProps,
} from './LanguageGateSection.tsx'
export type { LangGateCatalogState } from './catalog.ts'
export type { LanguageGateSettingsState } from './settings-store.ts'

/** Required services (cordis fiber inject), including the gate's Remote namespace. */
export const inject = [
  'connection',
  'sessions',
  'slots',
  'locale',
  'remote',
  'remote.langGate',
  'remote.settings',
  'remote.session',
  'configForms',
  'settingsSchema',
]

/**
 * Client plugin body: register the composer chip and the settings section.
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
    'ui-output-language-gate: settings section dictionaries',
  )

  const catalog = new LangGateCatalogDirectory(ctx)
  ctx.effect(
    () => () => {
      catalog.dispose()
    },
    'ui-output-language-gate: process catalog directory',
  )

  const select = async (
    sessionId: SessionId,
    write: LangGateSelectionWrite,
  ): Promise<void> => {
    const result = await ctx.remote.langGate.set({ sessionId, ...write })
    if (!result.ok)
      throw new Error(`${result.error.code}: ${result.error.message}`)
  }

  // The shared ConfigForm mirror updates after document commits and reconnects.
  const controller = new LanguageGateSettingsController(
    ctx.configForms.describe(),
    ctx,
    catalog,
  )
  ctx.effect(
    () => () => {
      controller.dispose()
    },
    'ui-output-language-gate: settings section controller',
  )

  // Registration-time text (the nav label thunk) shares one bound translate;
  // copy freshness rides the locale revision.
  const t = ctx.locale.bind(LANGUAGE_GATE_SETTINGS_NS)

  // The section follows the Models section in the settings navigation.
  ctx.slots.inject('settings.section', () =>
    ctx.slots.register(
      {
        name: 'settings.section',
        id: 'language-gate',
        order: 20,
        label: () => t('nav'),
        locale: LANGUAGE_GATE_SETTINGS_NS,
        inject: (): LanguageGateSectionInjected => ({
          hooks: { languageGate: controller.store },
          load: () => controller.load(),
          setEnabled: enabled => controller.setEnabled(enabled),
          selectDefault: id => controller.selectDefault(id),
          toggleModel: (provider, model) =>
            controller.toggleModel(provider, model),
          setEntryLanguage: (key, pairId) =>
            controller.setEntryLanguage(key, pairId),
          toggleEntryCheck: (key, id) => controller.toggleEntryCheck(key, id),
          setWorkspaces: values => controller.setWorkspaces(values),
        }),
      },
      LanguageGateSection,
    ),
  )

  ctx.slots.inject('conversation.input.left', () =>
    ctx.slots.register(
      {
        name: 'conversation.input.left',
        id: 'language-gate',
        order: 60,
        locale: LANGUAGE_GATE_NS,
        inject: (_sessionId: SessionId): LanguageChipInjected => ({
          hooks: { catalog: catalog.store },
          select,
        }),
      },
      LanguageChip,
    ),
  )
}
