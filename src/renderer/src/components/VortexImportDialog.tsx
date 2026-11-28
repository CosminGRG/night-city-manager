import { useEffect, useState } from 'react'
import { TriangleAlert } from 'lucide-react'
import type { Result, VortexArchive, VortexScan, VortexStatus } from '@shared/types'
import type { MessageKey } from '@shared/i18n/en'
import { useT } from '@renderer/i18n/context'
import { toggleItems } from '@renderer/leftoversView'
import { defaultTicked, pathsToImport } from '@renderer/vortexView'
import { ConfirmDialog } from './ConfirmDialog'
import './VortexImportDialog.css'

const STATUS_KEYS: Record<VortexStatus, MessageKey | null> = {
  installed: 'vortex.status.installed',
  'not-installed': 'vortex.status.notInstalled',
  unknown: null,
  'in-library': 'vortex.status.inLibrary'
}

interface VortexImportDialogProps {
  onImport: (paths: string[]) => void
  onClose: () => void
}

interface DownloadsMissingProps {
  error: string | null
  onChoose: () => void
}

interface VortexRowProps {
  archive: VortexArchive
  ticked: boolean
  onToggle: (on: boolean) => void
}

export function VortexImportDialog({
  onImport,
  onClose
}: VortexImportDialogProps): React.JSX.Element {
  const [scan, setScan] = useState<Result<VortexScan> | null>(null)
  const [ticked, setTicked] = useState<Set<string> | undefined>(undefined)
  const [pickError, setPickError] = useState<string | null>(null)
  const t = useT()

  useEffect(() => {
    window.api.scanVortex().then(setScan)
  }, [])

  const archives = scan?.ok ? scan.value.archives : []
  const shown = ticked ?? defaultTicked(archives)
  const paths = pathsToImport(archives, shown)

  async function chooseFolder(): Promise<void> {
    const result = await window.api.pickVortexDownloads()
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
      title={t('vortex.title')}
      confirmLabel={t('vortex.import', { count: paths.length })}
      tone="primary"
      confirmDisabled={paths.length === 0}
      onConfirm={() => onImport(paths)}
      onClose={onClose}
    >
      {scan === null && <p className="muted">{t('vortex.loading')}</p>}
      {scan?.ok === false && <p className="error">{scan.error}</p>}
      {scan?.ok && (
        <>
          <p>{t('vortex.intro')}</p>
          {scan.value.deployed && (
            <p className="with-icon vortex-deployed">
              <TriangleAlert size={16} aria-hidden="true" />
              {t('vortex.deployed')}
            </p>
          )}
          {scan.value.downloads !== null && scan.value.staging === null && (
            <p className="muted vortex-note">{t('vortex.noStaging')}</p>
          )}
          {scan.value.downloads === null ? (
            <DownloadsMissing error={pickError} onChoose={chooseFolder} />
          ) : archives.length === 0 ? (
            <p className="muted vortex-note">{t('vortex.empty')}</p>
          ) : (
            <fieldset className="vortex-list">
              <legend className="sr-only">{t('vortex.legend')}</legend>
              {archives.map((archive) => (
                <VortexRow
                  key={archive.path}
                  archive={archive}
                  ticked={shown.has(archive.path)}
                  onToggle={(on) => setTicked(toggleItems(shown, [archive.path], on))}
                />
              ))}
            </fieldset>
          )}
        </>
      )}
    </ConfirmDialog>
  )
}

function DownloadsMissing({ error, onChoose }: DownloadsMissingProps): React.JSX.Element {
  const t = useT()

  return (
    <div className="vortex-missing">
      <p>{t('vortex.notFound')}</p>
      <p className="muted">{t('vortex.where')}</p>
      <button onClick={onChoose}>{t('vortex.choose')}</button>
      {error && <p className="error">{error}</p>}
    </div>
  )
}

function VortexRow({ archive, ticked, onToggle }: VortexRowProps): React.JSX.Element {
  const t = useT()
  const inLibrary = archive.status === 'in-library'
  const statusKey = STATUS_KEYS[archive.status]

  return (
    <label className={`vortex-row ${archive.status}`} title={archive.path}>
      <input
        type="checkbox"
        checked={ticked && !inLibrary}
        disabled={inLibrary}
        onChange={(event) => onToggle(event.target.checked)}
      />
      <span className="vortex-name">{archive.name}</span>
      <span className="vortex-version">{archive.version}</span>
      <span
        className="vortex-status"
        title={
          archive.libraryName ? t('import.duplicateOf', { name: archive.libraryName }) : undefined
        }
      >
        {statusKey && t(statusKey)}
      </span>
    </label>
  )
}
