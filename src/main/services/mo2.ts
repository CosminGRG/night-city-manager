import { readFile } from 'fs/promises'
import { win32 } from 'path'
import type { ManagerScan, ModRecord } from '@shared/types'
import { iniSetting, readIni, type Ini } from './ini'
import { managerMods, namesIn, type Candidate, type ManagerPlaces } from './managerMods'
import { mo2ArchiveName } from './mo2Folder'

const GAME_NAME = 'cyberpunk 2077'
const SEPARATOR = /_separator$/i

// An MO2 instance: the folder with its ModOrganizer.ini.
export interface Instance {
  folder: string
  ini: Ini
}

// picked = an instance folder the user chose (a portable MO2 keeps it next to its exe).
// MO2 never puts files into the game folder (it uses a virtual file system), so deployed is false.
export async function scanMo2(
  places: Pick<ManagerPlaces, 'localAppData'>,
  library: ModRecord[],
  picked?: string
): Promise<ManagerScan> {
  const instance =
    picked === undefined ? await findInstance(places.localAppData) : await instanceIn(picked)
  if (picked !== undefined && instance === null) {
    throw new Error(`"${picked}" is not a Mod Organizer 2 instance for Cyberpunk 2077.`)
  }
  if (instance === null) {
    return { manager: 'mo2', source: null, deployed: false, mods: [] }
  }

  const { mods, profiles } = instanceFolders(instance)
  const modList = await readModList(win32.join(profiles, profileOf(instance.ini), 'modlist.txt'))
  const names = await namesIn(mods, (entry) => entry.isDirectory())

  const candidates = await Promise.all(
    names
      .filter((name) => !SEPARATOR.test(name))
      .map(async (name): Promise<Candidate> => {
        const path = win32.join(mods, name)
        return {
          path,
          kind: 'folder',
          active: modList?.get(name.toLowerCase()) ?? null,
          name: (await mo2ArchiveName(path)) ?? undefined
        }
      })
  )

  return {
    manager: 'mo2',
    source: instance.folder,
    deployed: false,
    mods: managerMods(candidates, library)
  }
}

// Settings can move the folders. %BASE_DIR% stands for the base folder, the instance by default.
export function instanceFolders(instance: Instance): { mods: string; profiles: string } {
  const setting = (key: string): string | null => iniSetting(instance.ini, 'Settings', key)
  const base = driveFolder(setting('base_directory')) ?? instance.folder

  const folder = (key: string, fallback: string): string => {
    const value = setting(key)?.replace(/%BASE_DIR%/gi, () => base) ?? null
    return driveFolder(value) ?? win32.join(base, fallback)
  }

  return {
    mods: folder('mod_directory', 'mods'),
    profiles: folder('profiles_directory', 'profiles')
  }
}

// modlist.txt: one mod per line, "+" switched on, "-" off. "*" lines are not MO2's own mods
export function parseModList(text: string): Map<string, boolean> {
  const list = new Map<string, boolean>()
  for (const line of text.split(/\r?\n/)) {
    const sign = line[0]
    if (sign === '+' || sign === '-') {
      list.set(line.slice(1).toLowerCase(), sign === '+')
    }
  }

  return list
}

async function findInstance(localAppData: string): Promise<Instance | null> {
  const root = win32.join(localAppData, 'ModOrganizer')
  const folders = await namesIn(root, (entry) => entry.isDirectory())

  for (const name of folders.sort()) {
    const instance = await instanceIn(win32.join(root, name))
    if (instance) {
      return instance
    }
  }

  return null
}

async function instanceIn(folder: string): Promise<Instance | null> {
  const ini = await readIni(win32.join(folder, 'ModOrganizer.ini'))
  const game = ini && iniSetting(ini, 'General', 'gameName')
  return ini && game?.toLowerCase() === GAME_NAME ? { folder, ini } : null
}

function profileOf(ini: Ini): string {
  const name = iniSetting(ini, 'General', 'selected_profile')
  //A plain folder name only, the value comes from another program file.
  return name && win32.basename(name) === name && name !== '.' && name !== '..' ? name : 'Default'
}

async function readModList(path: string): Promise<Map<string, boolean> | null> {
  try {
    return parseModList(await readFile(path, 'utf8'))
  } catch {
    //Fixer can't tell which mods are switched on.
    return null
  }
}

//A drive path only
function driveFolder(value: string | null): string | null {
  return value !== null && /^[a-z]:[\\/]/i.test(value) ? win32.normalize(value) : null
}
