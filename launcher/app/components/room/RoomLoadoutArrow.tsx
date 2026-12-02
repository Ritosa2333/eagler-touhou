import {Button} from '../../ui/controls';

export function RoomLoadoutArrow({id, previous, label, assetUrl, disabled, onClick}: {
  id: string; previous: boolean; label: string; assetUrl(path: string): string;
  disabled?: boolean; onClick(): void;
}) {
  return <Button variant="icon" id={id} type="button" aria-label={label} disabled={disabled} onClick={onClick}>
    <img className="room-icon" src={assetUrl(previous ? 'assets/room-caret-left.svg' : 'assets/room-caret-right.svg')} alt=""/>
  </Button>;
}
