'use client';

import localFont from 'next/font/local';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createWishEngine, type WishEngine, type WishOptions } from './engine';
import styles from './birthday-wish.module.css';

// Fonts are bundled with the project (SIL Open Font License), so nothing is fetched at build time.
const instrumentSerif = localFont({
  src: [
    { path: '../../app/fonts/instrument-serif-latin-400-normal.woff2', weight: '400', style: 'normal' },
    { path: '../../app/fonts/instrument-serif-latin-400-italic.woff2', weight: '400', style: 'italic' },
  ],
  display: 'block',
  fallback: ['Georgia', 'serif'],
});
// An alternative for the name: Pinyon Script, the flowing script from the letter /
// night-to-dawn version. To use it, pass `pinyonScript.style.fontFamily` with
// `fontStyle: '400'` to createWishEngine below (Pinyon Script has no italic).
const pinyonScript = localFont({
  src: [{ path: '../../app/fonts/pinyon-script-latin-400-normal.woff2', weight: '400', style: 'normal' }],
  display: 'block',
  fallback: ['Snell Roundhand', 'cursive'],
});
const interTight = localFont({
  src: [
    { path: '../../app/fonts/inter-tight-latin-300-normal.woff2', weight: '300', style: 'normal' },
    { path: '../../app/fonts/inter-tight-latin-400-normal.woff2', weight: '400', style: 'normal' },
  ],
  display: 'swap',
  fallback: ['system-ui', 'sans-serif'],
});

export interface BirthdayWishProps {
  /** The name that appears in the middle of the screen. */
  name: string;
  /** Small line above the name. */
  greeting?: string;
  /** Line below the name. */
  message?: string;
  /** Taps before the name appears. */
  taps?: number;
  /** Colours of the swirls (hex). The first taps are always ivory. */
  palette?: string[];
  /** How the name appears. 'swirl' (default): a swirl sweeps across it, left to right. */
  reveal?: WishOptions['reveal'];
  /** Name colour: 'gold' foil with a passing shine (default) or warm ivory 'glow'. */
  nameStyle?: WishOptions['nameStyle'];
  /**
   * Prompts on the dark screen: `first` shows at the start; after a tap, if nothing happens
   * for `delay` ms, `again` shows the first time and `more` every time after that.
   */
  hints?: { first: string; again: string; more: string; delay?: number };
}

const DEFAULT_HINTS = {
  first: 'Click somewhere',
  again: 'Click around again',
  more: 'Click around again a few more times please',
  delay: 1000,
};

/** Splits text into word spans (used by the word-by-word fade of the other reveal styles). */
function Words({ text, delay, step }: { text: string; delay: number; step: number }) {
  return (
    <>
      {text.split(' ').map((w, i) => (
        <span key={i} style={{ transitionDelay: `${(delay + i * step).toFixed(2)}s` }}>
          {w}{' '}
        </span>
      ))}
    </>
  );
}

export default function BirthdayWish({
  name,
  greeting = 'Wish you a very happy birthday',
  message = 'May the year ahead bring you good news, new opportunities, and joy :)',
  taps = 7,
  palette,
  reveal = 'swirl',
  nameStyle = 'gold',
  hints,
}: BirthdayWishProps) {
  const H = { ...DEFAULT_HINTS, ...hints };
  const stageRef = useRef<HTMLDivElement>(null);
  const fxRef = useRef<HTMLCanvasElement>(null);
  const signRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<WishEngine | null>(null);
  const hintTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // The hint keeps its text while it fades out, so it never blinks away mid-fade.
  const [hint, setHint] = useState<{ text: string; on: boolean; center: boolean }>({ text: '', on: false, center: true });
  const reminders = useRef(0);
  const [revealed, setRevealed] = useState(false);
  const [showAgain, setShowAgain] = useState(false);
  const [box, setBox] = useState({ top: 0, bottom: 0 });
  const [reduce, setReduce] = useState(false);

  const hideHint = useCallback(() => {
    clearTimeout(hintTimer.current);
    setHint((h) => ({ ...h, on: false }));
  }, []);
  const queueHint = useCallback((text: string, after: number, center = false) => {
    clearTimeout(hintTimer.current);
    setHint((h) => ({ ...h, on: false }));
    hintTimer.current = setTimeout(() => setHint({ text, on: true, center }), after);
  }, []);

  useEffect(() => {
    const fx = fxRef.current, sign = signRef.current;
    if (!fx || !sign) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setReduce(reduced);

    const engine = createWishEngine(fx, sign, {
      name,
      taps,
      palette,
      reveal,
      nameStyle,
      // The font of the name in the middle. See the font declarations at the top.
      fontFamily: instrumentSerif.style.fontFamily,
      fontStyle: 'italic 400',
      reducedMotion: reduced,
      onTap: (n, total) => {
        if (n >= total) { hideHint(); return; }
        // Waiting a moment after a tap brings up a gentle nudge to keep going.
        queueHint(reminders.current++ === 0 ? H.again : H.more, H.delay);
      },
      onReveal: (b) => {
        setBox({ top: b.top, bottom: b.bottom });
        hideHint();
        setRevealed(true);
      },
    });
    engineRef.current = engine;

    const onResize = () => engine.resize();
    window.addEventListener('resize', onResize);
    reminders.current = 0;
    if (!reduced) queueHint(H.first, 600, true);

    return () => {
      window.removeEventListener('resize', onResize);
      clearTimeout(hintTimer.current);
      engine.destroy();
      engineRef.current = null;
    };
    // Recreate the engine only when the content changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, taps, reveal, nameStyle, queueHint, hideHint]);

  // "Light it again" appears once the message has had time to arrive.
  useEffect(() => {
    if (!revealed) return;
    const t = setTimeout(() => setShowAgain(true), reduce ? 0 : 6200);
    return () => clearTimeout(t);
  }, [revealed, reduce]);

  const tapAt = (x: number, y: number) => engineRef.current?.tap(x, y);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    const r = e.currentTarget.getBoundingClientRect();
    tapAt(e.clientX - r.left, e.clientY - r.top);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    const r = e.currentTarget.getBoundingClientRect();
    tapAt(r.width * (0.3 + Math.random() * 0.4), r.height * (0.3 + Math.random() * 0.4));
  };

  const again = () => {
    setRevealed(false);
    setShowAgain(false);
    engineRef.current?.reset();
    reminders.current = 0;
    if (!reduce) queueHint(H.first, 600, true);
    stageRef.current?.focus();
  };

  return (
    <div
      ref={stageRef}
      className={`${styles.stage} ${interTight.className}`}
      data-reveal={reveal}
      style={{ '--top': `${box.top}px`, '--bottom': `${box.bottom}px` } as React.CSSProperties}
      tabIndex={0}
      role="button"
      aria-label="Tap to light up a birthday wish"
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
    >
      <canvas ref={fxRef} className={styles.canvas} aria-hidden="true" />
      <canvas ref={signRef} className={`${styles.canvas} ${styles.sign}`} aria-hidden="true" />

      <p className={`${styles.greet} ${instrumentSerif.className} ${revealed ? styles.on : ''}`} aria-hidden="true">
        {revealed && <Words text={greeting} delay={reduce ? 0 : 0.5} step={0.12} />}
      </p>
      <p className={`${styles.msg} ${revealed ? styles.on : ''}`} aria-hidden="true">
        {revealed && <Words text={message} delay={reduce ? 0 : 1.4} step={0.07} />}
      </p>

      <p
        className={`${styles.hint} ${hint.center ? styles.hintCenter : ''} ${instrumentSerif.className} ${hint.on ? styles.show : ''}`}
        aria-hidden="true"
      >
        {hint.text}
      </p>

      <button type="button" className={`${styles.again} ${showAgain ? styles.show : ''}`} onClick={again}>
        Light it again
      </button>

      <p className={styles.sr} aria-live="polite">
        {revealed ? `${greeting}, ${name}. ${message}` : ''}
      </p>
    </div>
  );
}
