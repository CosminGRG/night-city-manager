import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { ChevronDown, FolderOpen, Import } from 'lucide-react'
import type { ManagerId } from '@shared/types'
import { useT } from '@renderer/i18n/context'
import { MenuItem } from './MenuItem'
import './ImportFromMenu.css'

interface ImportFromMenuProps {
  onManager: (manager: ManagerId) => void
  onFolders: () => void
}

export function ImportFromMenu({ onManager, onFolders }: ImportFromMenuProps): React.JSX.Element {
  const t = useT()

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button className="import-from">
          {t('import.fromButton')}
          <ChevronDown size={14} aria-hidden="true" />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className="menu" align="start" sideOffset={4}>
          <MenuItem icon={Import} onSelect={() => onManager('vortex')}>
            {t('import.fromVortex')}
          </MenuItem>
          <MenuItem icon={Import} onSelect={() => onManager('mo2')}>
            {t('import.fromMo2')}
          </MenuItem>
          <DropdownMenu.Separator className="menu-separator" />
          <MenuItem icon={FolderOpen} onSelect={onFolders}>
            <span>
              {t('import.fromFolders')}
              <span className="menu-hint">{t('import.fromFoldersHint')}</span>
            </span>
          </MenuItem>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}
