import {mountFullTouch} from './full-touch.mjs';
import {mountLocalLaunchPanel} from './local-launch-panel.mjs';
import {configureLocalPlayerLaunch,localPlayerLaunch,writeLocalPlayerSettings} from './local-player-settings.mjs';
import {mountLocalPlayerTools} from './local-player-tools.mjs';
import {mountLocalBindings} from './local-input-bindings.mjs';

export const standalonePlayer={
  mountFullTouch,mountLocalLaunchPanel,configureLocalPlayerLaunch,
  localPlayerLaunch,writeLocalPlayerSettings,mountLocalPlayerTools,mountLocalBindings,
};
