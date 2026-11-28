import type { Dirent } from 'fs'
import { readdir } from 'fs/promises'
import { win32 } from 'path'
import type { ManagerMod, ManagerStatus, ModRecord } from '@shared/types'
import {
  archiveStem,
  DOWNLOADED_AGAIN,
  parseArchiveName,
  sameNexusFile,
  type ArchiveName
} from './archiveName'
import { findDuplicate } from './importer'

export interface ManagerPlaces {
  gamePath: string
  appData: string
  localAppData: string
}

//Something another manager has that Fixer can import
//active = installed or switched on there, null = Fixer can't tell
export interface Candidate {
  path: string
  kind: 'archive' | 'folder'
  active: boolean | null
  name?: string
}

// The rows of the import dialog: one per mod, named like an import would name it.
export function managerMods(candidates: Candidate[], library: ModRecord[]): ManagerMod[] {
  const seen: ArchiveName[] = []
  const rows: ManagerMod[] = []

  // Originals first, so a file downloaded twice keeps its plain name.
  const sorted = [...candidates].sort((a, b) => Number(isCopy(a)) - Number(isCopy(b)))

  for (const candidate of sorted) {
    const parsed = parseArchiveName(nameOf(candidate))
    if (seen.some((other) => isSameFile(parsed, other))) {
      continue
    }
    seen.push(parsed)

    const owner = findDuplicate(parsed, library)
    rows.push({
      path: candidate.path,
      kind: candidate.kind,
      name: parsed.name,
      version: parsed.version,
      status: owner ? 'in-library' : statusOf(candidate.active),
      libraryName: owner?.name ?? null
    })
  }

  return rows.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
}

export async function namesIn(
  folder: string,
  wanted: (entry: Dirent) => boolean
): Promise<string[]> {
  try {
    const entries = await readdir(folder, { withFileTypes: true })
    return entries.filter(wanted).map((entry) => entry.name)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return []
    }
    throw error
  }
}

function statusOf(active: boolean | null): ManagerStatus {
  if (active === null) {
    return 'unknown'
  }
  return active ? 'active' : 'inactive'
}

function nameOf(candidate: Candidate): string {
  return candidate.name ?? win32.basename(candidate.path)
}

function isCopy(candidate: Candidate): boolean {
  return DOWNLOADED_AGAIN.test(archiveStem(nameOf(candidate)))
}

function isSameFile(a: ArchiveName, b: ArchiveName): boolean {
  return (
    a.nexusModId !== null &&
    a.nexusModId === b.nexusModId &&
    a.nexusFile !== null &&
    b.nexusFile !== null &&
    sameNexusFile(a.nexusFile, b.nexusFile)
  )
}
