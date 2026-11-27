import { win32 } from 'path'
import { isRecord } from '@shared/guards'
import type { VersionGroup } from '@shared/types'
import type { Conflict, Manifest } from './manifests'

// "winner's files replace loser's files wherever both have one."
export interface OverrideRule {
  winner: string
  loser: string
}

// How a deploy handles the files another deployed mod already owns.
export interface ConflictPlan {
  replace: Conflict[]
  keep: Conflict[]
  ask: Conflict[]
}

// When a mod leaves a path it holds: whose file goes back in, and who keeps waiting.
export interface Heir {
  modId: string
  others: string[]
}

export function overrides(rules: readonly OverrideRule[], winner: string, loser: string): boolean {
  return rules.some((rule) => rule.winner === winner && rule.loser === loser)
}

export function planConflicts(
  conflicts: Conflict[],
  modId: string,
  rules: readonly OverrideRule[]
): ConflictPlan {
  const plan: ConflictPlan = { replace: [], keep: [], ask: [] }

  for (const conflict of conflicts) {
    if (overrides(rules, modId, conflict.ownerModId)) {
      plan.replace.push(conflict)
    } else if (overrides(rules, conflict.ownerModId, modId)) {
      plan.keep.push(conflict)
    } else {
      plan.ask.push(conflict)
    }
  }

  return plan
}

// One rule per pair of mods: a new choice replaces the old one, in either direction.
export function withRule(
  rules: readonly OverrideRule[],
  winner: string,
  loser: string
): OverrideRule[] {
  if (winner === loser) throw new Error('A mod cannot replace its own files.')

  const others = rules.filter((rule) => !samePair(rule, winner, loser))
  return [...others, { winner, loser }]
}

export function withoutMod(rules: readonly OverrideRule[], modId: string): OverrideRule[] {
  return rules.filter((rule) => rule.winner !== modId && rule.loser !== modId)
}

export function expandRules(
  rules: readonly OverrideRule[],
  groups: readonly VersionGroup[]
): OverrideRule[] {
  const versionsOf = (id: string): string[] =>
    groups.find((group) => group.modIds.includes(id))?.modIds ?? [id]
  const expanded: OverrideRule[] = []

  for (const rule of [...rules].reverse()) {
    for (const winner of versionsOf(rule.winner)) {
      for (const loser of versionsOf(rule.loser)) {
        const decided = expanded.some((other) => samePair(other, winner, loser))
        if (winner !== loser && !decided) {
          expanded.push({ winner, loser })
        }
      }
    }
  }

  return expanded
}
export function parseRules(data: unknown): OverrideRule[] {
  return Array.isArray(data) ? data.filter(isRule) : []
}

export function heirOf(
  path: string,
  manifests: Manifest[],
  modId: string,
  gamePath: string,
  rules: readonly OverrideRule[]
): Heir | null {
  const lower = path.toLowerCase()
  const waiting = manifests
    .filter((manifest) => manifest.modId !== modId && sameGame(manifest.gamePath, gamePath))
    .filter((manifest) =>
      manifest.files.some(
        (file) => file.path.toLowerCase() === lower && file.overriddenBy === modId
      )
    )
    .map((manifest) => manifest.modId)

  if (waiting.length === 0) return null

  // The one no other waiting mod beats; rules can form a circle, then the first.
  const heir =
    waiting.find((id) => !waiting.some((other) => overrides(rules, other, id))) ?? waiting[0]

  return { modId: heir, others: waiting.filter((id) => id !== heir) }
}

function samePair(rule: OverrideRule, a: string, b: string): boolean {
  return (rule.winner === a && rule.loser === b) || (rule.winner === b && rule.loser === a)
}

function sameGame(a: string, b: string): boolean {
  return win32.resolve(a).toLowerCase() === win32.resolve(b).toLowerCase()
}

function isRule(data: unknown): data is OverrideRule {
  return (
    isRecord(data) &&
    typeof data.winner === 'string' &&
    typeof data.loser === 'string' &&
    data.winner !== data.loser
  )
}
