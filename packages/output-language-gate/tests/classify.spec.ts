import { describe, expect, it } from 'vitest'
import { classify, headline, stripProse } from '../src/classify.ts'
import { BUILTIN_LANGUAGES } from '../src/languages.ts'

const zhHK = BUILTIN_LANGUAGES['zh-hk']!
const zhHKEn = BUILTIN_LANGUAGES['zh-hk+en']!
const en = BUILTIN_LANGUAGES.en!
const NL = String.fromCharCode(10)
const FENCE = '```'

const colloquial = '我而家會幫你睇下呢個檔案嘅內容，同埋會解釋返啲錯誤俾你聽，唔使擔心。'
const formal = '我會替你查看這個檔案的內容，然後解釋當中的錯誤，請不用擔心。'
const english = 'This file contains the configuration for the local model server and its retry policy.'

describe('stripProse', () => {
  it('removes fenced code, inline code, and URLs', () => {
    const text = [
      '這是一段中文說明。',
      '',
      FENCE + 'js',
      'const english = "hello world"',
      FENCE,
      '',
      '看 `npm install` 與 https://example.com/docs 。',
    ].join(NL)
    const stripped = stripProse(text)
    expect(stripped).not.toContain('hello world')
    expect(stripped).not.toContain('npm install')
    expect(stripped).not.toContain('example.com')
    expect(stripped).toContain('這是一段中文說明')
  })

  it('removes leading front matter, HTML comments, and table separators', () => {
    const text = [
      '---',
      'title: English title',
      'tags: [one, two]',
      '---',
      '',
      '| a | b |',
      '| --- | --- |',
      '| 中文 | 內容 |',
      '<!-- english comment -->',
    ].join(NL)
    const stripped = stripProse(text)
    expect(stripped).not.toContain('English title')
    expect(stripped).not.toContain('---')
    expect(stripped).not.toContain('english comment')
  })

  it('applies configured ignore patterns', () => {
    const stripped = stripProse('保留中文 [tool] english-token', ['\\[tool\\]', 'english-token'])
    expect(stripped).toContain('保留中文')
    expect(stripped).not.toContain('english-token')
  })
})


describe('technical identifiers', () => {
  const tech = '呢份報告記錄咗 M5 Max 機上跑 oMLX 0.8.5 嘅基準測試：Qwen4-35B-A3B 用 oQ4e-mtp 量化，block 8192、token/s 同 KV cache 嘅設定都寫咗入 C:/work/bench/result.md，V26.12.1 嘅回歸測試見 /api/status，2.00bpw 嘅 TRC 數值同 PLE 開關都有記低，方便之後跟進。'
  const enTech = 'This report records the benchmark of oMLX 0.8.5 on M5 Max: Qwen4-35B-A3B quantized with oQ4e-mtp, block 8192, token/s and KV cache settings are written into C:/work/bench/result.md, the V26.12.1 regression is at /api/status, and the 2.00bpw TRC numbers and PLE switch are logged.'

  it('passes Traditional technical prose with bare identifiers', () => {
    const result = classify(tech, zhHK, 'colloquial')
    expect(result.ok).toBe(true)
    expect(result.stats.shares.han).toBeGreaterThanOrEqual(0.5)
  })

  it('still rejects the same content as English prose', () => {
    const result = classify(enTech, zhHK, 'any')
    expect(result.ok).toBe(false)
    expect(result.kind).toBe('script')
  })

  it('passes identifier-only text through the minProseChars rule', () => {
    const result = classify('M5 Max oMLX 0.8.5 Qwen4-35B-A3B oQ4e-mtp V26.12.1 2.00bpw C:/work/bench/result.md', zhHK, 'any')
    expect(result.ok).toBe(true)
    expect(result.detail).toContain('too short')
  })

  it('keeps the Simplified rule independent of the stripping', () => {
    const text = '呢份報告有三个这说时嘅字，M5 Max 同 oMLX 0.8.5 都寫咗入 C:/work/bench/result.md，KV cache 同 TRC 數值都記低咗，內容大致相同。'
    const result = classify(text, zhHK, 'any')
    expect(result.ok).toBe(false)
    expect(result.kind).toBe('simplified')
  })

  it('strips versions, paths, digit identifiers, and mid-sentence caps', () => {
    const stripped = stripProse('M5 Max oMLX 0.8.5 V26.12.1 2.00bpw C:/work/a.md /api/status ./tmp/x token/s Qwen4-35B-A3B block 8192. MTP KV TRC\nPLE 中文散文')
    expect(stripped).toContain('中文散文')
    expect(stripped).toContain('Max')
    expect(stripped).toContain('block')
    expect(stripped).toContain('MTP')
    expect(stripped).toContain('PLE')
    expect(stripped).not.toContain('0.8.5')
    expect(stripped).not.toContain('V26.12.1')
    expect(stripped).not.toContain('C:/work')
    expect(stripped).not.toContain('/api/status')
    expect(stripped).not.toContain('8192')
    expect(stripped).not.toContain('Qwen4')
    expect(stripped).not.toContain('KV')
    expect(stripped).not.toContain('TRC')
    expect(stripProse('TRC 中文散文')).toBe('TRC 中文散文')
  })
})
describe('classify', () => {
  it('accepts Traditional Chinese colloquial prose', () => {
    const result = classify(colloquial, zhHK, 'colloquial')
    expect(result.ok).toBe(true)
    expect(result.kind).toBeUndefined()
    expect(result.stats.colloquialHits).toBeGreaterThanOrEqual(2)
  })

  it('rejects English prose under a Traditional Chinese profile', () => {
    const result = classify(english, zhHK, 'any')
    expect(result.ok).toBe(false)
    expect(result.kind).toBe('script')
    expect(headline(result.stats)).toMatch(/Han \d+%, Latin \d+%/)
  })

  it('accepts Chinese-led mixed prose under the combined zh-hk+en profile', () => {
    const mixed = '呢個 run 嘅設定喺 config 檔案入面，改完即刻生效，唔使再改第二度。'
    expect(classify(mixed, zhHKEn, 'any').ok).toBe(true)
  })

  it('rejects English-only prose under the combined zh-hk+en profile', () => {
    const result = classify(english, zhHKEn, 'any')
    expect(result.ok).toBe(false)
    expect(result.kind).toBe('script')
    expect(result.detail).toContain('needs Han')
  })

  it('accepts English prose under the en profile', () => {
    expect(classify(english, en, 'any').ok).toBe(true)
  })

  it('rejects Simplified-only characters under a Traditional-only profile', () => {
    const simplified = '这个文件包含了本地模型服务器的配置，请查看并确认设置是否正确。'
    const result = classify(simplified, zhHK, 'any')
    expect(result.ok).toBe(false)
    expect(result.kind).toBe('simplified')
  })

  it('requires colloquial markers for a colloquial register', () => {
    const result = classify(formal, zhHK, 'colloquial')
    expect(result.ok).toBe(false)
    expect(result.kind).toBe('register')
  })

  it('rejects colloquial markers for a formal register', () => {
    const result = classify(colloquial, zhHK, 'formal')
    expect(result.ok).toBe(false)
    expect(result.kind).toBe('register')
  })

  it('passes text shorter than minProseChars', () => {
    expect(classify('Done.', zhHK, 'any').ok).toBe(true)
    expect(classify('ok', zhHK, 'colloquial').ok).toBe(true)
  })

  it('rejects a stray unlisted script', () => {
    const japanese = 'これは日本語の説明文です。設定ファイルを確認してください。'
    const result = classify(japanese, zhHK, 'any')
    expect(result.ok).toBe(false)
    expect(result.kind).toBe('script')
  })

  it('ignores English inside fenced code', () => {
    const text = [
      '呢個係設定說明，請跟住做，唔好跳步，慢慢睇清楚先。',
      '',
      FENCE,
      'This is a long English comment inside a fenced code block and it must not count as prose.',
      FENCE,
    ].join(NL)
    expect(classify(text, zhHK, 'any').ok).toBe(true)
  })

  it('marks near-threshold verdicts as borderline', () => {
    const text = '這個文件包含了个設定，請查看並確認內容是否正確，之後再回報結果給我知道。'
    const result = classify(text, zhHK, 'any')
    expect(result.ok).toBe(true)
    expect(result.borderline).toBe(true)
    expect(result.stats.simplifiedHits).toBe(1)
  })

  it('reports measured shares for the messages', () => {
    const result = classify(english, zhHK, 'any')
    expect(result.stats.shares.latin).toBeGreaterThan(0.9)
    expect(result.detail).toContain('Han')
  })
})

describe('script measurement', () => {
  it('counts Latin-1 letters but not the multiplication and division signs', () => {
    const result = classify('É × ÷ abc', en, 'any')
    expect(result.stats.counts.latin).toBe(4)
  })

  it('counts every declared script range', () => {
    const all = {
      label: 'All',
      components: [
        { script: 'han' as const }, { script: 'kana' as const }, { script: 'hangul' as const },
        { script: 'cyrillic' as const }, { script: 'latin' as const },
      ],
    }
    const result = classify('\u{3400}\u{F900}\u{30A2}\u{31F0}\u{AC00}\u{0400}É', all, 'any')
    expect(result.stats.counts.han).toBe(2)
    expect(result.stats.counts.kana).toBe(2)
    expect(result.stats.counts.hangul).toBe(1)
    expect(result.stats.counts.cyrillic).toBe(1)
    expect(result.stats.counts.latin).toBe(1)
  })

  it('reports zero totals for empty prose', () => {
    const result = classify('', zhHK, 'any')
    expect(result.stats.total).toBe(0)
    expect(result.ok).toBe(true)
  })
})

describe('bounds and register', () => {
  const jaEn = BUILTIN_LANGUAGES['ja-en']!

  it('fails a max share violation and flags the near boundary', () => {
    const failed = classify('a'.repeat(21) + 'あ'.repeat(3), jaEn, 'any')
    expect(failed.ok).toBe(false)
    expect(failed.detail).toContain('≤70%')
    const passed = classify('a'.repeat(17) + 'あ'.repeat(8), jaEn, 'any')
    expect(passed.ok).toBe(true)
    expect(passed.borderline).toBe(true)
  })

  it('flags a stray script within the stray share', () => {
    const result = classify('a'.repeat(23) + '漢', en, 'any')
    expect(result.ok).toBe(true)
    expect(result.borderline).toBe(true)
  })

  it('fails simplified hits and colloquial bounds', () => {
    expect(classify('这说时国会对开呢個檔案嘅內容說明請查看並確認內容是否正確之後再回報結果給我知道全部文字都用繁體中文寫字數要夠長', zhHK, 'any').kind).toBe('simplified')
    const oneMarker = '呢個檔案嘅內容說明，請查看並確認內容是否正確，之後再回報結果給我知道，全部文字都用繁體中文寫，字數要夠長先至會畀分類器計入 prose 度。'
    expect(classify(oneMarker, zhHK, 'colloquial').kind).toBe('register')
    const manyMarkers = '這個文件是說明書，嘅唔好跳步，慢慢睇清楚先，跟住做，回報結果俾我，確認內容正確，查看檔案，唔使擔心，解釋返啲錯誤，全部都用繁體中文寫，字數要夠長先至會計入。'
    expect(classify(manyMarkers, zhHK, 'formal').kind).toBe('register')
  })
})
