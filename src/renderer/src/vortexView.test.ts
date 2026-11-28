import { describe, expect, it } from 'vitest'
import type { VortexArchive, VortexStatus } from '@shared/types'
import { defaultTicked, pathsToImport } from './vortexView'

function archive(name: string, status: VortexStatus): VortexArchive {
  return { path: `C:\\downloads\\${name}.zip`, name, version: null, status, libraryName: null }
}

const ARCHIVES = [
  archive('Installed', 'installed'),
  archive('Not installed', 'not-installed'),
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
