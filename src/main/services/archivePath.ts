import { stat } from 'fs/promises'
import { win32 } from 'path'

export const ARCHIVE_EXTENSIONS = ['.zip', '.7z', '.rar']

// What the user imports: an archive, or a mod's folder]
export interface ImportSource {
  kind: 'archive' | 'folder'
  path: string
}

export async function checkImportPath(path: unknown): Promise<ImportSource> {
  if (typeof path !== 'string') {
    throw new Error('The import path must be a string.')
  }
  if (!/^[a-z]:[\\/]/i.test(path)) {
    throw new Error(`"${path}" is not a full path on a local drive.`)
  }
  const target = win32.normalize(path)

  const info = await stat(target).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null
    throw error
  })
  if (!info) {
    throw new Error(`"${target}" was not found.`)
  }

  if (info.isDirectory()) {
    if (win32.dirname(target) === target) {
      throw new Error(`"${target}" is a whole drive. Choose the folder of one mod.`)
    }
    return { kind: 'folder', path: target }
  }

  if (!ARCHIVE_EXTENSIONS.includes(win32.extname(target).toLowerCase())) {
    throw new Error(`"${win32.basename(target)}" is not a .zip, .7z or .rar archive.`)
  }
  if (!info.isFile()) {
    throw new Error(`"${target}" is not a file.`)
  }
  return { kind: 'archive', path: target }
}
