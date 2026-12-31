import { ArrowLeft } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useLocale } from '../../i18n';
import { Button, ButtonBase } from '../../ui/button';
import { DialogClose, DialogTitle } from '../../ui/dialog';
import { Slider } from '../../ui/slider';
import { useSiteReducedMotion } from '../../ui/use-site-reduced-motion';
import { mountCase } from './jewel-display';
import { type Insert, printInsert } from './jewel-insert';

export function JewelViewer({image, detail, rendered}: {
  image: HTMLImageElement;
  detail: Insert;
  rendered: boolean;
}) {
  const {t} = useLocale();
  const [inside,setInside] = useState(false);
  const [print] = useState(() => printInsert(detail,image));
  const pages = useRef<HTMLSpanElement>(null);
  const live = rendered && print;
  useEffect(() => {
    if (pages.current && print && inside) pages.current.replaceChildren(print.booklet,print.disc);
  },[print,inside]);
  const next = inside ? t('library.case.cover') : t('library.case.inside');
  return <>
    <div className="jewel-heading">
      <DialogTitle><span>{detail.gameId}</span>{detail.title}</DialogTitle>
      <DialogClose render={<Button variant="ghost" size="lg"/>}>
        <ArrowLeft aria-hidden="true"/>{t('game.backToDetail')}
      </DialogClose>
    </div>
    {live ? <OpenCase image={image} print={live}/> : <>
      <div className="jewel-stage">
        <ButtonBase className="jewel-sheets" aria-label={next} onClick={() => setInside(!inside)}>
          {inside ? <span ref={pages}/> : <img src={image.src} alt={detail.title}/>}
        </ButtonBase>
      </div>
      <div className="jewel-actions">
        {print && <Button size="lg" onClick={() => setInside(!inside)}>{next}</Button>}
      </div>
    </>}
  </>;
}

function OpenCase({image,print}: {image: HTMLImageElement; print: NonNullable<ReturnType<typeof printInsert>>}) {
  const {t} = useLocale();
  const reduced = useSiteReducedMotion();
  const canvas = useRef<HTMLCanvasElement>(null);
  const target = useRef<HTMLButtonElement>(null);
  const [angle,setAngle] = useState(reduced ? 180 : 0);
  const [motion,setMotion] = useState<{from:number;to:number} | null>({from:angle,to:180});
  const [ready,setReady] = useState(false);
  const animation = useRef(0);
  const view = useRef<ReturnType<typeof mountCase> | null>(null);
  useEffect(() => {
    if (!canvas.current || !target.current) return;
    const mounted = mountCase({
      canvas:canvas.current, image, target:target.current, mode:'viewer', print, ready:setReady, angle:0
    });
    view.current = mounted;
    return () => {
      mounted.dispose();
      view.current = null;
    };
  },[image,print]);

  useEffect(() => {
    view.current?.setAngle(angle);
  },[angle]);

  useEffect(() => {
    if (!motion || !ready) return;
    const {from,to} = motion;
    if (reduced) {
      setAngle(to);
      return;
    }
    const start = performance.now();
    const duration = 840*Math.sqrt(Math.abs(to-from)/180);
    function advance(now: number) {
      const p = duration ? Math.max(0,Math.min(1,(now-start)/duration)) : 1;
      setAngle(Math.round(from+(to-from)*p*p*p*(p*(p*6-15)+10)));
      if (p < 1) animation.current = requestAnimationFrame(advance);
    }
    animation.current = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(animation.current);
  },[motion,ready,reduced]);

  const opened = (motion?.to ?? angle) > 90;
  const toggle = () => setMotion({from:angle,to:opened ? 0 : 180});
  const action = opened ? t('library.case.close') : t('library.case.open');
  return <>
    <div className="jewel-stage">
      <DialogClose className="jewel-outside" tabIndex={-1} aria-label={t('game.backToDetail')}/>
      <canvas ref={canvas} inert/>
      {!ready && <img className="jewel-waiting" src={image.src} alt={image.alt}/>}
      <ButtonBase ref={target} className="jewel-touch" aria-label={action} aria-expanded={opened} onClick={toggle}/>
    </div>
    <div className="jewel-actions">
      <span>{t('library.case.hint')}</span>
      <Button size="lg" onClick={toggle}>{action}</Button>
      <Slider min={0} max={180} aria-label={t('library.case.angle')} aria-valuetext={`${angle}°`} value={angle}
        onValueChange={value => {setMotion(null);setAngle(value);}}/>
      <output>{angle}°</output>
    </div>
  </>;
}
