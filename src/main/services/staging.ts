import { randomUUID } from 'crypto'
import { cp, readdir, rename, rm } from 'fs/promises'
import { join, win32 } from 'path'
import { extractArchive } from './sevenZip'
import type { ModRecord } from '@shared/types'
import { isInside } from './deployPlan'

const MAX_FOLDER_FILES = 50_000

export async function findLinks(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true })
  return entries
    .filter((entry) => entry.isSymbolicLink())
    .map((entry) => join(entry.parentPath, entry.name))
}

export function stageArchive(
  sevenZip: string,
  archive: string,
  modsDir: string,
  folderName: string
): Promise<string> {
  return stage(modsDir, folderName, (temp) => extractArchive(sevenZip, archive, temp))
}

export function stageFolder(source: string, modsDir: string, folderName: string): Promise<string> {
  return stage(modsDir, folderName, (temp) =>
    //copy don't move
    cp(source, temp, { recursive: true, errorOnExist: true, force: false })
  )
}

export async function listFolder(folder: string): Promise<string[]> {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true })

  const links = entries.filter((entry) => entry.isSymbolicLink())
  if (links.length > 0) {
    const names = links.map((entry) => join(entry.parentPath, entry.name))
    throw new Error(`The folder contains links: ${names.join(', ')}`)
  }

  const files = entries.filter((entry) => entry.isFile())
  if (files.length > MAX_FOLDER_FILES) {
    throw new Error(
      `"${folder}" has more than ${MAX_FOLDER_FILES} files. Choose the folder of one mod.`
    )
  }

  return files.map((entry) => win32.relative(folder, join(entry.parentPath, entry.name)))
}

async function stage(
  modsDir: string,
  folderName: string,
  fill: (temp: string) => Promise<void>
): Promise<string> {
  const temp = join(modsDir, `.tmp-${randomUUID()}`)
  const final = join(modsDir, folderName)

  try {
    await fill(temp)

    const links = await findLinks(temp)
    if (links.length > 0) {
      throw new Error(`The mod contains links: ${links.join(', ')}`)
    }

    await rename(temp, final)
    return final
  } catch (error) {
    await rm(temp, { recursive: true, force: true })
    throw error
  }
}

export function stagingFolderFor(modsDir: string, mod: ModRecord): string {
  const folder = win32.join(modsDir, mod.folder)
  if (!isInside(modsDir, folder)) {
    throw new Error(`The folder of ${mod.name} is outside the mods folder.`)
  }

  return folder
}
