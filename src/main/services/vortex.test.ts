import { mkdir, mkdtemp, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join, win32 } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ModRecord } from '@shared/types'
import { scanVortex, stagingCandidates, vortexArchives } from './vortex'

const FOLDER = 'C:\\Vortex\\downloads\\cyberpunk2077'
const NULLIFIER = 'TheNullifier 23091 1.4.8 2026-11-09T00-15Z aI50IA8RU'
const CET_OLD = 'Cyber Engine Tweaks-107-1-37-0-1730000000'
const CET_NEW = 'Cyber Engine Tweaks-107-1-38-1-1735000000'

function libraryMod(name: string, archive: string, nexusModId: number): ModRecord {
  return { name, archive, nexusModId } as ModRecord
}

describe('vortexArchives', () => {
  it('marks what Vortex has installed, by its mod folder names', () => {
    const rows = vortexArchives(
      FOLDER,
      [`${NULLIFIER}.zip`, `${CET_OLD}.7z`, `${CET_NEW}.7z`],
      [NULLIFIER.toUpperCase(), CET_NEW],
      []
    )

    expect(rows.map(({ name, version, status }) => [name, version, status])).toEqual([
      ['Cyber Engine Tweaks', '1.37.0', 'not-installed'],
      ['Cyber Engine Tweaks', '1.38.1', 'installed'],
      ['TheNullifier', '1.4.8', 'installed']
    ])
    expect(rows[2].path).toBe(win32.join(FOLDER, `${NULLIFIER}.zip`))
  })

  it("says unknown when Vortex's mod folder was not found", () => {
    const rows = vortexArchives(FOLDER, [`${NULLIFIER}.zip`], null, [])
    expect(rows[0].status).toBe('unknown')
  })

  it('marks archives already in the library, naming the mod', () => {
    const library = [libraryMod('My Nullifier', `${NULLIFIER}.zip`, 23091)]
    const rows = vortexArchives(FOLDER, [`${NULLIFIER}.zip`], [NULLIFIER], library)

    expect(rows[0]).toMatchObject({ status: 'in-library', libraryName: 'My Nullifier' })
  })

  it('skips files that are not archives', () => {
    const files = ['__vortex_downloads_folder', 'readme.txt', `${NULLIFIER}.zip.part`]
    expect(vortexArchives(FOLDER, files, [], [])).toEqual([])
  })

  it('lists a file downloaded twice once, under its plain name', () => {
    const rows = vortexArchives(FOLDER, [`${NULLIFIER} (1).zip`, `${NULLIFIER}.zip`], [], [])

    expect(rows).toHaveLength(1)
    expect(rows[0].path).toBe(win32.join(FOLDER, `${NULLIFIER}.zip`))
  })

  it('counts a second download as installed when Vortex installed it', () => {
    const rows = vortexArchives(FOLDER, ['My Mod (1).zip'], ['My Mod'], [])
    expect(rows[0].status).toBe('installed')
  })
})

describe('stagingCandidates', () => {
  const GAME = 'E:\\Steam\\Cyberpunk 2077'
  const APP_DATA = 'C:\\Users\\V\\AppData\\Roaming'
  const DEFAULTS = [
    'E:\\Vortex Mods\\cyberpunk2077',
    'C:\\Users\\V\\AppData\\Roaming\\Vortex\\cyberpunk2077\\mods'
  ]

  it("tries the folder Vortex's deployment names first", () => {
    const deployment = { stagingPath: 'D:\\Staging\\cyberpunk2077' }
    expect(stagingCandidates(GAME, APP_DATA, deployment)).toEqual([
      'D:\\Staging\\cyberpunk2077',
      ...DEFAULTS
    ])
  })

  it('ignores a missing or network staging path', () => {
    expect(stagingCandidates(GAME, APP_DATA, null)).toEqual(DEFAULTS)
    expect(stagingCandidates(GAME, APP_DATA, { stagingPath: '\\\\server\\mods' })).toEqual(DEFAULTS)
  })
})

describe('scanVortex', () => {
  let root: string
  let appData: string
  let game: string
  let downloads: string

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'ncm-vortex-'))
    appData = join(root, 'AppData')
    game = join(root, 'game')
    downloads = join(appData, 'Vortex', 'downloads', 'cyberpunk2077')
    await mkdir(downloads, { recursive: true })
    await mkdir(game)
    await writeFile(join(appData, 'Vortex', 'downloads', '__vortex_downloads_folder'), '{}')
    await writeFile(join(downloads, 'Installed.zip'), '')
    await writeFile(join(downloads, 'Not installed.7z'), '')
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  async function makeStaging(folder: string, gameId = 'cyberpunk2077'): Promise<void> {
    await mkdir(join(folder, 'Installed'), { recursive: true })
    await writeFile(join(folder, '__vortex_staging_folder'), JSON.stringify({ game: gameId }))
  }

  it("reads the downloads and Vortex's default mod folder", async () => {
    const staging = join(appData, 'Vortex', 'cyberpunk2077', 'mods')
    await makeStaging(staging)

    const scan = await scanVortex(game, appData, [])
    expect(scan).toMatchObject({ downloads, staging, deployed: false })
    expect(scan.archives.map(({ name, status }) => [name, status])).toEqual([
      ['Installed', 'installed'],
      ['Not installed', 'not-installed']
    ])
  })

  it("uses the mod folder named by Vortex's deployment file", async () => {
    const staging = join(root, 'Vortex Mods')
    await makeStaging(staging)
    await writeFile(join(game, 'vortex.deployment.json'), JSON.stringify({ stagingPath: staging }))

    expect(await scanVortex(game, appData, [])).toMatchObject({ staging, deployed: true })
  })

  it('says unknown when the mod folder belongs to another game', async () => {
    await makeStaging(join(appData, 'Vortex', 'cyberpunk2077', 'mods'), 'skyrimse')

    const scan = await scanVortex(game, appData, [])
    expect(scan.staging).toBeNull()
    expect(scan.archives.every((archive) => archive.status === 'unknown')).toBe(true)
  })

  it("says so when Vortex's downloads folder is not in the default place", async () => {
    const scan = await scanVortex(game, join(root, 'Elsewhere'), [])
    expect(scan).toMatchObject({ downloads: null, archives: [] })
  })

  it('reads a folder the user picked: the downloads folder or its Cyberpunk folder', async () => {
    const elsewhere = join(root, 'Elsewhere')
    const base = join(appData, 'Vortex', 'downloads')

    expect(await scanVortex(game, elsewhere, [], base)).toMatchObject({ downloads })
    expect(await scanVortex(game, elsewhere, [], downloads)).toMatchObject({ downloads })
  })

  it("refuses a picked folder that is not Vortex's downloads", async () => {
    await expect(scanVortex(game, appData, [], game)).rejects.toThrow(
      "is not Vortex's downloads folder"
    )
  })

  it('finds nothing when Vortex has no Cyberpunk downloads yet', async () => {
    await rm(downloads, { recursive: true })
    expect(await scanVortex(game, appData, [])).toMatchObject({ downloads, archives: [] })
  })
})
