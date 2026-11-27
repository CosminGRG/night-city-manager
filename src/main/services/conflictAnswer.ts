import type { ConflictAnswer } from '@shared/types'
import { ConflictError, conflictIn } from './deployer'

export type Answered<T> = { kind: 'done'; value: T } | { kind: 'ask'; conflict: ConflictError }

export async function deployAnswering<T>(
  deploy: () => Promise<T>,
  answer: ConflictAnswer | undefined,
  addRule: (winner: string, loser: string) => Promise<void>
): Promise<Answered<T>> {
  for (;;) {
    try {
      return { kind: 'done', value: await deploy() }
    } catch (error) {
      const conflict = conflictIn(error)
      if (!conflict) {
        throw error
      }

      const answered = conflict.ownerIds.filter((id) => answer?.ownerIds.includes(id))
      if (!answer || answered.length === 0) {
        return { kind: 'ask', conflict }
      }

      for (const ownerId of answered) {
        if (answer.choice === 'replace') {
          await addRule(conflict.modId, ownerId)
        } else {
          await addRule(ownerId, conflict.modId)
        }
      }
    }
  }
}
