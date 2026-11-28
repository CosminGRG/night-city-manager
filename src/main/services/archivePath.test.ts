import { mkdir, mkdtemp, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { checkImportPath } from './archivePath'

let dir: string

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'ncm-archive-path-'))
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('checkImportPath', () => {
  it('accepts an existing archive in any case and normalizes the path', async () => {
    const archive = join(dir, 'Mod.ZIP')
    await writeFile(archive, 'x')
    await expect(checkImportPath(archive.replaceAll('\\', '/'))).resolves.toEqual({
      kind: 'archive',
      path: archive
    })
  })

  it('accepts a folder, whatever its name', async () => {
    const folder = join(dir, 'My Mod 1.2')
    await mkdir(folder)
    await expect(checkImportPath(folder)).resolves.toEqual({ kind: 'folder', path: folder })
  })

  it('refuses a whole drive', async () => {
    await expect(checkImportPath('C:\\')).rejects.toThrow(/whole drive/)
  })

  it('refuses a value that is not a string', async () => {
    await expect(checkImportPath(42)).rejects.toThrow(/must be a string/)
  })

  it.each([
    'mods\\a.zip',
    '\\a.zip',
    'C:a.zip',
    '\\\\server\\share\\a.zip',
    '//server/share/a.zip',
    '\\\\?\\C:\\a.zip'
  ])('refuses %s before touching the disk', async (path) => {
    await expect(checkImportPath(path)).rejects.toThrow(/full path on a local drive/)
  })

  it('refuses other file types', async () => {
    await writeFile(join(dir, 'setup.exe'), 'x')
    await expect(checkImportPath(join(dir, 'setup.exe'))).rejects.toThrow(/not a .zip/)
  })

  it('refuses a missing file', async () => {
    await expect(checkImportPath(join(dir, 'missing.zip'))).rejects.toThrow(/was not found/)
  })
})
