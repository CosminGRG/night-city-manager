import { posix, win32 } from 'path'
import type { ModRecord, VortexArchive, VortexStatus } from '@shared/types'
import { DOWNLOADED_AGAIN, parseArchiveName, sameNexusFile, type ArchiveName } from './archiveName'
import { ARCHIVE_EXTENSIONS } from './archivePath'
import { findDuplicate } from './importer'

export function vortexArchives(
  folder: string,
  files: readonly string[],
  installed: readonly string[] | null,
  library: ModRecord[]
): VortexArchive[] {
  const installedNames = installed && new Set(installed.map((name) => name.toLowerCase()))
  const seen: ArchiveName[] = []
  const rows: VortexArchive[] = []

  const sorted = [...files].sort((a, b) => Number(isCopy(a)) - Number(isCopy(b)))

  for (const file of sorted) {
    if (!ARCHIVE_EXTENSIONS.includes(win32.extname(file).toLowerCase())) {
      continue
    }

    const parsed = parseArchiveName(file)
    if (seen.some((other) => isSameFile(parsed, other))) {
      continue
    }
    seen.push(parsed)

    const owner = findDuplicate(parsed, library)
    rows.push({
      path: win32.join(folder, file),
      name: parsed.name,
      version: parsed.version,
      status: owner ? 'in-library' : installedStatus(file, installedNames),
      libraryName: owner?.name ?? null
    })
  }

  return rows.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
}

function installedStatus(file: string, installed: ReadonlySet<string> | null): VortexStatus {
  if (installed === null) {
    return 'unknown'
  }

  const stem = posix.parse(file).name.toLowerCase()
  const original = stem.replace(DOWNLOADED_AGAIN, '')
  return installed.has(stem) || installed.has(original) ? 'installed' : 'not-installed'
}

function isCopy(file: string): boolean {
  return DOWNLOADED_AGAIN.test(posix.parse(file).name)
}

function isSameFile(a: ArchiveName, b: ArchiveName): boolean {
  return (
    a.nexusModId != null &&
    a.nexusModId === b.nexusModId &&
    a.nexusFile !== null &&
    b.nexusFile !== null &&
    sameNexusFile(a.nexusFile, b.nexusFile)
  )
}
