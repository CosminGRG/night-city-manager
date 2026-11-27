import * as AlertDialog from '@radix-ui/react-alert-dialog'
import type { ConflictChoice, DeployConflict } from '@shared/types'
import { useT } from '@renderer/i18n/context'
import './ConfirmDialog.css'
import './ConflictDialog.css'

interface ConflictDialogProps {
  conflict: DeployConflict
  onAnswer: (choice: ConflictChoice) => void
  onClose: () => void
}

export function ConflictDialog({
  conflict,
  onAnswer,
  onClose
}: ConflictDialogProps): React.JSX.Element {
  const t = useT()
  const { modName, owners } = conflict

  return (
    <AlertDialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="dialog-overlay" />
        <AlertDialog.Content className="dialog">
          <AlertDialog.Title className="dialog-title">
            {t('conflict.title', {
              count: owners.length,
              mod: modName,
              name: owners[0]?.name ?? ''
            })}
          </AlertDialog.Title>
          <AlertDialog.Description asChild>
            <div className="dialog-body">
              <p>{t('conflict.body')}</p>
              <ul className="conflict-owners">
                {owners.map((owner) => (
                  <li key={owner.id}>
                    <details>
                      <summary>
                        {owner.name}{' '}
                        <span className="muted">
                          {t('conflict.files', { count: owner.files.length })}
                        </span>
                      </summary>
                      <ul className="conflict-files">
                        {owner.files.map((file) => (
                          <li key={file}>{file}</li>
                        ))}
                      </ul>
                    </details>
                  </li>
                ))}
              </ul>
              <p className="muted">{t('conflict.hint')}</p>
            </div>
          </AlertDialog.Description>
          <div className="dialog-actions">
            <AlertDialog.Cancel asChild>
              <button>{t('common.cancel')}</button>
            </AlertDialog.Cancel>
            <AlertDialog.Action asChild>
              <button onClick={() => onAnswer('keep')}>{t('conflict.keep')}</button>
            </AlertDialog.Action>
            <AlertDialog.Action asChild>
              <button className="primary" onClick={() => onAnswer('replace')}>
                {t('conflict.replace')}
              </button>
            </AlertDialog.Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  )
}
