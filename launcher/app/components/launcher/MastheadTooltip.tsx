import { Tooltip } from '@base-ui/react/tooltip';
import type { ReactElement } from 'react';
import { uiPortalHost } from '../../ui/portal';

export function MastheadTooltip({ label, children }: { label: string; children: ReactElement }) {
  return (
    <Tooltip.Root disableHoverablePopup>
      <Tooltip.Trigger render={children} />
      <Tooltip.Portal container={uiPortalHost()}>
        <Tooltip.Positioner className="ui-positioner" side="bottom" sideOffset={6} collisionPadding={8}>
          <Tooltip.Popup data-slot="tooltip-content" className="masthead-tooltip">
            {label}
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
