import { mkdtemp, readFile, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { OverrideStore } from './overrideStore'

let dir: string
let file: string

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'ncm-overrides-'))
  file = join(dir, 'overrides.json')
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('OverrideStore', () => {
  it('saves rules and reads them back', async () => {
    const store = new OverrideStore(file)
    await store.add('optional', 'main')

    const again = new OverrideStore(file)
    await again.load()
    expect(again.list()).toEqual([{ winner: 'optional', loser: 'main' }])
    expect(JSON.parse(await readFile(file, 'utf8')).version).toBe(1)
  })

  it('forgets every rule of a removed mod', async () => {
    const store = new OverrideStore(file)
    await store.add('optional', 'main')
    await store.add('patch', 'other')

    await store.forget('main')
    expect(store.list()).toEqual([{ winner: 'patch', loser: 'other' }])
  })

  it('keeps only the rules of mods still in the library', async () => {
    const store = new OverrideStore(file)
    await store.add('optional', 'main')
    await store.add('patch', 'other')

    await store.keepOnly(['optional', 'main', 'patch'])
    expect(store.list()).toEqual([{ winner: 'optional', loser: 'main' }])
  })

  it('starts empty without a file, and with a broken one', async () => {
    const store = new OverrideStore(file)
    await store.load()
    expect(store.list()).toEqual([])

    await writeFile(file, '{ "rules": "nope" }')
    await store.load()
    expect(store.list()).toEqual([])
  })
})
