import {useLayoutEffect, useRef} from 'react';
import {GameDetailChrome, type GameDetailProps} from './GameDetailChrome';
import './book-game-detail.css';

export function BookGameDetail({active, ...props}: GameDetailProps & {active: boolean}) {
  const article = useRef<HTMLElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Reset focus and scroll when a different work replaces the active detail in place.
  useLayoutEffect(() => {
    const container = article.current;
    if (!active || !container) return;
    if (!container.contains(document.activeElement)) {
      container.querySelector<HTMLElement>('#gameTitle')?.focus({preventScroll: true});
    }
    const top = parseFloat(getComputedStyle(container).scrollMarginTop);
    if (container.getBoundingClientRect().top < top) container.scrollIntoView({block: 'start'});
  }, [active, props.product.id]);

  return <article ref={article} className="book-game-detail" data-game-detail={props.product.id}
    aria-labelledby="gameTitle" inert={!active}>
    <GameDetailChrome {...props}/>
  </article>;
}
