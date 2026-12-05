/**
 * Text selection and path matching for the output-language gate: gitignore-like
 * path globs, tool-argument extraction, patch-file parsing, and the command
 * payload extraction that turns a `gh` command into the text to check.
 *
 * @module @deepseek-ai/dsh-output-language-gate/rules
 */

/** One file a write-surface call would produce. */
export interface PatchedFile {
  /** Path exactly as the tool argument names it. */
  path: string
  /** The text this call writes into that path. */
  text: string
}

/** Default tools per surface. */
export const DEFAULT_WRITE_TOOLS: readonly string[] = ['write', 'edit', 'apply_patch']
/** Default shell tools per surface. */
export const DEFAULT_COMMAND_TOOLS: readonly string[] = ['bash', 'pwsh']

/**
 * Compile one `*`-wildcard pattern to an anchored regular expression.
 * @param pattern - tool, provider, or model pattern where `*` matches any run.
 * @returns the anchored matcher.
 */
export function wildcardToRegExp(pattern: string): RegExp {
  const escaped = pattern.replace(/[|\\{}()[\]^$+?.]/gu, String.raw`\$&`)
  return new RegExp(`^${escaped.replaceAll('*', '.*')}$`, 'u')
}

/**
 * Normalize separators and drop a leading `./` so patterns and paths compare alike.
 * @param value - the raw path.
 * @returns the normalized path.
 */
export function normalizePath(value: string): string {
  return value.replaceAll('\\', '/').replace(/^\.\//u, '')
}

/**
 * Compile a gitignore-like glob: `*` never crosses `/`, `**` does, and a
 * pattern without `/` matches a basename at any depth.
 * @param glob - the configured pattern.
 * @returns the anchored matcher over a normalized path.
 */
export function globToRegExp(glob: string): RegExp {
  const body = normalizePath(glob)
  let out = ''
  for (let index = 0; index < body.length; index += 1) {
    const char = body.charAt(index)
    if (char === '*') {
      if (body[index + 1] === '*') {
        index += 1
        if (body[index + 1] === '/') {
          index += 1
          out += '(?:.*/)?'
        } else {
          out += '.*'
        }
      } else {
        out += '[^/]*'
      }
      continue
    }
    if (char === '?') {
      out += '[^/]'
      continue
    }
    out += char.replace(/[|\\{}()[\]^$+?.]/gu, String.raw`\$&`)
  }
  return new RegExp(`^${out}$`, 'u')
}

/**
 * Whether a written path matches one configured glob. A pattern without a
 * slash matches the basename; a relative pattern also matches the tail of an
 * absolute path.
 * @param glob - the configured pattern.
 * @param path - the path a tool call names.
 * @returns whether the path is selected.
 */
export function matchPath(glob: string, path: string): boolean {
  const subject = normalizePath(path)
  const pattern = normalizePath(glob)
  const matcher = globToRegExp(pattern)
  if (!pattern.includes('/')) return matcher.test(basename(subject))
  if (matcher.test(subject)) return true
  if (!isAbsolute(subject) || isAbsolute(pattern)) return false
  return suffixes(subject).some(suffix => matcher.test(suffix))
}

/**
 * Whether a written path is selected by a check's path globs. Positive globs
 * decide the candidates — an empty positive set makes every path a candidate —
 * and a pattern starting with `!` is an exclusion rule: any matching exclusion
 * overrides the selection to false.
 * @param patterns - the configured globs; `!`-prefixed entries exclude.
 * @param path - the path a tool call names.
 * @returns whether the path is selected.
 */
export function matchPaths(patterns: readonly string[], path: string): boolean {
  const positive: string[] = []
  const negative: string[] = []
  for (const pattern of patterns) {
    if (pattern.startsWith('!')) negative.push(pattern.slice(1))
    else positive.push(pattern)
  }
  if (positive.length > 0 && !positive.some(glob => matchPath(glob, path))) return false
  return !negative.some(glob => matchPath(glob, path))
}

/** Windows drive-absolute or POSIX-absolute path. */
function isAbsolute(path: string): boolean {
  return /^[A-Za-z]:\//u.test(path) || path.startsWith('/')
}

/** Final path segment. */
function basename(path: string): string {
  const index = path.lastIndexOf('/')
  return index === -1 ? path : path.slice(index + 1)
}

/** Every suffix of a path that begins right after a separator. */
function suffixes(path: string): string[] {
  const found: string[] = []
  for (let index = 0; index < path.length; index += 1) {
    if (path[index] === '/') found.push(path.slice(index + 1))
  }
  return found
}

/**
 * Whether a workspace path matches a configured pattern. Absolute comparison is
 * case-insensitive because the configured pattern describes a deployment, not a
 * filesystem that must agree on case.
 * @param glob - the configured workspace pattern.
 * @param path - the Session's working directory.
 * @returns whether the directory is selected.
 */
export function matchWorkspace(glob: string, path: string): boolean {
  const pattern = normalizePath(glob).toLowerCase()
  const subject = normalizePath(path).toLowerCase()
  if (subject === pattern || subject.startsWith(`${pattern}/`)) return true
  const matcher = globToRegExp(pattern)
  if (matcher.test(subject)) return true
  return suffixes(subject).some(suffix => matcher.test(suffix))
}

/**
 * Read one string field out of parsed tool arguments.
 * @param args - the parsed arguments object.
 * @param key - the field name.
 * @returns the field value, or undefined when absent or not a string.
 */
export function stringField(args: unknown, key: string): string | undefined {
  if (args === null || typeof args !== 'object') return undefined
  const value = (args as Record<string, unknown>)[key]
  return typeof value === 'string' ? value : undefined
}

/**
 * Parse one patch document into the files it adds or updates.
 * @param patch - the `apply_patch` input text.
 * @returns one entry per added or updated file, holding only its added lines.
 */
export function applyPatchFiles(patch: string): PatchedFile[] {
  const files: PatchedFile[] = []
  let current: PatchedFile | undefined
  for (const line of patch.split(/\r?\n/u)) {
    const added = /^\*\*\* Add File: (.+)$/u.exec(line)
    if (added !== null) {
      /* v8 ignore next -- a successful regex exec always fills capture group 1 */
      current = { path: (added[1] ?? '').trim(), text: '' }
      files.push(current)
      continue
    }
    const updated = /^\*\*\* Update File: (.+)$/u.exec(line)
    if (updated !== null) {
      /* v8 ignore next -- a successful regex exec always fills capture group 1 */
      current = { path: (updated[1] ?? '').trim(), text: '' }
      files.push(current)
      continue
    }
    if (/^\*\*\* (?:Delete File|End of File|End Patch)/u.test(line)) {
      current = undefined
      continue
    }
    if (current !== undefined && line.startsWith('+')) current.text += `${line.slice(1)}\n`
  }
  return files
}

/**
 * Extract the text a write-surface call writes, per file.
 * @param tool - the tool name.
 * @param args - parsed tool arguments.
 * @param tools - the write tools the check covers; defaults to write/edit/apply_patch.
 * @returns every file the call writes; empty when the tool or arguments are unknown.
 */
export function writePayloads(tool: string, args: unknown, tools: readonly string[] = DEFAULT_WRITE_TOOLS): PatchedFile[] {
  if (!tools.includes(tool)) return []
  if (tool === 'write') {
    const path = stringField(args, 'file_path')
    const text = stringField(args, 'content')
    return path === undefined || text === undefined ? [] : [{ path, text }]
  }
  if (tool === 'edit') {
    const path = stringField(args, 'file_path')
    const text = stringField(args, 'new_string')
    return path === undefined || text === undefined ? [] : [{ path, text }]
  }
  const patch = stringField(args, 'input')
  return patch === undefined ? [] : applyPatchFiles(patch)
}

/**
 * Extract the checked text out of one command string. The last non-empty
 * capture group wins, so a pattern may name the command in earlier groups and
 * the payload last; a pattern without groups checks the whole match.
 * @param command - the shell command text.
 * @param pattern - the check's compiled pattern.
 * @returns the payload, or undefined when the command does not match.
 */
export function commandPayload(command: string, pattern: RegExp): string | undefined {
  const match = pattern.exec(command)
  if (match === null) return undefined
  const captured = match.slice(1).filter(group => typeof group === 'string' && group.length > 0)
  return captured.length > 0 ? captured.at(-1) : match[0]
}
