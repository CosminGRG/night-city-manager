import { useEffect, useState } from 'react'
import { TriangleAlert } from 'lucide-react'
import type { ManagerId, ManagerMod, ManagerScan, ManagerStatus, Result } from '@shared/types'
import type { MessageKey } from '@shared/i18n/en'
import { useT } from '@renderer/i18n/context'
import { toggleItems } from '@renderer/leftoversView'
import { defaultTicked, pathsToImport } from '@renderer/managerView'
import { ConfirmDialog } from './ConfirmDialog'
import './ManagerImportDialog.css'

// The texts that name the manager or its folders.
interface ManagerTexts {
  title: MessageKey
  loading: MessageKey
  intro: MessageKey
  deployed: MessageKey
  unknown: MessageKey
  notFound: MessageKey
  where: MessageKey
  empty: MessageKey
  active: MessageKey
  inactive: MessageKey
}

const TEXTS: Record<ManagerId, ManagerTexts> = {
  vortex: {
    title: 'vortex.title',
    loading: 'vortex.loading',
    intro: 'vortex.intro',
    deployed: 'vortex.deployed',
    unknown: 'vortex.noStaging',
    notFound: 'vortex.notFound',
    where: 'vortex.where',
    empty: 'vortex.empty',
    active: 'vortex.status.installed',
    inactive: 'vortex.status.notInstalled'
  },
  mo2: {
    title: 'mo2.title',
    loading: 'mo2.loading',
    intro: 'mo2.intro',
    deployed: 'mo2.deployed',
    unknown: 'mo2.unknown',
    notFound: 'mo2.notFound',
    where: 'mo2.where',
    empty: 'mo2.empty',
    active: 'mo2.status.enabled',
    inactive: 'mo2.status.disabled'
  }
}

interface ManagerImportDialogProps {
  manager: ManagerId
  onImport: (paths: string[]) => void
  onClose: () => void
}

interface SourceMissingProps {
  texts: ManagerTexts
  error: string | null
  onChoose: () => void
}

interface ManagerRowProps {
  mod: ManagerMod
  texts: ManagerTexts
  ticked: boolean
  onToggle: (on: boolean) => void
}

export function ManagerImportDialog({
  manager,
  onImport,
  onClose
}: ManagerImportDialogProps): React.JSX.Element {
  const [scan, setScan] = useState<Result<ManagerScan> | null>(null)
  const [ticked, setTicked] = useState<Set<string> | undefined>(undefined)
  const [pickError, setPickError] = useState<string | null>(null)
  const t = useT()
  const texts = TEXTS[manager]

  useEffect(() => {
    window.api.scanManager(manager).then(setScan)
  }, [manager])

  const mods = scan?.ok ? scan.value.mods : []
  const shown = ticked ?? defaultTicked(mods)
  const paths = pathsToImport(mods, shown)

  async function chooseFolder(): Promise<void> {
    const result = await window.api.pickManagerFolder(manager)
    if (!result) {
      return
    }

    if (result.ok) {
      setScan(result)
      setPickError(null)
    } else {
      setPickError(result.error)
    }
  }

  return (
    <ConfirmDialog
      title={t(texts.title)}
      confirmLabel={t('managers.import', { count: paths.length })}
      tone="primary"
      confirmDisabled={paths.length === 0}
      onConfirm={() => onImport(paths)}
      onClose={onClose}
    >
      {scan === null && <p className="muted">{t(texts.loading)}</p>}
      {scan?.ok === false && <p className="error">{scan.error}</p>}
      {scan?.ok && (
        <>
          <p>{t(texts.intro)}</p>
          {scan.value.deployed && (
            <p className="with-icon manager-deployed">
              <TriangleAlert size={16} aria-hidden="true" />
              {t(texts.deployed)}
            </p>
          )}
          {mods.some((mod) => mod.status === 'unknown') && (
            <p className="muted manager-note">{t(texts.unknown)}</p>
          )}
          {scan.value.source === null ? (
            <SourceMissing texts={texts} error={pickError} onChoose={chooseFolder} />
          ) : mods.length === 0 ? (
            <p className="muted manager-note">{t(texts.empty)}</p>
          ) : (
            <fieldset className="manager-list">
              <legend className="sr-only">{t('managers.legend')}</legend>
              {mods.map((mod) => (
                <ManagerRow
                  key={mod.path}
                  mod={mod}
                  texts={texts}
                  ticked={shown.has(mod.path)}
                  onToggle={(on) => setTicked(toggleItems(shown, [mod.path], on))}
                />
              ))}
            </fieldset>
          )}
        </>
      )}
    </ConfirmDialog>
  )
}

function SourceMissing({ texts, error, onChoose }: SourceMissingProps): React.JSX.Element {
  const t = useT()

  return (
    <div className="manager-missing">
      <p>{t(texts.notFound)}</p>
      <p className="muted">{t(texts.where)}</p>
      <button onClick={onChoose}>{t('managers.choose')}</button>
      {error && <p className="error">{error}</p>}
    </div>
  )
}

function statusKey(status: ManagerStatus, texts: ManagerTexts): MessageKey | null {
  switch (status) {
    case 'active':
      return texts.active
    case 'inactive':
      return texts.inactive
    case 'in-library':
      return 'managers.status.inLibrary'
    case 'unknown':
      return null
  }
}

function ManagerRow({ mod, texts, ticked, onToggle }: ManagerRowProps): React.JSX.Element {
  const t = useT()
  const inLibrary = mod.status === 'in-library'
  const key = statusKey(mod.status, texts)

  return (
    <label className={`manager-row ${mod.status}`} title={mod.path}>
      <input
        type="checkbox"
        checked={ticked && !inLibrary}
        disabled={inLibrary}
        onChange={(event) => onToggle(event.target.checked)}
      />
      <span className="manager-name">{mod.name}</span>
      <span className="manager-version">{mod.version}</span>
      <span
        className="manager-status"
        title={mod.libraryName ? t('import.duplicateOf', { name: mod.libraryName }) : undefined}
      >
        {key && t(key)}
      </span>
    </label>
  )
}
