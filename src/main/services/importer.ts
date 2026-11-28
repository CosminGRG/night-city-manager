import { randomUUID } from 'crypto'
import { readdir, rm } from 'fs/promises'
import { win32 } from 'path'
import type { ImportOutcome, ModRecord } from '@shared/types'
import { parseArchiveName, sameNexusFile, type ArchiveName } from './archiveName'
import type { ImportSource } from './archivePath'
import { classify, isSafePath, normalizePath } from './classifier'
import { isInside } from './deployPlan'
import { uniqueFolderName } from './folderName'
import type { ModLibrary } from './modLibrary'
import { mo2ArchiveName } from './mo2Folder'
import { listArchive } from './sevenZip'
import { listFolder, stageArchive, stageFolder } from './staging'

export interface ImportContext {
  sevenZip: string
  modsDir: string
  gamePath: string | null
  library: ModLibrary
}

export function findDuplicate(archive: ArchiveName, library: ModRecord[]): ModRecord | null {
  const { nexusModId, nexusFile } = archive
  if (nexusModId === null || nexusFile === null) {
    return null
  }

  const duplicate = library.find((mod) => {
    if (mod.nexusModId !== nexusModId) {
      return false
    }
    const other = parseArchiveName(mod.archive).nexusFile
    return other !== null && sameNexusFile(nexusFile, other)
  })

  return duplicate ?? null
}

export async function importMod(
  context: ImportContext,
  source: ImportSource
): Promise<ImportOutcome> {
  const { sevenZip, modsDir, gamePath, library } = context
  //MO2 meta.ini still has the archive's Nexus name
  const sourceName =
    (source.kind === 'folder' ? await mo2ArchiveName(source.path) : null) ??
    win32.basename(source.path)
  const parsed = parseArchiveName(sourceName)
  const { name, version, nexusModId } = parsed

  const duplicate = findDuplicate(parsed, library.list())
  if (duplicate) {
    return { kind: 'duplicate', mod: duplicate }
  }

  if (source.kind === 'folder') {
    checkFolderPlace(source.path, modsDir, gamePath)
  }

  const files =
    source.kind === 'archive'
      ? await listArchive(sevenZip, source.path)
      : await listFolder(source.path)
  if (files.some((file) => !isSafePath(normalizePath(file)))) {
    throw new Error('This mod contains unsafe paths and was not imported.')
  }

  const plan = classify({ files, modName: name })
  const folder = uniqueFolderName(name, await listFolders(modsDir))
  const staged =
    source.kind === 'archive'
      ? await stageArchive(sevenZip, source.path, modsDir, folder)
      : await stageFolder(source.path, modsDir, folder)

  const mod: ModRecord = {
    id: randomUUID(),
    name,
    version,
    nexusModId,
    archive: sourceName,
    folder,
    plan,
    importedAt: new Date().toISOString()
  }

  try {
    await library.add(mod)
  } catch (error) {
    await rm(staged, { recursive: true, force: true })
    throw error
  }

  return { kind: 'imported', mod }
}

function checkFolderPlace(folder: string, modsDir: string, gamePath: string | null): void {
  if (overlaps(folder, modsDir)) {
    throw new Error(`"${folder}" is part of Fixer's mods folder.`)
  }
  if (gamePath !== null && overlaps(folder, gamePath)) {
    throw new Error(`"${folder}" is part of your game folder.`)
  }
}

function overlaps(a: string, b: string): boolean {
  return win32.relative(a, b) === '' || isInside(a, b) || isInside(b, a)
}

async function listFolders(dir: string): Promise<string[]> {
  try {
    return await readdir(dir)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
}
