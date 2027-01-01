import {useEffect, useRef, useState, type CSSProperties} from 'react';
import {useLocale} from '../../i18n';
import {BookWorkNumber} from './BookWorkNumber';
import {bookArtwork} from './book-artwork';
import type {LibraryProduct} from './products';

type Paper = {tone: 'light' | 'dark'; average: string};
const papers = new Map<string, Paper>();

function samplePaper(image: HTMLImageElement): Paper | undefined {
  const url = image.currentSrc || image.src;
  const cached = papers.get(url);
  if (cached) return cached;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 32;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let red = 0, green = 0, blue = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      red += pixels[i];
      green += pixels[i + 1];
      blue += pixels[i + 2];
    }
    const count = pixels.length / 4;
    const lightness = (.2126 * red + .7152 * green + .0722 * blue) / count;
    const average = [red, green, blue].map(value => Math.round(value / count)).join(' ');
    const paper: Paper = {tone: lightness >= 120 ? 'light' : 'dark', average: `rgb(${average})`};
    papers.set(url, paper);
    return paper;
  } catch {
    // Canvas readback can be blocked for cross-origin artwork.
    return;
  }
}

export function BookRailGameIdentity({product, roomCount}: {product: LibraryProduct; roomCount?: number}) {
  const {t} = useLocale();
  const source = bookArtwork(product);
  const image = useRef<HTMLImageElement>(null);
  const [paper, setPaper] = useState<Paper>();
  useEffect(() => {
    const cover = image.current;
    // The cover may have finished loading before hydration.
    if (source && cover?.complete && cover.naturalWidth) setPaper(samplePaper(cover));
  }, [source]);

  return <span className="book-category-game-cover" data-paper={paper?.tone}
    style={paper && {'--bookmark-average':paper.average, '--bookmark-art':`url("${source}")`} as CSSProperties}>
    <span className="book-rail-thumb">
      <BookWorkNumber gameId={product.gameId} number={product.number}/>
      {source && <img ref={image} alt="" src={source} loading="lazy" decoding="async"
        onLoad={event => setPaper(samplePaper(event.currentTarget))} onError={() => setPaper(undefined)}/>}
    </span>
    <span className="book-category-game-identity">
      <span className="book-category-game-title" title={product.title}>{product.title}</span>
      {product.subtitle && <span className="book-category-game-subtitle" title={product.subtitle}>{product.subtitle}</span>}
    </span>
    {roomCount !== undefined && <span className="book-rail-room-count" aria-hidden="true"
      title={t('lobby.roomCount', {count: roomCount})}>{roomCount}</span>}
  </span>;
}
