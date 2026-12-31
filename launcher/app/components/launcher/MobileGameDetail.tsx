import {GameDetailChrome, type GameDetailProps} from './GameDetailChrome';
import './mobile-game-detail.css';

export function MobileGameDetail(props: GameDetailProps) {
  return <div className="mobile-game-pages">
    <div className="options-scroll mobile-game-view">
      <GameDetailChrome {...props} mobile/>
    </div>
  </div>;
}
