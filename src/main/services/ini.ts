import { readFile } from 'fs/promises'

export type Ini = Map<string, Map<string, string>>

export function parseIni(text: string): Ini {
  const ini: Ini = new Map()
  let section = new Map<string, string>()
  ini.set('', section)

  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim()
    const header = /^\[(.+)\]$/.exec(trimmed)

    if (header) {
      const name = header[1].toLowerCase()
      section = ini.get(name) ?? new Map()
      ini.set(name, section)
      continue
    }

    const equals = trimmed.indexOf('=')
    if (equals > 0 && !trimmed.startsWith(';') && !trimmed.startsWith('#')) {
      const key = trimmed.slice(0, equals).trim().toLowerCase()
      section.set(key, iniValue(trimmed.slice(equals + 1)))
    }
  }

  return ini
}

export function iniSetting(ini: Ini, section: string, key: string): string | null {
  return ini.get(section.toLowerCase())?.get(key.toLowerCase()) ?? null
}

export async function readIni(path: string): Promise<Ini | null> {
  try {
    return parseIni(await readFile(path, 'utf8'))
  } catch {
    return null
  }
}

function iniValue(raw: string): string {
  let value = raw.trim()

  const bytes = /^@ByteArray\((.*)\)$/.exec(value)
  if (bytes) {
    value = bytes[1]
  }
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    value = value.slice(1, -1)
  }

  return value.replace(/\\\\/g, '\\')
}
