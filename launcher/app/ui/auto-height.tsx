import type {ReactNode} from 'react';
import './auto-height.css';

// Measure layout height, independent of a dialog's entrance transform.
function observeHeight(content: HTMLDivElement | null) {
  const clip = content?.parentElement;
  if (!content || !clip || typeof ResizeObserver === 'undefined') return;
  const resize = () => {clip.style.height = content.offsetHeight + 'px';};
  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(content);
  return () => observer.disconnect();
}

export function AutoHeight({className, children}: {className?: string; children: ReactNode}) {
  return <div className="ui-auto-height">
    <div ref={observeHeight} className={className}>{children}</div>
  </div>;
}
