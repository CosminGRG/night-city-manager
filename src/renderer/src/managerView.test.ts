import { describe, expect, it } from 'vitest'
import type { ManagerMod, ManagerStatus } from '@shared/types'
import { defaultTicked, pathsToImport } from './managerView'

function archive(name: string, status: ManagerStatus): ManagerMod {
  return {
    path: `C:\\downloads\\${name}.zip`,
    kind: 'archive',
    name,
    version: null,
    status,
    libraryName: null
  }
}

const ARCHIVES = [
  archive('Installed', 'active'),
  archive('Not installed', 'inactive'),
  archive('Unknown', 'unknown'),
  archive('In library', 'in-library')
]

describe('defaultTicked', () => {
  it('ticks installed and unknown archives', () => {
    expect([...defaultTicked(ARCHIVES)]).toEqual([
      'C:\\downloads\\Installed.zip',
      'C:\\downloads\\Unknown.zip'
    ])
  })
})

describe('pathsToImport', () => {
  it('keeps list order and never sends a library mod', () => {
    const ticked = new Set(ARCHIVES.map((entry) => entry.path).reverse())
    expect(pathsToImport(ARCHIVES, ticked)).toEqual([
      'C:\\downloads\\Installed.zip',
      'C:\\downloads\\Not installed.zip',
      'C:\\downloads\\Unknown.zip'
    ])
  })
})
