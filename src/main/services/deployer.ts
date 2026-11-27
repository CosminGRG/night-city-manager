import { rm, unlink } from 'fs/promises'
import { join, win32 } from 'path'
import type { ModRecord, UndeployResult } from '@shared/types'
import { planDeploy, type DeployOperation } from './deployPlan'
import { backUp, backupPathFor, moveFile, restore } from './backups'
import { deepestFirst, exists, missingFolders, removeEmptyTree, removeIfNoFiles } from './folders'
import type { ModLibrary } from './modLibrary'
import {
  findConflicts,
  type Conflict,
  type Manifest,
  type ManifestEntry,
  type ManifestStore
} from './manifests'
import { heirOf, planConflicts, type OverrideRule } from './overrides'
import { linkOrCopy } from './place'
import { isInside } from './deployPlan'
import { isOurFile } from './ownership'
import { isVanillaFolder } from './vanilla'

export interface DeployContext {
  modsDir: string
  backupsDir: string
  manifests: ManifestStore
  library: ModLibrary
  rules: readonly OverrideRule[]
}

export class ConflictError extends Error {
  readonly modId: string
  readonly conflicts: Conflict[]
  readonly ownerIds: string[]

  constructor(message: string, modId: string, conflicts: Conflict[]) {
    super(message)
    this.name = 'ConflictError'
    this.modId = modId
    this.conflicts = conflicts
    this.ownerIds = [...new Set(conflicts.map(({ ownerModId }) => ownerModId))]
  }
}

export function conflictIn(error: unknown): ConflictError | null {
  if (error instanceof ConflictError) return error
  if (error instanceof AggregateError) {
    for (const inner of error.errors) {
      const found = conflictIn(inner)
      if (found) {
        return found
      }
    }
  }
  return error instanceof Error ? conflictIn(error.cause) : null
}

export async function deployMod(
  context: DeployContext,
  gamePath: string,
  mod: ModRecord
): Promise<void> {
  const { modsDir, backupsDir, manifests } = context
  if (!gamePath) throw new Error('Choose your game folder first.')
  if (await manifests.read(mod.id)) throw new Error(`${mod.name} is already deployed.`)

  const operations = planDeploy(mod, join(modsDir, mod.folder), gamePath)
  const { replace, keep } = await resolveConflicts(context, gamePath, mod, operations)
  const placed = operations.filter((operation) => !keep.has(operation.path.toLowerCase()))

  const backupDir = join(backupsDir, mod.id)
  const folders = await missingFolders(
    gamePath,
    placed.map((operation) => operation.target)
  )

  const files: ManifestEntry[] = operations.map((operation, index) => {
    const winner = keep.get(operation.path.toLowerCase())
    return {
      path: operation.path,
      source: mod.plan.files[index].source,
      method: null,
      backedUp: false,
      ...(winner ? { overriddenBy: winner } : {})
    }
  })

  const manifest: Manifest = {
    version: 1,
    modId: mod.id,
    gamePath,
    status: 'deploying',
    files,
    folders: folders
      .map((folder) => win32.relative(gamePath, folder).split(win32.sep).join('/'))
      .filter((folder) => !isVanillaFolder(folder))
  }

  await manifests.write(manifest)
  await manifests.addCreatedFolders(manifest.folders)

  try {
    for (const [index, operation] of operations.entries()) {
      const key = operation.path.toLowerCase()
      if (keep.has(key)) {
        continue
      }

      const owner = replace.get(key)
      files[index].backedUp = owner
        ? await takeOver(context, gamePath, operation.path, owner, mod.id)
        : await backUp(operation.target, backupPathFor(backupDir, operation.path))

      files[index].method = await linkOrCopy(operation.source, operation.target)
    }
  } catch (error) {
    await rollBack(context, gamePath, mod.id, operations, files, replace, error)
    await removeEmptyCreatedFolders(manifests, gamePath)
    await removeEmptyTree(backupDir)
    await manifests.remove(mod.id)
    throw error
  }

  await manifests.write({ ...manifest, status: 'deployed' })
}

export async function undeployMod(context: DeployContext, mod: ModRecord): Promise<UndeployResult> {
  const { modsDir, backupsDir, manifests } = context
  const manifest = await manifests.read(mod.id)
  if (!manifest) throw new Error(`${mod.name} is not deployed.`)

  await manifests.write({ ...manifest, status: 'undeploying' })

  const { gamePath } = manifest
  const stagingDir = join(modsDir, mod.folder)
  const backupDir = join(backupsDir, mod.id)
  const others = (await manifests.list()).filter((other) => other.modId !== mod.id)
  const entries = [...manifest.files].reverse()
  const kept: string[] = []

  for (const [index, entry] of entries.entries()) {
    try {
      if (entry.overriddenBy !== undefined) {
        await passWaiting(manifests, entry.path, mod.id, entry.overriddenBy)
        continue
      }

      const heir = heirOf(entry.path, others, mod.id, gamePath, context.rules)
      if (await undeployFile(entry, gamePath, stagingDir, backupDir, heir === null)) {
        kept.push(entry.path)

        if (!(await exists(backupPathFor(backupDir, entry.path)))) {
          await manifests.addKeptFiles([entry.path])
        }
      } else if (heir) {
        await handOver(context, gamePath, entry.path, mod.id, heir.modId)
      }
    } catch (error) {
      const remaining = entries.slice(index).reverse()
      await manifests.write({ ...manifest, status: 'undeploying', files: remaining })
      throw error
    }
  }

  await removeEmptyCreatedFolders(manifests, gamePath)
  await removeEmptyTree(backupDir)
  await manifests.remove(mod.id)
  return { kept }
}

async function undeployFile(
  entry: ManifestEntry,
  gamePath: string,
  stagingDir: string,
  backupDir: string,
  restoreBackup: boolean
): Promise<boolean> {
  const target = gameFile(gamePath, entry.path)
  const source = win32.join(stagingDir, entry.source)

  if (await isOurFile(target, source, entry.method)) {
    await unlink(target)
  } else if (await exists(target)) {
    return true
  }

  if (restoreBackup) {
    await restore(backupPathFor(backupDir, entry.path), target)
  }
  return false
}

export async function removeEmptyCreatedFolders(
  manifests: ManifestStore,
  gamePath: string
): Promise<void> {
  const remaining: string[] = []
  for (const folder of deepestFirst(await manifests.createdFolders())) {
    if (!(await removeIfNoFiles(gameFile(gamePath, folder)))) {
      remaining.push(folder)
    }
  }

  await manifests.setCreatedFolders(remaining)
}

export function gameFile(gamePath: string, path: string): string {
  const file = win32.join(gamePath, path)
  if (!isInside(gamePath, file)) throw new Error(`"${path}" is outside the game folder.`)
  return file
}

interface ResolvedConflicts {
  //lower-case path => the mod we replace there / the mod whose file stays
  replace: Map<string, string>
  keep: Map<string, string>
}

async function resolveConflicts(
  context: DeployContext,
  gamePath: string,
  mod: ModRecord,
  operations: DeployOperation[]
): Promise<ResolvedConflicts> {
  const { manifests, library, rules } = context
  const current = await manifests.list()
  const paths = operations.map((operation) => operation.path)
  const plan = planConflicts(findConflicts(paths, current, mod.id, gamePath), mod.id, rules)

  if (plan.ask.length > 0) {
    const ownerIds = [...new Set(plan.ask.map(({ ownerModId }) => ownerModId))]
    const names = ownerIds.map((id) => library.list().find((m) => m.id === id)?.name)
    const owners = names.map((name) => name ?? 'an unknown mod').join(', ')
    throw new ConflictError(`${mod.name} would overwrite files from ${owners}.`, mod.id, plan.ask)
  }

  // Check every file we replace before touching anything: a changed one can't be moved safely.
  for (const { path, ownerModId } of plan.replace) {
    const owner = current.find((manifest) => manifest.modId === ownerModId)
    const entry = owner && entryFor(owner, path)
    const ownerMod = library.list().find((m) => m.id === ownerModId)
    const target = gameFile(gamePath, path)

    if (!entry || !ownerMod) throw new Error(`The mod that owns "${path}" is missing.`)
    const source = win32.join(context.modsDir, ownerMod.folder, entry.source)
    if ((await exists(target)) && !(await isOurFile(target, source, entry.method))) {
      throw new Error(`${ownerMod.name}'s "${path}" changed after it was deployed.`)
    }
  }

  const byPath = (list: typeof plan.replace): Map<string, string> =>
    new Map(list.map(({ path, ownerModId }) => [path.toLowerCase(), ownerModId]))
  return { replace: byPath(plan.replace), keep: byPath(plan.keep) }
}

async function takeOver(
  context: DeployContext,
  gamePath: string,
  path: string,
  ownerId: string,
  modId: string
): Promise<boolean> {
  const { manifests, backupsDir } = context
  const owner = await manifests.read(ownerId)
  const entry = owner && entryFor(owner, path)
  if (!owner || !entry) throw new Error(`The mod that owns "${path}" is not deployed any more.`)

  entry.overriddenBy = modId
  entry.backedUp = false
  await manifests.write(owner)

  const from = backupPathFor(join(backupsDir, ownerId), entry.path)
  const movedBackup = await moveIfThere(from, backupPathFor(join(backupsDir, modId), path))
  await rm(gameFile(gamePath, path), { force: true })
  return movedBackup
}

// The heir's file goes back into the game and our backup of the original file moves to it.
async function handOver(
  context: DeployContext,
  gamePath: string,
  path: string,
  fromId: string,
  heirId: string
): Promise<void> {
  const { manifests, backupsDir, library, modsDir } = context
  const heir = await manifests.read(heirId)
  const entry = heir && entryFor(heir, path)
  const heirMod = library.list().find((m) => m.id === heirId)
  if (!heir || !entry || !heirMod) throw new Error(`The mod waiting for "${path}" is missing.`)

  const from = backupPathFor(join(backupsDir, fromId), path)
  if (await moveIfThere(from, backupPathFor(join(backupsDir, heirId), entry.path))) {
    entry.backedUp = true
  }

  delete entry.overriddenBy
  const target = gameFile(gamePath, path)
  if (!(await exists(target))) {
    entry.method = null
    await manifests.write(heir)
    entry.method = await linkOrCopy(win32.join(modsDir, heirMod.folder, entry.source), target)
  }
  await manifests.write(heir)

  await passWaiting(manifests, path, fromId, heirId)
}

async function passWaiting(
  manifests: ManifestStore,
  path: string,
  fromId: string,
  toId: string
): Promise<void> {
  for (const manifest of await manifests.list()) {
    const entry = entryFor(manifest, path)
    if (entry?.overriddenBy !== fromId) continue

    entry.overriddenBy = toId
    await manifests.write(manifest)
  }
}

async function moveIfThere(from: string, to: string): Promise<boolean> {
  if (!(await exists(from))) return false
  await moveFile(from, to)
  return true
}

function entryFor(manifest: Manifest, path: string): ManifestEntry | undefined {
  const lower = path.toLowerCase()
  return manifest.files.find((file) => file.path.toLowerCase() === lower)
}

async function rollBack(
  context: DeployContext,
  gamePath: string,
  modId: string,
  operations: DeployOperation[],
  files: ManifestEntry[],
  replace: Map<string, string>,
  cause: unknown
): Promise<void> {
  const backupDir = join(context.backupsDir, modId)
  const failures: unknown[] = []

  for (let index = operations.length - 1; index >= 0; index--) {
    const { path, method, backedUp, overriddenBy } = files[index]
    const { target } = operations[index]
    if (overriddenBy !== undefined) continue

    try {
      if (method) await rm(target, { force: true })
      const owner = replace.get(path.toLowerCase())
      if (owner) {
        await giveBack(context, gamePath, path, owner, modId)
      } else if (backedUp) {
        await restore(backupPathFor(backupDir, path), target)
      }
    } catch (error) {
      failures.push(error)
    }
  }

  if (failures.length > 0) {
    throw new AggregateError([cause, ...failures], 'Deploy failed and could not be fully undone.')
  }
}

// Undo a takeOver that may have stopped halfway.
async function giveBack(
  context: DeployContext,
  gamePath: string,
  path: string,
  ownerId: string,
  modId: string
): Promise<void> {
  const owner = await context.manifests.read(ownerId)
  const entry = owner ? entryFor(owner, path) : undefined
  if (entry?.overriddenBy === modId) await handOver(context, gamePath, path, modId, ownerId)
}
