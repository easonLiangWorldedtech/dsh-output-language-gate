/**
 * Built-in language profiles, the Simplified-only character set, and the
 * merge/validation step that turns configuration into the classifier's
 * profile table.
 *
 * @module @deepseek-ai/dsh-output-language-gate/languages
 */

import type { LanguageComponent, LanguageProfile, RegisterProfile, ScriptName } from './types.ts'

/** Every script the classifier can count. */
export const SCRIPTS: readonly ScriptName[] = ['han', 'latin', 'kana', 'hangul', 'cyrillic']

/**
 * Characters that exist only in the Simplified form. The set is deliberately
 * small and conservative: a Traditional writer never produces any of them, so
 * two hits already identify Simplified text without a language model.
 */
const SIMPLIFIED_ROWS: readonly string[] = [
  '这说时国会对开现电门问学语话车见长认让议讯记讲许论设证评词译试诗询该详误读课谁调谈谢',
  '负贡财贵费赛赞资赏辞迟迁过运还进远违邻页顶顺须频题颜额风飞饭马鸟鸡点党齐齿龙龟',
  '个们体关兴农冲决况净减与万专业丝两严临为丽举义乌乐习乡书买乱争于亏云亚产亲亿仅从',
  '仓仪价众优伟传伤伪余侦侧债倾偿储儿兑兰养兽冈苏补补观规视览觉亲',
]

/** Characters only Simplified writing produces; two hits identify Simplified text. */
export const SIMPLIFIED_ONLY: ReadonlySet<string> = new Set(SIMPLIFIED_ROWS.flatMap(row => row.split('')))

/**
 * Deployment-wide language labels for one profile, including its register.
 * @param profile - the language profile.
 * @param register - the resolved register profile, or undefined when none applies.
 * @returns the label, e.g. `繁體中文（香港）口語`.
 */
export function languageLabel(profile: LanguageProfile, register: RegisterProfile | undefined): string {
  return register === undefined ? profile.label : `${profile.label}${register.label}`
}

/** Built-in profiles; configuration entries replace a profile of the same id. */
export const BUILTIN_LANGUAGES: Readonly<Record<string, LanguageProfile>> = {
  'zh-hk': {
    label: '繁體中文（香港）',
    components: [{ script: 'han', minShare: 0.5 }, { script: 'latin' }],
    traditionalOnly: true,
    registers: {
      colloquial: {
        label: '口語',
        markers: ['嘅', '喺', '唔', '咗', '啲', '嗰', '乜', '睇', '佢', '哋', '冇', '嚟', '噉', '咁', '俾', '揀', '搞', '係'],
      },
      formal: {
        label: '書面語',
        markers: ['的', '在', '不', '了', '這', '那', '們', '沒', '來', '給', '是'],
      },
    },
  },
  'zh-hk+en': {
    label: '繁體中文（香港）＋English',
    primaryLabel: '繁體中文（香港）',
    components: [{ script: 'han', minShare: 0.5 }, { script: 'latin' }],
    traditionalOnly: true,
    registers: {
      colloquial: {
        label: '口語',
        markers: ['嘅', '喺', '唔', '咗', '啲', '嗰', '乜', '睇', '佢', '哋', '冇', '嚟', '噉', '咁', '俾', '揀', '搞', '係'],
      },
      formal: {
        label: '書面語',
        markers: ['的', '在', '不', '了', '這', '那', '們', '沒', '來', '給', '是'],
      },
    },
  },
  en: {
    label: 'English',
    components: [{ script: 'latin', minShare: 0.6 }],
  },
  'ja-en': {
    label: '日本語＋English',
    components: [{ script: 'kana', minShare: 0.05 }, { script: 'han' }, { script: 'latin', maxShare: 0.7 }],
  },
}

/** Profile id grammar: lowercase, digits, and the joiners a combined id needs. */
const LANGUAGE_ID = /^[a-z0-9][a-z0-9+._-]*$/u

/**
 * Validate one configured profile. Misconfiguration fails loud at load rather
 * than silently widening what the gate accepts.
 * @param id - profile id the check refers to.
 * @param profile - configured profile.
 * @returns the profile unchanged, for a fluent merge.
 */
export function validateLanguage(id: string, profile: LanguageProfile): LanguageProfile {
  if (!LANGUAGE_ID.test(id)) {
    throw new Error(`output-language-gate: invalid language id "${id}" — use lowercase letters, digits, and + . _ -`)
  }
  if (typeof profile.label !== 'string' || profile.label.length === 0) {
    throw new Error(`output-language-gate: language "${id}" needs a non-empty label`)
  }
  if (profile.components.length === 0) {
    throw new Error(`output-language-gate: language "${id}" needs at least one component`)
  }
  let minimumSum = 0
  for (const component of profile.components) {
    if (!SCRIPTS.includes(component.script)) {
      throw new Error(`output-language-gate: language "${id}" names unknown script "${component.script}"`)
    }
    for (const bound of ['minShare', 'maxShare'] as const) {
      const value = component[bound]
      if (value !== undefined && (!Number.isFinite(value) || value < 0 || value > 1)) {
        throw new Error(`output-language-gate: language "${id}" ${bound} must be between 0 and 1`)
      }
    }
    if (component.minShare !== undefined && component.maxShare !== undefined && component.minShare > component.maxShare) {
      throw new Error(`output-language-gate: language "${id}" minShare exceeds maxShare for script "${component.script}"`)
    }
    minimumSum += component.minShare ?? 0
  }
  if (minimumSum > 1) {
    throw new Error(`output-language-gate: language "${id}" minShare values sum to more than 1`)
  }
  const registers = profile.registers
  if (registers !== undefined) {
    for (const name of ['colloquial', 'formal'] as const) {
      const register = registers[name]
      if (register === undefined) continue
      validateRegister(id, name, register)
    }
  }
  return profile
}

/** Validate one register definition: a label and at least one non-empty marker. */
function validateRegister(id: string, name: 'colloquial' | 'formal', register: RegisterProfile): void {
  if (typeof register.label !== 'string' || register.label.length === 0) {
    throw new Error(`output-language-gate: language "${id}" register "${name}" needs a non-empty label`)
  }
  if (!Array.isArray(register.markers) || register.markers.length === 0) {
    throw new Error(`output-language-gate: language "${id}" register "${name}" needs at least one marker`)
  }
  for (const marker of register.markers) {
    if (typeof marker !== 'string' || marker.length === 0) {
      throw new Error(`output-language-gate: language "${id}" register "${name}" contains an empty marker`)
    }
  }
}

/**
 * Merge configured profiles over the built-ins and validate every entry.
 * @param configured - deployment-configured profiles, keyed by id.
 * @returns the complete validated profile table.
 */
export function mergeLanguages(configured: Record<string, LanguageProfile> | undefined): Record<string, LanguageProfile> {
  const merged: Record<string, LanguageProfile> = { ...BUILTIN_LANGUAGES }
  for (const [id, profile] of Object.entries(configured ?? {})) {
    merged[id] = validateLanguage(id, profile)
  }
  return merged
}

/**
 * One component's share bounds as a readable phrase, used by refusal reasons.
 * @param component - the language component.
 * @returns the phrase, e.g. `han ≥60%`.
 */
export function componentBound(component: LanguageComponent): string {
  const parts: string[] = [component.script]
  if (component.minShare !== undefined) parts.push(`≥${percent(component.minShare)}`)
  if (component.maxShare !== undefined) parts.push(`≤${percent(component.maxShare)}`)
  return parts.join(' ')
}

/**
 * Render a 0..1 share as a whole percentage.
 * @param share - the measured share.
 * @returns the percentage phrase, e.g. `60%`.
 */
export function percent(share: number): string {
  return `${Math.round(share * 100)}%`
}
