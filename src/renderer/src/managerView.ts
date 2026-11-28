import type { ManagerMod } from '@shared/types'

export function defaultTicked(mods: ManagerMod[]): Set<string> {
  return new Set(
    mods.filter((mod) => mod.status === 'active' || mod.status === 'unknown').map((mod) => mod.path)
  )
}

export function pathsToImport(mods: ManagerMod[], ticked: ReadonlySet<string>): string[] {
  return mods
    .filter((mod) => mod.status !== 'in-library' && ticked.has(mod.path))
    .map((mod) => mod.path)
}
