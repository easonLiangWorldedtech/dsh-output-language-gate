/**
 * Client-facing wire contract of the output-language gate Host capability.
 *
 * This module is the ONE place the browser half names the Host surface: the
 * generated Remote namespace (`langGate.catalog` / `langGate.set`), the
 * per-Session `langGate` projection value, and the Settings namespace the
 * General-settings row writes. The Host package owns the authoritative
 * declarations; the type-only imports pull those merges into this package's
 * Client face so both surfaces compile against the Host contract alone.
 *
 * @module @deepseek-ai/dsh-client-ui-output-language-gate/client/contract
 */

// Type-only: the gate's wire types plus the Session event, projection, and
// message-source declaration merges.
import type {} from '@deepseek-ai/dsh-output-language-gate/client'
// Type-only: the generated Remote client namespace carrying the `langGate` face.
import type {} from '@deepseek-ai/dsh-output-language-gate/remote'

import type { LangGateSelectionRequest } from '@deepseek-ai/dsh-output-language-gate/client'

/** One Session's selection write without the target id: the Remote request tail. */
export type LangGateSelectionWrite = Omit<LangGateSelectionRequest, 'sessionId'>

export type {
  LangGateCatalog,
  LangGateOption,
  LangGateSelection,
  RegisterKind,
  SelectionRegister,
} from '@deepseek-ai/dsh-output-language-gate/client'

/** Settings namespace the General-settings defaults row reads and writes. */
export const LANG_GATE_SETTINGS_NS = 'output-language-gate'

/** Settings field paths this package writes. */
export const LANG_GATE_FIELDS = {
  enabled: ['enabled'],
  defaultLanguage: ['defaultLanguage'],
  defaultRegister: ['defaultRegister'],
  enable: ['enable'],
  providers: ['scope', 'providers'],
  models: ['scope', 'models'],
  workspaces: ['scope', 'workspaces'],
} satisfies Record<string, string[]>
