import type { ManagerId, ManagerScan, ModRecord } from '@shared/types'
import type { ManagerPlaces } from './managerMods'
import { scanVortex } from './vortex'

interface Manager {
  //picked = a folder the user chose when the manager's things were not in the default place
  scan: (places: ManagerPlaces, library: ModRecord[], picked?: string) => Promise<ManagerScan>
  pickTitle: string
}

export const MANAGERS: Record<ManagerId, Manager> = {
  vortex: { scan: scanVortex, pickTitle: "Choose Vortex's downloads folder" }
}

export function isManagerId(value: unknown): value is ManagerId {
  return typeof value === 'string' && Object.hasOwn(MANAGERS, value)
}
