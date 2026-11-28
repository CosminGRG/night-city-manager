import { win32 } from 'path'
import { ARCHIVE_EXTENSIONS } from './archivePath'
import { iniSetting, readIni } from './ini'

// MO2 writes a meta.ini into each mod folder. Its installationFile is the archive the mod was
// installed from: that name still has the Nexus id and version the folder name lost
export async function mo2ArchiveName(folder: string): Promise<string | null> {
  const meta = await readIni(win32.join(folder, 'meta.ini'))
  const file = meta && iniSetting(meta, 'General', 'installationFile')
  if (!file) {
    return null
  }

  const name = win32.basename(file)
  return ARCHIVE_EXTENSIONS.includes(win32.extname(name).toLowerCase()) ? name : null
}
