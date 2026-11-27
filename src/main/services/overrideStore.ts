import { isRecord } from '@shared/guards'
import { readJsonFile, writeJsonFile } from './jsonFile'
import { parseRules, withoutMod, withRule, type OverrideRule } from './overrides'

interface OverridesFile {
  version: 1
  rules: OverrideRule[]
}

export class OverrideStore {
  private readonly filePath: string
  private rules: OverrideRule[] = []

  constructor(filePath: string) {
    this.filePath = filePath
  }

  async load(): Promise<void> {
    const data = await readJsonFile(this.filePath)
    this.rules = parseRules(isRecord(data) ? data.rules : null)
  }

  list(): OverrideRule[] {
    return structuredClone(this.rules)
  }

  async add(winner: string, loser: string): Promise<void> {
    await this.save(withRule(this.rules, winner, loser))
  }

  async forget(modId: string): Promise<void> {
    const rules = withoutMod(this.rules, modId)
    if (rules.length !== this.rules.length) await this.save(rules)
  }

  async keepOnly(modIds: readonly string[]): Promise<void> {
    const known = new Set(modIds)
    const rules = this.rules.filter((rule) => known.has(rule.winner) && known.has(rule.loser))
    if (rules.length !== this.rules.length) await this.save(rules)
  }

  // Memory changes only after the file is saved, so a failed save changes nothing.
  private async save(rules: OverrideRule[]): Promise<void> {
    const file: OverridesFile = { version: 1, rules }
    await writeJsonFile(this.filePath, file)
    this.rules = rules
  }
}
