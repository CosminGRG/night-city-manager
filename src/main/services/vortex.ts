import { readFile } from 'fs/promises'
import { win32 } from 'path'
import { isRecord } from '@shared/guards'
import type { ManagerScan, ModRecord } from '@shared/types'
import { archiveStem, DOWNLOADED_AGAIN } from './archiveName'
import { ARCHIVE_EXTENSIONS } from './archivePath'
import { managerMods, namesIn, type Candidate, type ManagerPlaces } from './managerMods'

const GAME = 'cyberpunk2077'
const DOWNLOADS_MARKER = '__vortex_downloads_folder'
const STAGING_MARKER = '__vortex_staging_folder'
const DEPLOYMENT_FILE = 'vortex.deployment.json'

// Vortex's mod folder and the mods installed in it
export interface Staging {
  folder: string
  mods: readonly string[]
}

// picked = a folder the user chose because Vortex's downloads were not in the default place
export async function scanVortex(
  places: Pick<ManagerPlaces, 'gamePath' | 'appData'>,
  library: ModRecord[],
  picked?: string
): Promise<ManagerScan> {
  const { gamePath, appData } = places
  const downloads = await downloadsIn(picked ?? win32.join(appData, 'Vortex', 'downloads'))
  if (picked !== undefined && downloads === null) {
    throw new Error(`"${picked}" is not Vortex's downloads folder.`)
  }

  const deployment = await readJson(win32.join(gamePath, DEPLOYMENT_FILE))
  if (downloads === null) {
    return { manager: 'vortex', source: null, deployed: deployment !== null, mods: [] }
  }

  const folder = await findStaging(stagingCandidates(gamePath, appData, deployment))
  const files = await namesIn(downloads, (entry) => entry.isFile())
  const staging =
    folder === null ? null : { folder, mods: await namesIn(folder, (entry) => entry.isDirectory()) }

  return {
    manager: 'vortex',
    source: downloads,
    deployed: deployment !== null,
    mods: managerMods(vortexCandidates(downloads, files, staging), library)
  }
}

// Every archive Vortex downloaded, plus installed mods whose archive is gone (as folders).
// Vortex names a mod's folder after its archive, without the extension.
export function vortexCandidates(
  downloads: string,
  files: readonly string[],
  staging: Staging | null
): Candidate[] {
  const archives = files.filter((file) =>
    ARCHIVE_EXTENSIONS.includes(win32.extname(file).toLowerCase())
  )
  const installed = new Set(staging?.mods.map((name) => name.toLowerCase()))
  const stems = new Set(archives.map((file) => withoutCopy(archiveStem(file).toLowerCase())))

  const fromDownloads = archives.map((file): Candidate => {
    const stem = archiveStem(file).toLowerCase()
    return {
      path: win32.join(downloads, file),
      kind: 'archive',
      active: staging === null ? null : installed.has(stem) || installed.has(withoutCopy(stem))
    }
  })
  if (staging === null) {
    return fromDownloads
  }

  const withoutArchive = staging.mods
    .filter((name) => !stems.has(name.toLowerCase()))
    .map((name): Candidate => ({
      path: win32.join(staging.folder, name),
      kind: 'folder',
      active: true
    }))

  return [...fromDownloads, ...withoutArchive]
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

function withoutCopy(stem: string): string {
  return stem.replace(DOWNLOADED_AGAIN, '')
}
