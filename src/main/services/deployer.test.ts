import { randomUUID } from 'crypto'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile, readdir, rename } from 'fs/promises'
import { tmpdir } from 'os'
import { dirname, join, relative } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ModRecord } from '@shared/types'
import { ConflictError, conflictIn, deployMod, undeployMod, type DeployContext } from './deployer'
import { ManifestStore } from './manifests'
import { ModLibrary } from './modLibrary'

async function snapshot(root: string): Promise<Record<string, string>> {
  const result: Record<string, string> = {}
  for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
    const path = join(entry.parentPath, entry.name)
    result[relative(root, path)] = entry.isDirectory() ? '<folder>' : await readFile(path, 'utf8')
  }
  return result
}

const SAMPLE: [source: string, target: string][] = [
  ['bin/x64/version.dll', 'bin/x64/version.dll'],
  [
    'bin/x64/plugins/cyber_engine_tweaks/mods/M/init.lua',
    'bin/x64/plugins/cyber_engine_tweaks/mods/M/init.lua'
  ],
  ['r6/scripts/M/a.reds', 'r6/scripts/M/a.reds'],
  ['archive/pc/mod/m.archive', 'archive/pc/mod/m.archive']
]

let dir: string
let context: DeployContext
let gamePath: string

async function put(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, content)
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

function makeMod(name: string, files: [source: string, target: string][]): ModRecord {
  return {
    id: randomUUID(),
    name,
    version: null,
    nexusModId: null,
    archive: `${name}.zip`,
    folder: name,
    plan: {
      providers: [],
      files: files.map(([source, target]) => ({ source, target })),
      types: [],
      ignored: [],
      unmatched: [],
      warnings: []
    },
    importedAt: new Date().toISOString()
  }
}

async function stage(mod: ModRecord, content: string): Promise<void> {
  for (const { source } of mod.plan.files)
    await put(join(context.modsDir, mod.folder, source), content)
}

const game = (...parts: string[]): string => join(gamePath, ...parts)

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'ncm-deploy-'))
  gamePath = join(dir, 'game')
  context = {
    modsDir: join(dir, 'mods'),
    backupsDir: join(dir, 'data', 'backups'),
    manifests: new ManifestStore(join(dir, 'data', 'manifests')),
    library: new ModLibrary(join(dir, 'data', 'mods.json')),
    rules: []
  }
  await put(game('bin', 'x64', 'Cyberpunk2077.exe'), 'game')
  await mkdir(game('archive', 'pc', 'mod'), { recursive: true })
  await mkdir(game('r6', 'cache'), { recursive: true })
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('deployMod', () => {
  it('places the files and records them in a deployed manifest', async () => {
    const mod = makeMod('Faster Elevators', [
      ['archive/pc/mod/a.archive', 'archive/pc/mod/a.archive']
    ])
    await stage(mod, 'mod data')

    await deployMod(context, gamePath, mod)

    expect(await readFile(game('archive', 'pc', 'mod', 'a.archive'), 'utf8')).toBe('mod data')
    expect(await context.manifests.read(mod.id)).toMatchObject({
      status: 'deployed',
      files: [{ path: 'archive/pc/mod/a.archive', method: 'link', backedUp: false }],
      folders: []
    })
  })

  it('backs up a file that is not from any mod', async () => {
    const mod = makeMod('CET', [['bin/x64/version.dll', 'bin/x64/version.dll']])
    await stage(mod, 'ours')
    await put(game('bin', 'x64', 'version.dll'), 'manual install')

    await deployMod(context, gamePath, mod)

    expect(
      await readFile(join(context.backupsDir, mod.id, 'bin', 'x64', 'version.dll'), 'utf8')
    ).toBe('manual install')
    expect((await context.manifests.read(mod.id))?.files[0].backedUp).toBe(true)
  })

  it('refuses to overwrite a file owned by another mod, naming it', async () => {
    const owner = makeMod('Owner Mod', [['a.archive', 'archive/pc/mod/shared.archive']])
    const second = makeMod('Second Mod', [['b.archive', 'archive/pc/mod/Shared.archive']])
    await context.library.add(owner)
    await stage(owner, 'owner')
    await stage(second, 'second')
    await deployMod(context, gamePath, owner)

    await expect(deployMod(context, gamePath, second)).rejects.toThrow(/Owner Mod/)
    expect(await readFile(game('archive', 'pc', 'mod', 'shared.archive'), 'utf8')).toBe('owner')
    expect(await context.manifests.read(second.id)).toBeNull()
  })

  it('refuses a mod that is already deployed', async () => {
    const mod = makeMod('A', [['a.archive', 'archive/pc/mod/a.archive']])
    await stage(mod, 'a')
    await deployMod(context, gamePath, mod)

    await expect(deployMod(context, gamePath, mod)).rejects.toThrow(/already deployed/)
  })

  it('undoes everything when a file fails halfway', async () => {
    const mod = makeMod('Broken', [
      ['bin/x64/version.dll', 'bin/x64/version.dll'],
      ['r6/scripts/Broken/a.reds', 'r6/scripts/Broken/a.reds'],
      ['missing.reds', 'r6/scripts/Broken/b.reds']
    ])
    await put(join(context.modsDir, mod.folder, 'bin', 'x64', 'version.dll'), 'ours')
    await put(join(context.modsDir, mod.folder, 'r6', 'scripts', 'Broken', 'a.reds'), 'reds')
    await put(game('bin', 'x64', 'version.dll'), 'manual install')

    await expect(deployMod(context, gamePath, mod)).rejects.toThrow()

    expect(await readFile(game('bin', 'x64', 'version.dll'), 'utf8')).toBe('manual install')
    expect(await exists(game('r6', 'scripts'))).toBe(false)
    expect(await context.manifests.read(mod.id)).toBeNull()
    expect(await exists(join(context.backupsDir, mod.id))).toBe(false)
  })
})

describe('undeployMod', () => {
  beforeEach(async () => {
    await put(game('bin', 'x64', 'version.dll'), 'manual install')
    await mkdir(game('r6', 'scripts'), { recursive: true })
  })

  it('round trip: the game folder ends up exactly as before', async () => {
    const before = await snapshot(gamePath)
    const mod = makeMod('M', SAMPLE)
    await stage(mod, 'mod')
    await deployMod(context, gamePath, mod)
    expect(await snapshot(gamePath)).not.toEqual(before)

    expect(await undeployMod(context, mod)).toEqual({ kept: [] })
    expect(await snapshot(gamePath)).toEqual(before)
    expect(await context.manifests.read(mod.id)).toBeNull()
    expect(await snapshot(context.backupsDir)).toEqual({})
  })

  it('keeps a file that changed after deploy and a folder that gained files', async () => {
    const mod = makeMod('M', SAMPLE)
    await stage(mod, 'mod')
    await deployMod(context, gamePath, mod)
    const settings = game(
      'bin',
      'x64',
      'plugins',
      'cyber_engine_tweaks',
      'mods',
      'M',
      'settings.json'
    )
    await put(settings, '{}')
    const reds = game('r6', 'scripts', 'M', 'a.reds')
    await writeFile(`${reds}.tmp`, 'edited by the user')
    await rename(`${reds}.tmp`, reds)

    expect(await undeployMod(context, mod)).toEqual({ kept: ['r6/scripts/M/a.reds'] })
    expect(await readFile(reds, 'utf8')).toBe('edited by the user')
    expect(await readFile(settings, 'utf8')).toBe('{}')
    expect(await readFile(game('bin', 'x64', 'version.dll'), 'utf8')).toBe('manual install')
    expect(await context.manifests.keptFiles()).toEqual(['r6/scripts/M/a.reds'])
  })

  it('finishes a deploy that crashed halfway', async () => {
    const before = await snapshot(gamePath)
    const mod = makeMod('M', SAMPLE)
    await stage(mod, 'mod')
    await deployMod(context, gamePath, mod)
    const manifest = await context.manifests.read(mod.id)
    if (!manifest) throw new Error('expected a manifest')
    await context.manifests.write({
      ...manifest,
      status: 'deploying',
      files: manifest.files.map((file) => ({ ...file, method: null, backedUp: false }))
    })

    await undeployMod(context, mod)
    expect(await snapshot(gamePath)).toEqual(before)
  })

  it('refuses a mod that is not deployed', async () => {
    await expect(undeployMod(context, makeMod('M', SAMPLE))).rejects.toThrow(/not deployed/)
  })

  it('does not offer a kept file for cleanup while its backup waits', async () => {
    const mod = makeMod('M', SAMPLE)
    await stage(mod, 'mod')
    await deployMod(context, gamePath, mod)
    const dll = game('bin', 'x64', 'version.dll')
    await writeFile(`${dll}.tmp`, 'replaced by a game update')
    await rename(`${dll}.tmp`, dll)

    expect(await undeployMod(context, mod)).toEqual({ kept: ['bin/x64/version.dll'] })
    expect(await context.manifests.keptFiles()).toEqual([])
  })
})

describe('created folders', () => {
  it('removes a shared folder once the last mod using it is undeployed', async () => {
    const first = makeMod('First', [['r6/scripts/first.reds', 'r6/scripts/first.reds']])
    const second = makeMod('Second', [['r6/scripts/second.reds', 'r6/scripts/second.reds']])
    for (const mod of [first, second]) {
      await stage(mod, mod.name)
      await deployMod(context, gamePath, mod)
    }

    await undeployMod(context, first)
    expect(await exists(game('r6', 'scripts', 'second.reds'))).toBe(true)

    await undeployMod(context, second)
    expect(await exists(game('r6', 'scripts'))).toBe(false)
    expect(await context.manifests.createdFolders()).toEqual([])
  })

  it('keeps a created folder that holds a file no mod placed', async () => {
    const mod = makeMod('Mod', [['r6/scripts/mod.reds', 'r6/scripts/mod.reds']])
    await stage(mod, 'mod')
    await deployMod(context, gamePath, mod)
    await writeFile(game('r6', 'scripts', 'settings.json'), '{}')

    await undeployMod(context, mod)

    expect(await exists(game('r6', 'scripts', 'settings.json'))).toBe(true)
    expect((await context.manifests.createdFolders()).sort()).toEqual(['r6/scripts'])
  })

  it('records the folders it creates, but never one the game ships', async () => {
    const mod = makeMod('redscript', [['engine/tools/scc.exe', 'engine/tools/scc.exe']])
    await stage(mod, 'scc')

    await deployMod(context, gamePath, mod)

    expect((await context.manifests.read(mod.id))?.folders).toEqual(['engine/tools'])
    expect(await context.manifests.createdFolders()).toEqual(['engine/tools'])
  })

  it('removes a created folder that only holds empty folders a mod made while running', async () => {
    const dll = 'red4ext/plugins/Plugin/plugin.dll'
    const mod = makeMod('Plugin', [[dll, dll]])
    await stage(mod, 'plugin')
    await deployMod(context, gamePath, mod)
    await mkdir(game('red4ext', 'plugins', 'Plugin', 'Logs'))

    await undeployMod(context, mod)

    expect(await exists(game('red4ext', 'plugins', 'Plugin'))).toBe(false)
    expect(await context.manifests.createdFolders()).toEqual([])
  })
})

describe("replacing another mod's files", () => {
  const SHARED = 'archive/pc/mod/shared.archive'
  const shared = (): string => game('archive', 'pc', 'mod', 'shared.archive')
  let main: ModRecord
  let optional: ModRecord

  beforeEach(async () => {
    main = makeMod('Main', [
      [SHARED, SHARED],
      ['main.archive', 'archive/pc/mod/main.archive']
    ])
    optional = makeMod('Optional', [[SHARED, SHARED]])
    for (const mod of [main, optional]) {
      await context.library.add(mod)
      await stage(mod, mod.name)
    }
  })

  const entry = async (mod: ModRecord): Promise<unknown> =>
    (await context.manifests.read(mod.id))?.files.find((file) => file.path === SHARED)

  it('asks when no rule decides, naming the owner', async () => {
    await deployMod(context, gamePath, main)

    const deploy = deployMod(context, gamePath, optional)
    await expect(deploy).rejects.toThrow(/would overwrite files from Main/)
    await expect(deploy).rejects.toMatchObject({ ownerIds: [main.id] })
  })

  it("replaces the owner's file and puts it back when the winner leaves", async () => {
    context.rules = [{ winner: optional.id, loser: main.id }]
    await deployMod(context, gamePath, main)
    await deployMod(context, gamePath, optional)

    expect(await readFile(shared(), 'utf8')).toBe('Optional')
    expect(await entry(main)).toMatchObject({ overriddenBy: optional.id })

    await undeployMod(context, optional)
    expect(await readFile(shared(), 'utf8')).toBe('Main')
    expect(await entry(main)).toEqual(
      expect.not.objectContaining({ overriddenBy: expect.anything() })
    )
    expect(await entry(main)).toMatchObject({ method: 'link' })
  })

  it("keeps the owner's file when the rule says the owner wins", async () => {
    context.rules = [{ winner: main.id, loser: optional.id }]
    await deployMod(context, gamePath, main)
    await deployMod(context, gamePath, optional)

    expect(await readFile(shared(), 'utf8')).toBe('Main')
    expect(await entry(optional)).toMatchObject({ overriddenBy: main.id, method: null })

    await undeployMod(context, main)
    expect(await readFile(shared(), 'utf8')).toBe('Optional')
    expect(await exists(game('archive', 'pc', 'mod', 'main.archive'))).toBe(false)
  })

  it('ends the same whichever mod deploys first', async () => {
    context.rules = [{ winner: optional.id, loser: main.id }]
    await deployMod(context, gamePath, optional)
    await deployMod(context, gamePath, main)

    expect(await readFile(shared(), 'utf8')).toBe('Optional')
    expect(await readFile(game('archive', 'pc', 'mod', 'main.archive'), 'utf8')).toBe('Main')
    expect(await entry(main)).toMatchObject({ overriddenBy: optional.id })
  })

  it('round trip: the original game file comes back after both leave, in any order', async () => {
    await put(shared(), 'vanilla')
    const before = await snapshot(gamePath)
    context.rules = [{ winner: optional.id, loser: main.id }]

    await deployMod(context, gamePath, main)
    await deployMod(context, gamePath, optional)
    await undeployMod(context, main)
    expect(await readFile(shared(), 'utf8')).toBe('Optional')

    await undeployMod(context, optional)
    expect(await snapshot(gamePath)).toEqual(before)
    expect(await snapshot(context.backupsDir)).toEqual({})
  })

  it('hands the file down a chain of mods', async () => {
    const patch = makeMod('Patch', [[SHARED, SHARED]])
    await context.library.add(patch)
    await stage(patch, 'Patch')
    context.rules = [
      { winner: optional.id, loser: main.id },
      { winner: patch.id, loser: optional.id },
      { winner: patch.id, loser: main.id }
    ]
    for (const mod of [main, optional, patch]) await deployMod(context, gamePath, mod)
    expect(await readFile(shared(), 'utf8')).toBe('Patch')

    await undeployMod(context, optional)
    expect(await entry(main)).toMatchObject({ overriddenBy: patch.id })

    await undeployMod(context, patch)
    expect(await readFile(shared(), 'utf8')).toBe('Main')
  })

  it('gives the file back when the winner fails halfway', async () => {
    const broken = makeMod('Broken', [
      [SHARED, SHARED],
      ['missing.archive', 'archive/pc/mod/broken.archive']
    ])
    await context.library.add(broken)
    await put(join(context.modsDir, broken.folder, SHARED), 'Broken')
    await put(shared(), 'vanilla')
    context.rules = [{ winner: broken.id, loser: main.id }]
    await deployMod(context, gamePath, main)

    await expect(deployMod(context, gamePath, broken)).rejects.toThrow()

    expect(await readFile(shared(), 'utf8')).toBe('Main')
    expect(await entry(main)).toMatchObject({ backedUp: true })
    expect(await entry(main)).toEqual(
      expect.not.objectContaining({ overriddenBy: expect.anything() })
    )
    expect(await context.manifests.read(broken.id)).toBeNull()

    await undeployMod(context, main)
    expect(await readFile(shared(), 'utf8')).toBe('vanilla')
  })

  it('refuses to replace a file the owner changed after deploy', async () => {
    context.rules = [{ winner: optional.id, loser: main.id }]
    await deployMod(context, gamePath, main)
    await writeFile(`${shared()}.tmp`, 'edited')
    await rename(`${shared()}.tmp`, shared())

    await expect(deployMod(context, gamePath, optional)).rejects.toThrow(/changed after/)
    expect(await readFile(shared(), 'utf8')).toBe('edited')
    expect(await context.manifests.read(optional.id)).toBeNull()
  })
})

describe('conflictIn', () => {
  const conflict = new ConflictError('A would overwrite files from B.', 'a', [
    { path: 'x.archive', ownerModId: 'b' }
  ])

  it('finds the conflict behind wrapped errors', () => {
    const wrapped = new Error('A was not deployed: it needs C ...', { cause: conflict })
    const aggregate = new AggregateError([wrapped, new Error('other')], 'switch failed')

    expect(conflictIn(conflict)).toBe(conflict)
    expect(conflictIn(wrapped)).toBe(conflict)
    expect(conflictIn(aggregate)).toBe(conflict)
  })

  it('finds nothing in other errors', () => {
    expect(conflictIn(new Error('disk full'))).toBeNull()
    expect(conflictIn('nope')).toBeNull()
  })
})
