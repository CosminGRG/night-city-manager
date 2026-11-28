import { describe, expect, it } from 'vitest'
import type { ModRecord } from '@shared/types'
import { managerMods, type Candidate } from './managerMods'

const NULLIFIER = 'TheNullifier 23091 1.4.8 2026-11-09T00-15Z aI50IA8RU'

function archive(name: string, active: boolean | null = true): Candidate {
  return { path: `C:\\downloads\\${name}`, kind: 'archive', active }
}

function libraryMod(name: string, archiveName: string, nexusModId: number): ModRecord {
  return { name, archive: archiveName, nexusModId } as ModRecord
}

describe('managerMods', () => {
  it('names each mod like an import would and sorts by name', () => {
    const candidates = [
      archive(`${NULLIFIER}.zip`),
      archive('Mod 10.zip', false),
      archive('Mod 9.zip', null),
      { path: 'E:\\staging\\RadioExt 2.92', kind: 'folder', active: true } satisfies Candidate
    ]

    expect(managerMods(candidates, []).map(({ name, status }) => [name, status])).toEqual([
      ['Mod 9', 'unknown'],
      ['Mod 10', 'inactive'],
      ['RadioExt 2.92', 'active'],
      ['TheNullifier', 'active']
    ])
  })

  it('marks mods already in the library, naming the library mod', () => {
    const library = [libraryMod('My Nullifier', `${NULLIFIER}.zip`, 23091)]
    const [row] = managerMods([archive(`${NULLIFIER}.zip`)], library)

    expect(row).toMatchObject({ status: 'in-library', libraryName: 'My Nullifier' })
  })

  it('lists a file downloaded twice once, under its plain name', () => {
    const rows = managerMods([archive(`${NULLIFIER} (1).zip`), archive(`${NULLIFIER}.zip`)], [])

    expect(rows).toHaveLength(1)
    expect(rows[0].path).toBe(`C:\\downloads\\${NULLIFIER}.zip`)
  })
})
