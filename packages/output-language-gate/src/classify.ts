/**
 * Pure text classification for the output-language gate. Strips the parts of a
 * model-authored text that are not prose (code, URLs, front matter, tables,
 * configured ignore patterns), counts Letter-like scripts, and decides whether
 * the remaining prose satisfies one language profile and register.
 *
 * @module @deepseek-ai/dsh-output-language-gate/classify
 */

import { SIMPLIFIED_ONLY, percent } from './languages.ts'
import type { LanguageProfile, RegisterKind, ScriptName } from './types.ts'

/** Deployment-tunable classifier thresholds. */
export interface ClassifierConfig {
  /** Shortest prose (in letter-like characters) still judged; shorter text passes. */
  minProseChars: number
  /** Simplified-only hits that fail a Traditional-only profile. */
  simplifiedHitLimit: number
  /** Share of a script the profile does not list that still passes. */
  strayScriptShare: number
  /** Colloquial marker occurrences a colloquial check requires. */
  colloquialMinHits: number
  /** Colloquial marker occurrences a formal check admits. */
  formalColloquialLimit: number
  /** Distance from a threshold that makes the auxiliary judge arbitrate. */
  grayZone: number
}

/** Classifier defaults; every field is deployment-configurable. */
export const DEFAULT_CLASSIFIER: ClassifierConfig = {
  minProseChars: 24,
  simplifiedHitLimit: 2,
  strayScriptShare: 0.05,
  colloquialMinHits: 2,
  formalColloquialLimit: 1,
  grayZone: 0.1,
}

/** Script counts and shares measured over the stripped prose. */
export interface ClassifyStats {
  /** Count of each script's letter-like characters. */
  readonly counts: Record<ScriptName, number>
  /** Total letter-like characters counted. */
  readonly total: number
  /** Each script's share of {@link ClassifyStats.total}. */
  readonly shares: Record<ScriptName, number>
  /** Characters from the Simplified-only set. */
  readonly simplifiedHits: number
  /** Occurrences of the profile's colloquial markers. */
  readonly colloquialHits: number
}

/** Which language rule the text failed. */
export type ClassifyKind = 'script' | 'simplified' | 'register'

/** One classification verdict. */
export interface ClassifyResult {
  /** Whether the text satisfies the profile and register. */
  readonly ok: boolean
  /** The failed rule, absent when the text passes. */
  readonly kind?: ClassifyKind
  /** Measured statistics, used by messages and assertions. */
  readonly stats: ClassifyStats
  /** Whether the verdict sits within the gray zone and may be arbitrated. */
  readonly borderline: boolean
  /** Short human-readable measurement, e.g. `Han 8% (needs ≥50%), Latin 88%`. */
  readonly detail: string
}

/** Display names for the script names used in messages. */
const SCRIPT_LABELS: Record<ScriptName, string> = {
  han: 'Han',
  latin: 'Latin',
  kana: 'Kana',
  hangul: 'Hangul',
  cyrillic: 'Cyrillic',
}

const EMPTY_COUNTS = (): Record<ScriptName, number> => ({ han: 0, latin: 0, kana: 0, hangul: 0, cyrillic: 0 })

/**
 * Remove everything that is not prose: fenced and inline code, HTML comments,
 * links and bare URLs, leading front matter, table separator rows, bare
 * technical tokens (version strings, drive and slash paths, digit-bearing
 * identifiers, and mid-sentence all-caps abbreviations), and any configured
 * ignore pattern.
 * @param text - the authored text.
 * @param ignorePatterns - extra regular expressions removed before counting.
 * @returns the prose the classifier counts.
 */
export function stripProse(text: string, ignorePatterns: readonly string[] = []): string {
  let out = text
    .replace(/```[\s\S]*?```/gu, ' ')
    .replace(/~~~[\s\S]*?~~~/gu, ' ')
    .replace(/`[^`\n]*`/gu, ' ')
    .replace(/<!--[\s\S]*?-->/gu, ' ')
    .replace(/!?\[[^\]]*\]\([^)]*\)/gu, ' ')
    .replace(/(?:https?|file):\/\/\S+/gu, ' ')
    .replace(/www\.\S+/gu, ' ')
    .replace(/[A-Za-z]?\d+(?:\.\d+)+[A-Za-z]*/gu, ' ')
    .replace(/[A-Za-z]:[/\\][A-Za-z0-9._\-/\\]*/gu, ' ')
    .replace(/(?:\.{1,2}\/)?\/?[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)+/gu, ' ')
    .replace(/\b[A-Za-z]*\d[A-Za-z0-9]*\b/gu, ' ')
  out = out.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/u, ' ')
  out = out.replace(/^[ \t]*\|?[ \t:|-]+\|[ \t:|-]*$/gmu, ' ')
  out = out.replace(/\b[A-Z]{2,6}\b/gu, (match: string, offset: number, source: string) => {
    const before = source.slice(0, offset)
    return before === '' || /[.!?]\s+$/.test(before) || /\n\s*$/.test(before) ? match : ' '
  })
  for (const pattern of ignorePatterns) {
    out = out.replace(new RegExp(pattern, 'gu'), ' ')
  }
  return out
}

/** Whether a code point is an ASCII or Latin-1/Extended Latin letter. */
function isLatin(code: number): boolean {
  if (code >= 0x41 && code <= 0x5a) return true
  if (code >= 0x61 && code <= 0x7a) return true
  // Latin-1 Supplement and Latin Extended-A/B, excluding × and ÷.
  return code >= 0xc0 && code <= 0x24f && code !== 0xd7 && code !== 0xf7
}

/** Count every letter-like script and the Simplified-only and colloquial hits. */
function measure(prose: string, profile: LanguageProfile): ClassifyStats {
  const counts = EMPTY_COUNTS()
  let simplifiedHits = 0
  for (const char of prose) {
    /* v8 ignore next -- codePointAt(0) of a for..of code point is always defined */
    const code = char.codePointAt(0) ?? 0
    if (code >= 0x3400 && code <= 0x4dbf) counts.han += 1
    else if (code >= 0x4e00 && code <= 0x9fff) counts.han += 1
    else if (code >= 0xf900 && code <= 0xfaff) counts.han += 1
    else if (code >= 0x3040 && code <= 0x30ff) counts.kana += 1
    else if (code >= 0x31f0 && code <= 0x31ff) counts.kana += 1
    else if (code >= 0xac00 && code <= 0xd7af) counts.hangul += 1
    else if (code >= 0x0400 && code <= 0x04ff) counts.cyrillic += 1
    else if (isLatin(code)) counts.latin += 1
    if (profile.traditionalOnly === true && SIMPLIFIED_ONLY.has(char)) simplifiedHits += 1
  }
  const total = counts.han + counts.latin + counts.kana + counts.hangul + counts.cyrillic
  const shares = EMPTY_COUNTS()
  if (total > 0) {
    for (const script of Object.keys(counts) as ScriptName[]) shares[script] = counts[script] / total
  }
  return { counts, total, shares, simplifiedHits, colloquialHits: countOccurrences(prose, profile.registers?.colloquial?.markers ?? []) }
}

/** Count how many times any of the markers occurs in the text. */
function countOccurrences(text: string, markers: readonly string[]): number {
  let hits = 0
  for (const marker of markers) {
    let index = text.indexOf(marker)
    while (index !== -1) {
      hits += 1
      index = text.indexOf(marker, index + marker.length)
    }
  }
  return hits
}

/** Whether a measured share sits within the gray zone of a bound or of zero. */
function near(value: number, bound: number, grayZone: number): boolean {
  return Math.abs(value - bound) <= grayZone
}

/**
 * Classify one text against a language profile and register.
 * @param text - the authored text (code and URLs are stripped first).
 * @param profile - the language profile it must satisfy.
 * @param register - the required register, or `any` to skip the register rule.
 * @param config - deployment thresholds.
 * @param ignorePatterns - extra regular expressions removed before counting.
 * @returns the verdict, its measured statistics, and whether it is borderline.
 */
export function classify(
  text: string,
  profile: LanguageProfile,
  register: RegisterKind,
  config: ClassifierConfig = DEFAULT_CLASSIFIER,
  ignorePatterns: readonly string[] = [],
): ClassifyResult {
  const stats = measure(stripProse(text, ignorePatterns), profile)
  if (stats.total < config.minProseChars) {
    return { ok: true, stats, borderline: false, detail: `too short to judge (${stats.total} chars)` }
  }
  const listed = new Set(profile.components.map(component => component.script))
  const bounds = profile.components
    .map(component => `${SCRIPT_LABELS[component.script]} ${percent(stats.shares[component.script])}`)
    .join(', ')
  let borderline = stats.total - config.minProseChars <= config.grayZone * stats.total
  for (const script of Object.keys(stats.shares) as ScriptName[]) {
    if (!listed.has(script) && stats.shares[script] > config.strayScriptShare) {
      return {
        ok: false,
        kind: 'script',
        stats,
        borderline: near(stats.shares[script], config.strayScriptShare, config.grayZone),
        detail: `${bounds}; ${SCRIPT_LABELS[script]} is not allowed here`,
      }
    }
    if (!listed.has(script)) {
      const share = stats.shares[script]
      borderline = borderline || (share > 0 && near(share, config.strayScriptShare, config.grayZone))
    }
  }
  for (const component of profile.components) {
    const share = stats.shares[component.script]
    if (component.minShare !== undefined && share < component.minShare) {
      return {
        ok: false,
        kind: 'script',
        stats,
        borderline: near(share, component.minShare, config.grayZone),
        detail: `${bounds}; needs ${SCRIPT_LABELS[component.script]} ≥${percent(component.minShare)}`,
      }
    }
    if (component.maxShare !== undefined && share > component.maxShare) {
      return {
        ok: false,
        kind: 'script',
        stats,
        borderline: near(share, component.maxShare, config.grayZone),
        detail: `${bounds}; needs ${SCRIPT_LABELS[component.script]} ≤${percent(component.maxShare)}`,
      }
    }
    if (component.minShare !== undefined) borderline = borderline || near(share, component.minShare, config.grayZone)
    if (component.maxShare !== undefined) borderline = borderline || near(share, component.maxShare, config.grayZone)
  }
  if (profile.traditionalOnly === true && stats.simplifiedHits >= config.simplifiedHitLimit) {
    return {
      ok: false,
      kind: 'simplified',
      stats,
      borderline: Math.abs(stats.simplifiedHits - config.simplifiedHitLimit) <= 1,
      detail: `${bounds}; ${stats.simplifiedHits} Simplified-only characters`,
    }
  }
  if (profile.traditionalOnly === true) {
    borderline = borderline || Math.abs(stats.simplifiedHits - config.simplifiedHitLimit) <= 1
  }
  const colloquial = profile.registers?.colloquial?.markers ?? []
  if (register === 'colloquial' && colloquial.length > 0) {
    if (stats.colloquialHits < config.colloquialMinHits) {
      return {
        ok: false,
        kind: 'register',
        stats,
        borderline: Math.abs(stats.colloquialHits - config.colloquialMinHits) <= 1,
        detail: `${bounds}; ${stats.colloquialHits} colloquial markers, needs ≥${config.colloquialMinHits}`,
      }
    }
    borderline = borderline || Math.abs(stats.colloquialHits - config.colloquialMinHits) <= 1
  }
  if (register === 'formal' && colloquial.length > 0) {
    if (stats.colloquialHits > config.formalColloquialLimit) {
      return {
        ok: false,
        kind: 'register',
        stats,
        borderline: Math.abs(stats.colloquialHits - config.formalColloquialLimit) <= 1,
        detail: `${bounds}; ${stats.colloquialHits} colloquial markers, formal text admits ≤${config.formalColloquialLimit}`,
      }
    }
    borderline = borderline || Math.abs(stats.colloquialHits - config.formalColloquialLimit) <= 1
  }
  return { ok: true, stats, borderline, detail: bounds }
}

/**
 * Measured percentages used by the fixed user-and-model-facing texts.
 * @param stats - the classification measurement.
 * @returns the headline phrase, e.g. `Han 100%, Latin 0%`.
 */
export function headline(stats: ClassifyStats): string {
  return `Han ${percent(stats.shares.han)}, Latin ${percent(stats.shares.latin)}`
}
