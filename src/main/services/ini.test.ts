import { describe, expect, it } from 'vitest'
import { iniSetting, parseIni } from './ini'

describe('parseIni', () => {
  it("reads MO2's settings, unwrapping Qt's value formats", () => {
    const ini = parseIni(
      [
        '\uFEFF[General]',
        'gameName=Cyberpunk 2077',
        'selected_profile=@ByteArray(Default)',
        'gamePath=@ByteArray(E:\\\\Games\\\\Cyberpunk 2077)',
        '',
        '[customExecutables]',
        '2\\arguments="--launcher-skip "'
      ].join('\r\n')
    )

    expect(iniSetting(ini, 'General', 'gameName')).toBe('Cyberpunk 2077')
    expect(iniSetting(ini, 'general', 'SELECTED_PROFILE')).toBe('Default')
    expect(iniSetting(ini, 'General', 'gamePath')).toBe('E:\\Games\\Cyberpunk 2077')
    expect(iniSetting(ini, 'customExecutables', '2\\arguments')).toBe('--launcher-skip ')
    expect(iniSetting(ini, 'Settings', 'mod_directory')).toBeNull()
  })
})
