import { posix, win32 } from 'path'
import type { Dirent } from 'fs'
import { readdir, readFile } from 'fs/promises'
import { isRecord } from '@shared/guards'
import type { ModRecord, VortexArchive, VortexStatus, VortexScan } from '@shared/types'
import { DOWNLOADED_AGAIN, parseArchiveName, sameNexusFile, type ArchiveName } from './archiveName'
import { ARCHIVE_EXTENSIONS } from './archivePath'
import { findDuplicate } from './importer'

const GAME = 'cyberpunk2077'
const DOWNLOADS_MARKER = '__vortex_downloads_folder'
const STAGING_MARKER = '__vortex_staging_folder'
const DEPLOYMENT_FILE = 'vortex.deployment.json'

export async function scanVortex(
  gamePath: string,
  appData: string,
  library: ModRecord[],
  picked?: string
): Promise<VortexScan> {
  const downloads = await downloadsIn(picked ?? win32.join(appData, 'Vortex', 'downloads'))
  if (picked !== undefined && downloads === null) {
    throw new Error(`"${picked}" is not the Vortex downloads folder.`)
  }

  const deployment = await readJson(win32.join(gamePath, DEPLOYMENT_FILE))
  const staging = await findStaging(stagingCandidates(gamePath, appData, deployment))
  const files = downloads === null ? [] : await namesIn(downloads, (entry) => entry.isFile())
  const installed = staging === null ? null : await namesIn(staging, (entry) => entry.isDirectory())

  return {
    downloads,
    staging,
    deployed: deployment !== null,
    archives: downloads === null ? [] : vortexArchives(downloads, files, installed, library)
  }
}

async function downloadsIn(folder: string): Promise<string | null> {
  if (await readMarker(folder, DOWNLOADS_MARKER)) {
    return win32.join(folder, GAME)
  }

  const isGameFolder = win32.basename(folder).toLowerCase() === GAME
  return isGameFolder && (await readMarker(win32.dirname(folder), DOWNLOADS_MARKER)) ? folder : null
}

export function stagingCandidates(
  gamePath: string,
  appData: string,
  deployment: unknown
): string[] {
  const candidates = [
    win32.join(win32.parse(gamePath).root, 'Vortex Mods', GAME),
    win32.join(appData, 'Vortex', GAME, 'mods')
  ]

  const named = isRecord(deployment) ? deployment.stagingPath : null

  // drive path only
  return typeof named === 'string' && /^[a-z]:[\\/]/i.test(named)
    ? [win32.normalize(named), ...candidates]
    : candidates
}

async function findStaging(candidates: string[]): Promise<string | null> {
  for (const folder of candidates) {
    const marker = await readMarker(folder, STAGING_MARKER)
    if (marker?.game === GAME) {
      return folder
    }
  }

  return null
}

async function readMarker(folder: string, name: string): Promise<Record<string, unknown> | null> {
  const data = await readJson(win32.join(folder, name))
  return isRecord(data) ? data : null
}

//readJsonFile renames broken files
async function readJson(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, 'utf8'))
  } catch {
    //not there
    return null
  }
}

async function namesIn(folder: string, wanted: (entry: Dirent) => boolean): Promise<string[]> {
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
