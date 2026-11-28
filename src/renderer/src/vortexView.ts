import type { VortexArchive } from '@shared/types'

export function defaultTicked(archives: VortexArchive[]): Set<string> {
  return new Set(
    archives
      .filter((archive) => archive.status === 'installed' || archive.status === 'unknown')
      .map((archive) => archive.path)
  )
}

export function pathsToImport(archives: VortexArchive[], ticked: ReadonlySet<string>): string[] {
  return archives
    .filter((archive) => archive.status !== 'in-library' && ticked.has(archive.path))
    .map((archive) => archive.path)
}
