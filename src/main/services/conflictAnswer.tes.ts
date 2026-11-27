import { describe, expect, it, vi } from 'vitest'
import { deployAnswering } from './conflictAnswer'
import { ConflictError } from './deployer'

function conflict(modId: string, ...owners: string[]): ConflictError {
  const conflicts = owners.map((ownerModId) => ({ path: `${ownerModId}.archive`, ownerModId }))
  return new ConflictError(`${modId} would overwrite files.`, modId, conflicts)
}

describe('deployAnswering', () => {
  it('returns the deploy result when nothing conflicts', async () => {
    const addRule = vi.fn()
    expect(await deployAnswering(async () => 'ok', undefined, addRule)).toEqual({
      kind: 'done',
      value: 'ok'
    })
    expect(addRule).not.toHaveBeenCalled()
  })

  it('asks when there is no answer yet', async () => {
    const error = conflict('optional', 'main')
    const result = await deployAnswering(() => Promise.reject(error), undefined, vi.fn())
    expect(result).toEqual({ kind: 'ask', conflict: error })
  })

  it('stores the answer as a rule and tries again', async () => {
    const deploy = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(conflict('optional', 'main'))
      .mockResolvedValueOnce('ok')
    const addRule = vi.fn(async () => {})

    const result = await deployAnswering(deploy, { choice: 'replace', ownerIds: ['main'] }, addRule)

    expect(result).toEqual({ kind: 'done', value: 'ok' })
    expect(addRule).toHaveBeenCalledWith('optional', 'main')
  })

  it('stores "keep" with the owner as the winner', async () => {
    const deploy = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(conflict('optional', 'main'))
      .mockResolvedValueOnce('ok')
    const addRule = vi.fn(async () => {})

    await deployAnswering(deploy, { choice: 'keep', ownerIds: ['main'] }, addRule)
    expect(addRule).toHaveBeenCalledWith('main', 'optional')
  })

  it('asks again about owners the user was not shown', async () => {
    const second = conflict('requirement', 'other')
    const deploy = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(conflict('optional', 'main'))
      .mockRejectedValueOnce(second)
    const addRule = vi.fn(async () => {})

    const result = await deployAnswering(deploy, { choice: 'replace', ownerIds: ['main'] }, addRule)

    expect(result).toEqual({ kind: 'ask', conflict: second })
    expect(addRule).toHaveBeenCalledTimes(1)
  })

  it('passes other errors on', async () => {
    const error = new Error('disk full')
    await expect(deployAnswering(() => Promise.reject(error), undefined, vi.fn())).rejects.toBe(
      error
    )
  })
})
