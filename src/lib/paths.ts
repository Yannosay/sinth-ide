export function basename(path: string): string {
  return path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || path
}

export function dirname(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, '')
  const cut = Math.max(trimmed.lastIndexOf('\\'), trimmed.lastIndexOf('/'))
  return cut > 0 ? trimmed.slice(0, cut) : trimmed
}

export function joinPath(base: string, ...parts: string[]): string {
  const sep = base.includes('\\') ? '\\' : '/'
  return [base.replace(/[\\/]+$/, ''), ...parts.map(p => p.split(/[\\/]/).join(sep))].join(sep)
}

const caseInsensitive = /Windows|Mac/.test(navigator.userAgent)

/** Identity of a path: the same file spelled with other slashes or casing gets the same key. */
export function pathKey(path: string): string {
  const key = path.replace(/^\\\\\?\\/, '').replace(/\\/g, '/').replace(/\/+$/, '')
  return caseInsensitive ? key.toLowerCase() : key
}

export function isInside(path: string, folder: string): boolean {
  return pathKey(path).startsWith(pathKey(folder) + '/')
}

export function relativePath(path: string, root: string | null): string {
  return root && isInside(path, root) ? path.replace(/\\/g, '/').slice(pathKey(root).length + 1) : path.replace(/\\/g, '/')
}
