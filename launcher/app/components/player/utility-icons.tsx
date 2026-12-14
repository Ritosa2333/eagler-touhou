import {CircleHelp, LogOut, Maximize, Minimize, RotateCw, Settings} from 'lucide-react';

const iconProps = {className: 'touch-utility-icon', 'aria-hidden': true, focusable: false, style: {fill: 'none'}} as const;

export function EnterFullscreenIcon() {return <Maximize {...iconProps}/>;}
export function FullscreenIcons() {
  return <><span className="fullscreen-enter-icon"><EnterFullscreenIcon/></span><span className="fullscreen-exit-icon"><Minimize {...iconProps}/></span></>;
}
export function PlayerExitIcon() {return <LogOut {...iconProps}/>;}
export function TouchHelpIcon() {return <CircleHelp {...iconProps}/>;}
export function OrientationIcon() {return <RotateCw {...iconProps}/>;}
export function PlayerSettingsIcon() {return <Settings {...iconProps}/>;}
