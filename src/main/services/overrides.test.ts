import { describe, expect, it } from 'vitest'
import type { Manifest } from './manifests'
import {
  heirOf,
  parseRules,
  planConflicts,
  withoutMod,
  withRule,
  expandRules,
  type OverrideRule
} from './overrides'

const GAME = 'D:\\Games\\Cyberpunk2077'
const PATH = 'archive/pc/mod/shared.archive'

function manifest(modId: string, overriddenBy?: string, gamePath = GAME): Manifest {
  return {
    version: 1,
    modId,
    gamePath,
    status: 'deployed',
    files: [{ path: PATH, source: PATH, method: 'link', backedUp: false, overriddenBy }],
    folders: []
  }
}

describe('planConflicts', () => {
  const conflicts = [
    { path: 'a.archive', ownerModId: 'main' },
    { path: 'b.archive', ownerModId: 'patch' },
    { path: 'c.archive', ownerModId: 'other' }
  ]
  const rules: OverrideRule[] = [
    { winner: 'optional', loser: 'main' },
    { winner: 'patch', loser: 'optional' }
  ]

  it('replaces, keeps or asks per owner, following the rules', () => {
    expect(planConflicts(conflicts, 'optional', rules)).toEqual({
      replace: [conflicts[0]],
      keep: [conflicts[1]],
      ask: [conflicts[2]]
    })
  })

  it('asks about everything without rules', () => {
    expect(planConflicts(conflicts, 'optional', []).ask).toEqual(conflicts)
  })
})

describe('withRule', () => {
  it('replaces an earlier choice for the same pair, in either direction', () => {
    const rules = withRule([{ winner: 'a', loser: 'b' }], 'b', 'a')
    expect(rules).toEqual([{ winner: 'b', loser: 'a' }])
  })

  it('keeps the rules of other pairs', () => {
    const rules = withRule([{ winner: 'a', loser: 'c' }], 'a', 'b')
    expect(rules).toEqual([
      { winner: 'a', loser: 'c' },
      { winner: 'a', loser: 'b' }
    ])
  })

  it('refuses a mod replacing itself', () => {
    expect(() => withRule([], 'a', 'a')).toThrow(/its own files/)
  })
})

describe('withoutMod', () => {
  it('drops every rule that names the mod', () => {
    const rules = [
      { winner: 'a', loser: 'b' },
      { winner: 'c', loser: 'a' },
      { winner: 'c', loser: 'd' }
    ]
    expect(withoutMod(rules, 'a')).toEqual([{ winner: 'c', loser: 'd' }])
  })
})

describe('expandRules', () => {
  const groups = [
    { key: 'nexus:1', modIds: ['main2', 'main1'] },
    { key: 'nexus:2', modIds: ['optional2', 'optional1'] }
  ]

  it('applies a rule to every version of both mods', () => {
    const rules = expandRules([{ winner: 'optional1', loser: 'main1' }], groups)
    expect(rules).toHaveLength(4)
    expect(rules).toContainEqual({ winner: 'optional2', loser: 'main2' })
  })

  it('lets the newer rule win when versions disagree', () => {
    const rules = expandRules(
      [
        { winner: 'optional1', loser: 'main1' },
        { winner: 'main2', loser: 'optional2' }
      ],
      groups
    )
    expect(rules).toContainEqual({ winner: 'main1', loser: 'optional1' })
    expect(rules).not.toContainEqual({ winner: 'optional1', loser: 'main1' })
  })

  it('keeps rules for mods in no group as they are', () => {
    expect(expandRules([{ winner: 'a', loser: 'b' }], [])).toEqual([{ winner: 'a', loser: 'b' }])
  })
})

describe('parseRules', () => {
  it('keeps valid rules and drops broken ones', () => {
    const data = [
      { winner: 'a', loser: 'b' },
      { winner: 'a' },
      { winner: 'c', loser: 'c' },
      'nonsense',
      null
    ]
    expect(parseRules(data)).toEqual([{ winner: 'a', loser: 'b' }])
  })

  it('reads anything that is not a list as no rules', () => {
    expect(parseRules({ winner: 'a', loser: 'b' })).toEqual([])
    expect(parseRules(null)).toEqual([])
  })
})

describe('heirOf', () => {
  it('finds the mod waiting under the one that leaves', () => {
    const manifests = [manifest('main', 'optional'), manifest('optional')]
    expect(heirOf(PATH.toUpperCase(), manifests, 'optional', GAME, [])).toEqual({
      modId: 'main',
      others: []
    })
  })

  it('finds nobody when no mod waits for the path', () => {
    const manifests = [manifest('optional')]
    expect(heirOf(PATH, manifests, 'optional', GAME, [])).toBeNull()
  })

  it('ignores mods waiting in another game folder', () => {
    const manifests = [manifest('main', 'optional', 'E:\\Other'), manifest('optional')]
    expect(heirOf(PATH, manifests, 'optional', GAME, [])).toBeNull()
  })

  it('picks the waiting mod the rules put on top, the others keep waiting', () => {
    const manifests = [manifest('a', 'top'), manifest('b', 'top'), manifest('top')]
    const rules = [{ winner: 'b', loser: 'a' }]
    expect(heirOf(PATH, manifests, 'top', GAME, rules)).toEqual({ modId: 'b', others: ['a'] })
  })

  it('takes the first waiting mod when the rules go in a circle', () => {
    const manifests = [manifest('a', 'top'), manifest('b', 'top'), manifest('top')]
    const rules = [
      { winner: 'a', loser: 'b' },
      { winner: 'b', loser: 'a' }
    ]
    expect(heirOf(PATH, manifests, 'top', GAME, rules)?.modId).toBe('a')
  })
})
