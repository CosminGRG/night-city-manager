import { win32 } from 'path'
import { describe, expect, it } from 'vitest'
import type { ModRecord } from '@shared/types'
import { vortexArchives } from './vortex'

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
