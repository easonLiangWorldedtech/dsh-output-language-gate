import { describe, expect, it } from 'vitest'
import {
  applyPatchFiles,
  commandPayload,
  globToRegExp,
  matchPath,
  matchPaths,
  matchWorkspace,
  normalizePath,
  stringField,
  wildcardToRegExp,
  writePayloads,
} from '../src/rules.ts'

const GH_PATTERN = new RegExp('gh\\s+(issue|pr)\\s+(create|edit|comment)\\b[\\s\\S]*--body[=\\s]+"?([^"]*)"?', 'u')

describe('glob matching', () => {
  it('treats * as one segment and ** as any depth', () => {
    expect(matchPath('*.md', 'tree/README.md')).toBe(true)
    expect(matchPath('*.md', 'docs/README.txt')).toBe(false)
    expect(matchPath('tree/*.md', 'tree/a/README.md')).toBe(false)
    expect(matchPath('**/*.md', 'a/b/README.md')).toBe(true)
    expect(matchPath('**/*.md', 'README.md')).toBe(true)
    expect(matchPath('tree/**', 'tree/a/b.md')).toBe(true)
    expect(matchPath('tree/**', 'other/a.md')).toBe(false)
  })

  it('matches the tail of an absolute path for a relative pattern', () => {
    expect(matchPath('tree/**', 'C:/work/deepseek-harness/tree/x.md')).toBe(true)
    expect(matchPath('tree/**', 'C:/work/other/x.md')).toBe(false)
  })

  it('normalizes separators', () => {
    expect(normalizePath('.\\tree\\x.md')).toBe('tree/x.md')
    expect(globToRegExp('tree/*.md').test('tree/x.md')).toBe(true)
  })

  it('compiles tool wildcards', () => {
    expect(wildcardToRegExp('mcp_*').test('mcp_fetch')).toBe(true)
    expect(wildcardToRegExp('mcp_*').test('fetch')).toBe(false)
  })

  it('matches workspace directories, including parents and case', () => {
    expect(matchWorkspace('C:/work/**', 'C:/work/deepseek-harness')).toBe(true)
    expect(matchWorkspace('c:/WORK', 'C:/work/deepseek-harness')).toBe(true)
    expect(matchWorkspace('C:/elsewhere', 'C:/work/deepseek-harness')).toBe(false)
  })
})

describe('path glob negation', () => {
  it('lets positive globs decide candidates and ! globs exclude them', () => {
    expect(matchPaths(['*.md'], 'README.md')).toBe(true)
    expect(matchPaths(['docs/**', '*.md', '!*.zh.md'], 'README.zh.md')).toBe(false)
    expect(matchPaths(['docs/**', '*.md', '!*.zh.md', '!docs/**/*.zh.md'], 'docs/x.zh.md')).toBe(false)
    expect(matchPaths(['docs/**', '*.md', '!*.zh.md'], 'docs/x.md')).toBe(true)
    expect(matchPaths(['*.md', '!*.zh.md'], 'tree/a.txt')).toBe(false)
  })

  it('treats an empty positive set as every path and exclusions as the only filter', () => {
    expect(matchPaths(['!*.zh.md'], 'README.md')).toBe(true)
    expect(matchPaths(['!*.zh.md'], 'README.zh.md')).toBe(false)
    expect(matchPaths([], 'README.md')).toBe(true)
  })
})

describe('payload extraction', () => {
  it('reads write and edit payloads', () => {
    expect(writePayloads('write', { file_path: 'a.md', content: 'text' })).toEqual([{ path: 'a.md', text: 'text' }])
    expect(writePayloads('edit', { file_path: 'a.md', new_string: 'next' })).toEqual([{ path: 'a.md', text: 'next' }])
    expect(writePayloads('read', { file_path: 'a.md' })).toEqual([])
  })

  it('parses added and updated files out of one patch', () => {
    const patch = [
      '*** Begin Patch',
      '*** Add File: tree/new.md',
      '+# Title',
      '+English body',
      '*** Update File: README.md',
      '@@ section',
      '-old line',
      '+new line',
      '*** Delete File: gone.md',
      '+not counted',
      '*** End Patch',
    ].join('\n')
    expect(writePayloads('apply_patch', { input: patch })).toEqual([
      { path: 'tree/new.md', text: '# Title\nEnglish body\n' },
      { path: 'README.md', text: 'new line\n' },
    ])
    expect(applyPatchFiles(patch)).toHaveLength(2)
  })

  it('reads a string field only from object arguments', () => {
    expect(stringField({ command: 'ls' }, 'command')).toBe('ls')
    expect(stringField('ls', 'command')).toBeUndefined()
    expect(stringField({ command: 1 }, 'command')).toBeUndefined()
  })

  it('extracts the last non-empty capture group of a command match', () => {
    const command = 'gh pr create --title "Update" --body "Adds the new feature description."'
    expect(commandPayload(command, GH_PATTERN)).toBe('Adds the new feature description.')
    expect(commandPayload('git status', GH_PATTERN)).toBeUndefined()
  })
})

describe('glob and payload edges', () => {
  it('treats ? as one non-separator character and bare patterns as basenames', () => {
    expect(matchPath('a?.md', 'a1.md')).toBe(true)
    expect(matchPath('a?.md', 'a12.md')).toBe(false)
    expect(matchPath('*.md', 'README.md')).toBe(true)
  })

  it('ignores write payloads without their text field', () => {
    expect(writePayloads('edit', { file_path: 'a.md' })).toEqual([])
    expect(writePayloads('apply_patch', {})).toEqual([])
  })

  it('falls back to the whole match when a command pattern has no group', () => {
    expect(commandPayload('git commit -m x', /git commit/)).toBe('git commit')
  })
})
