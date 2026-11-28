import { mkdir, mkdtemp, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join, win32 } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { scanVortex, stagingCandidates, vortexCandidates } from './vortex'

const DOWNLOADS = 'C:\\Vortex\\downloads\\cyberpunk2077'
const STAGING = 'E:\\Vortex Mods\\cyberpunk2077'
const NULLIFIER = 'TheNullifier 23091 1.4.8 2026-11-09T00-15Z aI50IA8RU'
const CET_OLD = 'Cyber Engine Tweaks-107-1-37-0-1730000000'
const CET_NEW = 'Cyber Engine Tweaks-107-1-38-1-1735000000'

describe('vortexCandidates', () => {
  it('marks what Vortex has installed, by its mod folder names', () => {
    const staging = { folder: STAGING, mods: [NULLIFIER.toUpperCase(), CET_NEW] }
    const files = [`${NULLIFIER}.zip`, `${CET_OLD}.7z`, `${CET_NEW}.7z`]

    expect(vortexCandidates(DOWNLOADS, files, staging)).toEqual([
      { path: win32.join(DOWNLOADS, `${NULLIFIER}.zip`), kind: 'archive', active: true },
      { path: win32.join(DOWNLOADS, `${CET_OLD}.7z`), kind: 'archive', active: false },
      { path: win32.join(DOWNLOADS, `${CET_NEW}.7z`), kind: 'archive', active: true }
    ])
  })

  it("can't tell what is installed when Vortex's mod folder was not found", () => {
    const [candidate] = vortexCandidates(DOWNLOADS, [`${NULLIFIER}.zip`], null)
    expect(candidate.active).toBeNull()
  })

  it('skips files that are not archives', () => {
    const files = ['__vortex_downloads_folder', 'readme.txt', `${NULLIFIER}.zip.part`]
    expect(vortexCandidates(DOWNLOADS, files, { folder: STAGING, mods: [] })).toEqual([])
  })

  it('counts a second download as installed when Vortex installed it', () => {
    const staging = { folder: STAGING, mods: ['My Mod'] }
    const [candidate] = vortexCandidates(DOWNLOADS, ['My Mod (1).zip'], staging)
    expect(candidate.active).toBe(true)
  })

  it('offers the folder of an installed mod whose archive is gone', () => {
    const staging = { folder: STAGING, mods: [NULLIFIER, 'Deleted Archive'] }

    expect(vortexCandidates(DOWNLOADS, [`${NULLIFIER} (1).zip`], staging)).toEqual([
      { path: win32.join(DOWNLOADS, `${NULLIFIER} (1).zip`), kind: 'archive', active: true },
      { path: win32.join(STAGING, 'Deleted Archive'), kind: 'folder', active: true }
    ])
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
  let gamePath: string
  let downloads: string

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'ncm-vortex-'))
    appData = join(root, 'AppData')
    gamePath = join(root, 'game')
    downloads = join(appData, 'Vortex', 'downloads', 'cyberpunk2077')
    await mkdir(downloads, { recursive: true })
    await mkdir(gamePath)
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

  function statuses(scan: { mods: { name: string; status: string }[] }): string[][] {
    return scan.mods.map(({ name, status }) => [name, status])
  }

  it("reads the downloads and Vortex's default mod folder", async () => {
    await makeStaging(join(appData, 'Vortex', 'cyberpunk2077', 'mods'))

    const scan = await scanVortex({ gamePath, appData }, [])
    expect(scan).toMatchObject({ manager: 'vortex', source: downloads, deployed: false })
    expect(statuses(scan)).toEqual([
      ['Installed', 'active'],
      ['Not installed', 'inactive']
    ])
  })

  it("uses the mod folder named by Vortex's deployment file", async () => {
    const staging = join(root, 'Vortex Mods')
    await makeStaging(staging)
    await writeFile(
      join(gamePath, 'vortex.deployment.json'),
      JSON.stringify({ stagingPath: staging })
    )

    const scan = await scanVortex({ gamePath, appData }, [])
    expect(scan.deployed).toBe(true)
    expect(statuses(scan)[0]).toEqual(['Installed', 'active'])
  })

  it('says unknown when the mod folder belongs to another game', async () => {
    await makeStaging(join(appData, 'Vortex', 'cyberpunk2077', 'mods'), 'skyrimse')

    const scan = await scanVortex({ gamePath, appData }, [])
    expect(scan.mods.every((mod) => mod.status === 'unknown')).toBe(true)
  })

  it("says so when Vortex's downloads folder is not in the default place", async () => {
    const scan = await scanVortex({ gamePath, appData: join(root, 'Elsewhere') }, [])
    expect(scan).toMatchObject({ source: null, mods: [] })
  })

  it('reads a folder the user picked: the downloads folder or its Cyberpunk folder', async () => {
    const places = { gamePath, appData: join(root, 'Elsewhere') }
    const base = join(appData, 'Vortex', 'downloads')

    expect(await scanVortex(places, [], base)).toMatchObject({ source: downloads })
    expect(await scanVortex(places, [], downloads)).toMatchObject({ source: downloads })
  })

  it("refuses a picked folder that is not Vortex's downloads", async () => {
    await expect(scanVortex({ gamePath, appData }, [], gamePath)).rejects.toThrow(
      "is not Vortex's downloads folder"
    )
  })

  it('finds nothing when Vortex has no Cyberpunk downloads yet', async () => {
    await rm(downloads, { recursive: true })
    const scan = await scanVortex({ gamePath, appData }, [])
    expect(scan).toMatchObject({ source: downloads, mods: [] })
  })
})
