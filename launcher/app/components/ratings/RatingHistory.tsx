import {ArrowLeft} from 'lucide-react';
import {AnimatePresence, motion} from 'motion/react';
import {useEffect, useMemo, useState, type KeyboardEvent, type PointerEvent, type ReactNode} from 'react';
import {useLocale} from '../../i18n';
import type {CharacterRating, RatingPoint, RankPoint} from '../../models/ratings';
import {Button} from '../../ui/button';
import {ChoiceGroup, ChoiceItem} from '../../ui/choice-group';
import {useSiteReducedMotion} from '../../ui/use-site-reduced-motion';
import './rating-history.css';

const ratingEase = [0.2, 0, 0, 1] as const;
type ChartSeries = 'whr' | 'rank';

export function RatingHistory({id, labels, ratingHistory, rankHistory, previewRating, characterRating, showRank, onCloseCharacter, onSeriesChange, backInHeader}: {
  id:string; labels:{rank:string; rankHistory:string; ratingHistory:string; characterHistory:string};
  ratingHistory?: RatingPoint[]; rankHistory?: RankPoint[];
  previewRating?: number; characterRating?: CharacterRating & {name:string; portrait:ReactNode};
  showRank: boolean; onCloseCharacter(): void; onSeriesChange(series: ChartSeries): void; backInHeader: boolean;
}) {
  const {t, locale} = useLocale();
  const reduced = useSiteReducedMotion();
  const transition = {duration:reduced ? 0 : 0.24, ease:ratingEase};
  const numbers = new Intl.NumberFormat(locale);
  const rank = (showRank || !ratingHistory?.length) && !!rankHistory?.length;
  const ranks = useMemo(() => rankHistory?.map(point => ({at: point.at, rating: -point.rank})), [rankHistory]);
  const points = rank ? ranks : characterRating?.history ?? ratingHistory;
  const comparison = characterRating ? (rank ? characterRating.history : ratingHistory) : undefined;
  const overallRating = ratingHistory?.at(-1)?.rating ?? previewRating;
  const currentRank = rankHistory?.at(-1)?.rank;
  const characterName = characterRating?.name;
  const baseTitle = rank ? labels.rankHistory : labels.ratingHistory;
  const title = characterName && !rank ? `${characterName} | ${labels.characterHistory}` : baseTitle;
  const series = rank ? 'rank' : 'whr';
  const firstAt = points?.[0]?.at;
  const lastAt = points?.at(-1)?.at;
  const startAt = firstAt === undefined ? undefined : Math.min(firstAt, comparison?.[0]?.at ?? firstAt);
  const endAt = lastAt === undefined ? undefined : Math.max(lastAt, comparison?.at(-1)?.at ?? lastAt);
  const selectedHeader = characterRating && <motion.div key={characterRating.character} className="rating-history-comparison"
    initial={reduced ? false : {opacity:0, x:-8}} animate={{opacity:1, x:0}}
    exit={{opacity:0, x:-8, pointerEvents:'none'}} transition={transition}>
    {!backInHeader && <Button className="rating-history-comparison-back" variant="ghost" size="icon-sm" aria-label={t('action.back')}
      title={t('action.back')} onClick={onCloseCharacter}><ArrowLeft aria-hidden="true" /></Button>}
    <div className="rating-history-comparison-character">
      <span className="rating-history-portrait">{characterRating.portrait}</span>
      <span className="rating-history-comparison-name">{characterName}</span>
      <div className="rating-history-comparison-values">
        <strong>{numbers.format(characterRating.rating)}</strong>
        {characterRating.rank !== undefined && <span className="rating-history-comparison-rank" title={labels.rank}>
          #{numbers.format(characterRating.rank)}
        </span>}
      </div>
    </div>
  </motion.div>;

  return <figure className="rating-history" id={id}>
    <figcaption>
      <div className="rating-history-heading">
        {reduced ? selectedHeader : <AnimatePresence initial={false} mode="popLayout">{selectedHeader}</AnimatePresence>}
        <motion.div className="rating-history-current" layout={reduced ? false : 'position'} transition={transition}>
          {overallRating !== undefined && <div><span>WHR</span><strong>{numbers.format(overallRating)}</strong></div>}
          {currentRank !== undefined && <div><span>{labels.rank}</span><strong>#{numbers.format(currentRank)}</strong></div>}
        </motion.div>
      </div>
      {currentRank !== undefined && !!ratingHistory?.length &&
        <ChoiceGroup className="rating-history-series" type="single" value={series}
          aria-label={baseTitle} onValueChange={value => {
            if (value === 'whr' || value === 'rank') onSeriesChange(value);
          }}>
          <ChoiceItem value="whr">WHR</ChoiceItem>
          <ChoiceItem value="rank">{labels.rank}</ChoiceItem>
        </ChoiceGroup>}
    </figcaption>
    <div className="rating-history-chart-body">
      {points && startAt !== undefined && endAt !== undefined &&
        <RatingPlot points={points} comparison={comparison} character={characterRating?.character}
          startAt={startAt} endAt={endAt} rank={rank} title={title} reduced={reduced} />}
    </div>
  </figure>;
}

function ratingBounds(points: RatingPoint[]) {
  let low = points[0].rating;
  let high = low;
  let bestIndex = 0;
  for (const [index, point] of points.entries()) {
    low = Math.min(low, point.rating);
    if (point.rating >= high) {
      high = point.rating;
      bestIndex = index;
    }
  }
  return {low, high, bestIndex};
}

function ratingScale(min: number, max: number, tick: number) {
  const low = Math.floor(min / tick) * tick;
  const high = Math.max(low + tick, Math.ceil(max / tick) * tick);
  return (rating: number) => (high - rating) * 100 / (high - low);
}

function RatingPlot({points, comparison, character, startAt, endAt, rank, title, reduced}: {
  points: RatingPoint[]; comparison?: RatingPoint[]; character?: number; startAt: number; endAt: number;
  rank: boolean; title: string; reduced: boolean;
}) {
  const {locale} = useLocale();
  const [selected, setSelected] = useState<number | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Switching series clears the selected point while keeping existing lines mounted.
  useEffect(() => setSelected(null), [rank, character]);
  const numbers = new Intl.NumberFormat(locale);
  const dates = new Intl.DateTimeFormat(locale, {dateStyle: 'medium', timeZone: 'UTC'});
  const formatValue = (value: number) => rank ? '#' + numbers.format(-value) : numbers.format(value);
  const lastIndex = points.length - 1;
  const axisDates = new Intl.DateTimeFormat(locale, {
    month:'short', day:'numeric', timeZone:'UTC',
    year:new Date(startAt).getUTCFullYear() === new Date(endAt).getUTCFullYear() ? undefined : '2-digit',
  });
  const span = endAt - startAt;
  const index = selected == null ? lastIndex : Math.min(selected, lastIndex);
  const current = points[index];
  const plot = useMemo(() => {
    const {low, high, bestIndex} = ratingBounds(points);
    const other = comparison?.length ? ratingBounds(comparison) : undefined;
    const primaryScale = ratingScale(
      !rank && other ? Math.min(low, other.low) : low,
      !rank && other ? Math.max(high, other.high) : high,
      rank ? 1 : 50,
    );
    const comparisonScale = rank && other ? ratingScale(other.low, other.high, 50) : primaryScale;
    const coordinate = (point: RatingPoint, scale: (rating: number) => number) => ({
      x: span > 0 ? (point.at - startAt) * 100 / span : 100,
      y: scale(point.rating),
    });
    const coordinates = points.map(point => coordinate(point, primaryScale));
    const line = coordinates.flatMap(({x,y}, i) => rank && i > 0
      ? [`${x * 10},${coordinates[i - 1].y}`, `${x * 10},${y}`]
      : [`${x * 10},${y}`]).join(' ');
    const reference = comparison?.map(point => coordinate(point, comparisonScale)) ?? [];
    const referenceLine = reference.map(({x,y}) => `${x * 10},${y}`).join(' ');
    return {coordinates, line, bestIndex, reference, referenceLine};
  }, [points, comparison, rank, startAt, span]);
  const marker = plot.coordinates[index];
  const peak = plot.coordinates[plot.bestIndex];
  const comparingRank = rank && plot.reference.length > 0;
  const characterLine = character === undefined ? undefined : `character-${character}`;
  const primaryLine = {id:rank ? 'rank' : characterLine ?? 'whr', path:plot.line,
    size:points.length, muted:comparingRank};
  const referenceLine = {id:comparingRank ? characterLine : 'whr', path:plot.referenceLine,
    size:plot.reference.length, muted:!comparingRank};
  const lines = comparingRank ? [primaryLine, referenceLine] : [referenceLine, primaryLine];
  const paths = lines.filter(line => line.size > 1).map(line => {
    const isCharacter = line.id === characterLine;
    return <motion.polyline key={line.id} points={line.path} vectorEffect="non-scaling-stroke"
      data-muted={line.muted || undefined} data-rank-reference={line.id === 'rank' && line.muted || undefined}
      initial={reduced ? false : {opacity:0, ...(isCharacter && {pathLength:0.35})}}
      animate={{opacity:line.muted ? 0.5 : 1, ...(isCharacter && {pathLength:1})}} exit={{opacity:0}}
      transition={{duration:reduced ? 0 : 0.24, ease:ratingEase,
        pathLength:{duration:reduced ? 0 : 0.34, ease:ratingEase}}} />;
  });

  function selectAt(event: PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width) return;
    const at = startAt + (event.clientX - rect.left) / rect.width * span;
    let left = 0;
    let right = lastIndex;
    while (left < right) {
      const middle = Math.floor((left + right) / 2);
      if (at <= (points[middle].at + points[middle + 1].at) / 2) right = middle;
      else left = middle + 1;
    }
    setSelected(left);
  }

  function stepThrough(event: KeyboardEvent<HTMLDivElement>) {
    const targets: Record<string, number | undefined> = {
      ArrowLeft: index - 1, ArrowDown: index - 1,
      ArrowRight: index + 1, ArrowUp: index + 1,
      Home: 0, End: lastIndex,
    };
    const target = targets[event.key];
    if (target == null) return;
    event.preventDefault();
    setSelected(Math.max(0, Math.min(lastIndex, target)));
  }

  return <>
      <div className="rating-history-plot" role="slider" tabIndex={0} data-rank-comparison={comparingRank || undefined}
        aria-label={title} aria-valuemin={1} aria-valuemax={points.length}
        aria-valuenow={index + 1} aria-valuetext={`${dates.format(current.at)} | ${formatValue(current.rating)}`}
        onPointerDown={selectAt} onPointerMove={selectAt}
        onPointerLeave={event => {if (event.pointerType === 'mouse') setSelected(null);}}
        onBlur={() => setSelected(null)}
        onKeyDown={event => {
          if (event.key === 'Escape') setSelected(null);
          else stepThrough(event);
        }}>
        <svg aria-hidden="true" viewBox="0 0 1000 100" preserveAspectRatio="none">
          {reduced ? paths : <AnimatePresence initial={false}>{paths}</AnimatePresence>}
        </svg>
        {plot.reference.length === 1 && <span className="rating-history-reference-point" data-muted={!comparingRank || undefined} aria-hidden="true"
          key={comparingRank ? characterLine : 'whr'} data-character-point={comparingRank || undefined}
          style={{left:`${plot.reference[0].x}%`, top:`${plot.reference[0].y}%`}} />}
        <span className="rating-history-guide" data-visible={selected !== null || undefined} style={{left: `${marker.x}%`}} />
        <span className="rating-history-tooltip" data-visible={selected !== null || undefined} aria-hidden="true"
          data-below={marker.y < 40 || undefined}
          style={{left:`${marker.x}%`, top:`${marker.y}%`, translate:`-${marker.x}% var(--profile-rating-tip-offset)`}}>
          <strong>{formatValue(current.rating)}</strong>
          <time dateTime={new Date(current.at).toISOString()}>{axisDates.format(current.at)}</time>
        </span>
        <span className="rating-history-peak-guide" aria-hidden="true" style={{top: `${peak.y}%`}} />
        <span className="rating-history-peak" aria-hidden="true" key={primaryLine.id}
          data-character-point={!!characterLine && !rank && points.length === 1 || undefined}
          style={{left: `${peak.x}%`, top: `${peak.y}%`}} />
        <span className="rating-history-point" data-at-peak={index === plot.bestIndex || undefined}
          style={{left: `${marker.x}%`, top: `${marker.y}%`}} />
      </div>
      <div className="rating-history-dates" aria-hidden="true">
        {span > 0 && <time dateTime={new Date(startAt).toISOString()}>{axisDates.format(startAt)}</time>}
        <time dateTime={new Date(endAt).toISOString()}>{axisDates.format(endAt)}</time>
      </div>
  </>;
}

