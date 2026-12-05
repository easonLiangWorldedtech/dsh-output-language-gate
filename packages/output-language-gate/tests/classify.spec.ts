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

  it('accepts the combined zh-hk+en profile for mixed prose', () => {
    const mixed = '呢個 run 會用 local model server，設定喺 config 檔案入面，唔使再改。'
    expect(classify(mixed, zhHKEn, 'any').ok).toBe(true)
    expect(classify(mixed, zhHK, 'any').ok).toBe(false)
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
