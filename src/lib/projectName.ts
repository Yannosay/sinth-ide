const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i

/** Why a folder name cannot be used for a project, or null when it can. */
export function projectNameProblem(name: string): string | null {
  if (!name) return 'Enter a name.'
  if (!/^[A-Za-z0-9]/.test(name)) return 'Start with a letter or a number.'
  if (!/^[\w.-]+$/.test(name)) return 'Use letters, numbers, - and _ only, without spaces.'
  if (name.endsWith('.') || RESERVED.test(name)) return 'Windows does not allow this name.'
  if (name.length > 100) return 'Use a shorter name.'
  return null
}
