/**
 * Client-namespace projection of the output-language gate domain: a pure
 * re-export of the package's types outlet. Client code imports ONLY the client
 * namespace, so this projects the same single-source content the host face
 * serves, with zero duplication.
 *
 * @module @deepseek-ai/dsh-output-language-gate/client
 */

export type * from './types.ts'
