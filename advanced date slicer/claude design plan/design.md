# Date Range Slicer — Handoff for Claude Code



A self-contained, fully accessible date range slider with synchronized **dark** and **light** modes. Drop into any React app.



---



## 1. Design plan



### Concept

Two-thumb range slider on a tick-marked track. The active range is a glowing blue fill. Thumbs are gradient-filled pills with a tinted ring + outer halo — same visual language as the existing status toggle.



### Theme strategy

**Both modes share structure** (track height, tick rhythm, thumb size, hit area, animation). Only color tokens differ. Drive both from a single token object so adding a future theme is one diff.



```ts

type Theme = {

  shellBg, shellBorder, shellInsetHi, shellOuterShadow,

  trackBg, trackInset,

  fillGradient, fillGlow,

  thumbBg, thumbShadow, thumbShadowFocus,

  textOn, textActive, textDim, textMuted,

  tickMinor, tickMajor,

  tooltipBg, tooltipBorder, tooltipShadow,

};

```



### Dark mode (the "lit object on black" feel)

- Shell: near-black gradient `#0e1219 → #050709`, hairline border `#1a1f29`

- Track: deeper black `#05070b` with inner shadow

- Fill: blue-white gradient with `0 0 14px rgba(80,140,255,.55)` halo

- Thumb: dark blue gradient `#1a2540 → #0c1426` with 1px blue ring + 18px halo



### Light mode (the "lit object on paper" feel)

The naive port (white track + pale-blue thumb) washes out. Fix: keep saturation, drop value.

- Shell: pure white with hairline `rgba(15,20,40,.06)` and a soft drop shadow

- Track: tinted blue-grey `#eef2fb → #e3eaf7` (track does the contrast lift)

- Fill: saturated blue gradient `#5a7dff → #3a5fe6` with the same halo (works on light bg)

- Thumb: pure white pill with a 1.5px **blue** ring + soft blue-tinted drop shadow



This inversion keeps the "selection is the lit element" metaphor without fake gradients.



### Interaction (identical in both modes)

- Pointer drag on either thumb (capture-based — never loses drag if cursor leaves)

- Click anywhere on track → nearer handle jumps there & continues the drag

- Thumbs swap roles automatically when dragged past each other

- Keyboard: ←/→ = 1 day, Shift+←/→ = 7 days, Home/End = bounds

- Live tooltip above the active thumb on hover/focus/drag

- `role="slider"` + `aria-valuemin/max/now/text` on each thumb



### File structure for Claude Code

```

src/

  components/

    DateRangeSlicer/

      DateRangeSlicer.tsx       # the component

      themes.ts                 # dark + light token objects

      formatDay.ts              # tiny date helper

      index.ts

      DateRangeSlicer.test.tsx  # optional

  hooks/

    useTheme.ts                 # however your app already does themes

```



### Integration steps

1. Drop `DateRangeSlicer/` into your components folder.

2. Wire `theme` prop to your existing theme context (`'dark' | 'light'`).

3. The component is uncontrolled by default (`initial`) but accepts a controlled `value` + `onChange` pair — see Props.

4. If your app uses CSS-vars or styled-components, replace inline `style` with your styling solution; the token object stays the same.



### Props

```ts

type DateRangeSlicerProps = {

  theme?: 'dark' | 'light';        // default: 'dark'

  monthLabel?: string;             // header subtitle, e.g. "JANUARY 2026"

  daysInMonth?: number;            // default 31

  min?: number;                    // default 1

  initial?: [number, number];      // uncontrolled default

  value?: [number, number];        // controlled

  onChange?: (range: [number, number]) => void;

  tickEvery?: number;              // default 1

  majorTickEvery?: number;         // default 5

  className?: string;

  ariaLabel?: string;

};

```



### Things to keep in mind

- **Don't break the swap logic.** When `range[0] > range[1]` mid-drag, swap which thumb is being controlled — don't just `sort()` and detach the pointer.

- **Use `setPointerCapture`**, not `mousedown/mousemove/mouseup` on `window`. Cleaner unmount.

- **Tabular numerals** on every numeric readout (`fontVariantNumeric: 'tabular-nums'`) so the count doesn't jitter.

- **Hit area ≥ 44px** even though the thumb visual is 26px — wrap with invisible padding for touch.

- **Reduced-motion**: respect `prefers-reduced-motion` by zeroing transitions.

- **Light-mode glow**: keep it, but reduce opacity to `.35` — full strength looks neon on white.



---



## 2. Full implementation



### `src/components/DateRangeSlicer/themes.ts`



```ts

export type Theme = {

  shellBg: string;

  shellBorder: string;

  shellInsetHi: string;

  shellOuterShadow: string;

  trackBg: string;

  trackInset: string;

  fillGradient: string;

  fillGlow: string;

  thumbBg: string;

  thumbShadow: string;

  thumbShadowFocus: string;

  textOn: string;

  textActive: string;

  textDim: string;

  textMuted: string;

  tickMinor: string;

  tickMajor: string;

  tooltipBg: string;

  tooltipBorder: string;

  tooltipShadow: string;

  cursorTrack: string;

};



export const darkTheme: Theme = {

  shellBg: 'linear-gradient(180deg, #0e1219 0%, #050709 100%)',

  shellBorder: '1px solid #1a1f29',

  shellInsetHi: 'inset 0 1px 0 rgba(255,255,255,.04)',

  shellOuterShadow: '0 24px 60px rgba(0,0,0,.5), 0 2px 0 rgba(255,255,255,.02)',



  trackBg: '#05070b',

  trackInset: 'inset 0 1px 2px rgba(0,0,0,.7), inset 0 0 0 1px rgba(255,255,255,.03)',



  fillGradient:

    'linear-gradient(90deg, rgba(80,140,255,.6) 0%, rgba(140,180,255,.95) 50%, rgba(80,140,255,.6) 100%)',

  fillGlow: '0 0 14px rgba(80,140,255,.55), 0 0 2px rgba(140,180,255,.9)',



  thumbBg: 'linear-gradient(180deg, #1a2540 0%, #0c1426 100%)',

  thumbShadow:

    '0 0 0 1px rgba(120,170,255,.55), 0 0 18px rgba(80,140,255,.5), inset 0 1px 0 rgba(160,200,255,.22)',

  thumbShadowFocus:

    '0 0 0 1.5px rgba(160,200,255,.95), 0 0 26px rgba(80,140,255,.75), inset 0 1px 0 rgba(180,210,255,.3)',



  textOn: '#eaf1ff',

  textActive: '#ffffff',

  textDim: 'rgba(190,200,220,.55)',

  textMuted: 'rgba(160,180,220,.4)',



  tickMinor: 'rgba(160,180,220,.16)',

  tickMajor: 'rgba(190,210,255,.42)',



  tooltipBg: '#0c1220',

  tooltipBorder: 'rgba(120,170,255,.35)',

  tooltipShadow: '0 4px 14px rgba(0,0,0,.6), 0 0 12px rgba(80,140,255,.25)',



  cursorTrack: 'pointer',

};



export const lightTheme: Theme = {

  shellBg: '#ffffff',

  shellBorder: '1px solid rgba(15,20,40,.08)',

  shellInsetHi: 'inset 0 1px 0 rgba(255,255,255,.6)',

  shellOuterShadow: '0 1px 2px rgba(15,20,40,.04), 0 12px 32px rgba(15,20,40,.06)',



  trackBg: 'linear-gradient(180deg, #eef2fb 0%, #e3eaf7 100%)',

  trackInset:

    'inset 0 1px 2px rgba(60,90,160,.10), inset 0 0 0 1px rgba(60,90,160,.08)',



  fillGradient:

    'linear-gradient(90deg, #5a7dff 0%, #3a5fe6 50%, #5a7dff 100%)',

  fillGlow: '0 0 14px rgba(58,95,230,.35), 0 0 2px rgba(58,95,230,.6)',



  thumbBg: '#ffffff',

  thumbShadow:

    '0 0 0 1.5px #4a6fe0, 0 4px 12px rgba(50,80,180,.22), 0 1px 2px rgba(50,80,180,.12)',

  thumbShadowFocus:

    '0 0 0 2px #3a5fe6, 0 0 0 5px rgba(58,95,230,.18), 0 6px 16px rgba(50,80,180,.28)',



  textOn: '#1a1f2e',

  textActive: '#0d1330',

  textDim: 'rgba(60,70,95,.7)',

  textMuted: 'rgba(60,70,95,.5)',



  tickMinor: 'rgba(60,70,95,.18)',

  tickMajor: 'rgba(40,60,140,.55)',



  tooltipBg: '#0d1330',

  tooltipBorder: 'rgba(58,95,230,.6)',

  tooltipShadow: '0 6px 16px rgba(15,20,40,.18), 0 0 0 1px rgba(15,20,40,.04)',



  cursorTrack: 'pointer',

};



export const themes = { dark: darkTheme, light: lightTheme };

```



### `src/components/DateRangeSlicer/formatDay.ts`



```ts

const MONTH_ABBR: Record<string, string> = {

  january: 'JAN', february: 'FEB', march: 'MAR', april: 'APR',

  may: 'MAY', june: 'JUN', july: 'JUL', august: 'AUG',

  september: 'SEP', october: 'OCT', november: 'NOV', december: 'DEC',

};



export function formatDay(idx: number, monthLabel: string): string {

  const first = monthLabel.split(/\s+/)[0].toLowerCase();

  const ab = MONTH_ABBR[first];

  if (ab) return `${ab} ${String(idx).padStart(2, '0')}`;

  return `DAY ${String(idx).padStart(2, '0')}`;

}

```



### `src/components/DateRangeSlicer/DateRangeSlicer.tsx`



```tsx

import React from 'react';

import { themes, Theme } from './themes';

import { formatDay } from './formatDay';



const FONT = 'Inter, system-ui, sans-serif';

const MONO = '"JetBrains Mono", ui-monospace, monospace';



export type DateRangeSlicerProps = {

  theme?: 'dark' | 'light';

  monthLabel?: string;

  daysInMonth?: number;

  min?: number;

  initial?: [number, number];

  value?: [number, number];

  onChange?: (range: [number, number]) => void;

  tickEvery?: number;

  majorTickEvery?: number;

  className?: string;

  ariaLabel?: string;

};



export function DateRangeSlicer({

  theme = 'dark',

  monthLabel = 'JANUARY 2026',

  daysInMonth = 31,

  min = 1,

  initial = [12, 22],

  value,

  onChange,

  tickEvery = 1,

  majorTickEvery = 5,

  className,

  ariaLabel = 'Date range',

}: DateRangeSlicerProps) {

  const T: Theme = themes[theme];

  const max = daysInMonth;



  const isControlled = Array.isArray(value);

  const [internal, setInternal] = React.useState<[number, number]>(initial);

  const range = isControlled ? value! : internal;



  const setRange = (

    updater: ((cur: [number, number]) => [number, number]) | [number, number],

  ) => {

    const next =

      typeof updater === 'function'

        ? (updater as (c: [number, number]) => [number, number])(range)

        : updater;

    if (!isControlled) setInternal(next);

    onChange?.(next);

  };



  const [focused, setFocused] = React.useState<number | null>(null);

  const [hovered, setHovered] = React.useState<number | null>(null);

  const [dragging, setDragging] = React.useState<number | null>(null);



  const trackRef = React.useRef<HTMLDivElement>(null);

  const dragRef = React.useRef<{ idx: number | null; pointerId: number | null }>({

    idx: null,

    pointerId: null,

  });



  const span = Math.abs(range[1] - range[0]) + 1;

  const pct = (n: number) => ((n - min) / (max - min)) * 100;



  const valueFromClientX = (clientX: number) => {

    const r = trackRef.current!.getBoundingClientRect();

    const ratio = Math.min(1, Math.max(0, (clientX - r.left) / r.width));

    return Math.round(min + ratio * (max - min));

  };



  const startDrag = (idx: number, e: React.PointerEvent) => {

    dragRef.current = { idx, pointerId: e.pointerId };

    setDragging(idx);

    (e.target as Element).setPointerCapture?.(e.pointerId);

    e.stopPropagation();

  };



  const onTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {

    const v = valueFromClientX(e.clientX);

    setRange((cur) => {

      const idx = Math.abs(v - cur[0]) <= Math.abs(v - cur[1]) ? 0 : 1;

      const next: [number, number] = [...cur] as [number, number];

      next[idx] = v;

      if (next[0] > next[1]) next.sort((a, b) => a - b);

      dragRef.current = { idx: next.indexOf(v), pointerId: e.pointerId };

      setDragging(dragRef.current.idx);

      (e.target as Element).setPointerCapture?.(e.pointerId);

      return next;

    });

  };



  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {

    if (dragRef.current.idx == null) return;

    const v = valueFromClientX(e.clientX);

    setRange((cur) => {

      const next: [number, number] = [...cur] as [number, number];

      next[dragRef.current.idx!] = v;

      if (next[0] > next[1]) {

        const swap = dragRef.current.idx === 0 ? 1 : 0;

        dragRef.current.idx = swap;

        setDragging(swap);

        next.sort((a, b) => a - b);

      }

      return next;

    });

  };



  const endDrag = () => {

    dragRef.current = { idx: null, pointerId: null };

    setDragging(null);

  };



  const onThumbKey = (idx: number, e: React.KeyboardEvent) => {

    let delta = 0;

    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') delta = -1;

    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') delta = 1;

    if (delta && e.shiftKey) delta *= 7;



    if (delta) {

      e.preventDefault();

      setRange((cur) => {

        const next: [number, number] = [...cur] as [number, number];

        next[idx] = Math.max(min, Math.min(max, next[idx] + delta));

        if (next[0] > next[1]) next.sort((a, b) => a - b);

        return next;

      });

      return;

    }

    if (e.key === 'Home') {

      e.preventDefault();

      setRange((cur) => {

        const next: [number, number] = [...cur] as [number, number];

        next[idx] = min;

        return next.sort((a, b) => a - b) as [number, number];

      });

    }

    if (e.key === 'End') {

      e.preventDefault();

      setRange((cur) => {

        const next: [number, number] = [...cur] as [number, number];

        next[idx] = max;

        return next.sort((a, b) => a - b) as [number, number];

      });

    }

  };



  const ticks: { v: number; isMajor: boolean }[] = [];

  for (let v = min; v <= max; v += tickEvery) {

    ticks.push({ v, isMajor: (v - min) % majorTickEvery === 0 });

  }



  return (

    <div

      className={className}

      aria-label={ariaLabel}

      style={{

        width: '100%',

        padding: '26px 32px 30px',

        borderRadius: 24,

        background: T.shellBg,

        border: T.shellBorder,

        boxShadow: `${T.shellInsetHi}, ${T.shellOuterShadow}`,

        fontFamily: FONT,

      }}

    >

      <div

        style={{

          display: 'flex',

          alignItems: 'baseline',

          justifyContent: 'space-between',

          marginBottom: 22,

          gap: 16,

          flexWrap: 'wrap',

        }}

      >

        <div style={{ display: 'inline-flex', alignItems: 'baseline', gap: 14 }}>

          <span

            style={{

              fontFamily: MONO, fontSize: 11, letterSpacing: '0.18em',

              color: T.textDim, fontWeight: 500,

            }}

          >

            RANGE

          </span>

          <span

            style={{

              fontFamily: MONO, fontSize: 11, letterSpacing: '0.16em',

              color: T.textMuted,

            }}

          >

            · {monthLabel}

          </span>

        </div>

        <div

          style={{

            fontFamily: MONO, fontSize: 13, fontWeight: 500,

            color: T.textOn, fontVariantNumeric: 'tabular-nums',

            letterSpacing: '0.04em',

          }}

        >

          <span style={{ color: T.textActive }}>{formatDay(range[0], monthLabel)}</span>

          <span style={{ color: T.textMuted, padding: '0 10px' }}>→</span>

          <span style={{ color: T.textActive }}>{formatDay(range[1], monthLabel)}</span>

          <span style={{ color: T.textDim, marginLeft: 14 }}>· {span}D</span>

        </div>

      </div>



      <div

        ref={trackRef}

        onPointerDown={onTrackPointerDown}

        onPointerMove={onPointerMove}

        onPointerUp={endDrag}

        onPointerCancel={endDrag}

        style={{

          position: 'relative',

          height: 44,

          touchAction: 'none',

          cursor: T.cursorTrack,

          padding: '0 14px',

        }}

      >

        <div

          aria-hidden

          style={{

            position: 'absolute',

            left: 14, right: 14,

            top: '50%', height: 6,

            transform: 'translateY(-50%)',

            background: T.trackBg,

            borderRadius: 999,

            boxShadow: T.trackInset,

          }}

        />



        <div aria-hidden style={{ position: 'absolute', left: 14, right: 14, top: 0, bottom: 0 }}>

          {ticks.map(({ v, isMajor }) => (

            <div

              key={v}

              style={{

                position: 'absolute',

                left: `${pct(v)}%`,

                top: '50%',

                width: 1,

                height: isMajor ? 14 : 7,

                transform: 'translate(-50%, -50%)',

                background: isMajor ? T.tickMajor : T.tickMinor,

                borderRadius: 1,

              }}

            />

          ))}

        </div>



        <div

          aria-hidden

          style={{

            position: 'absolute',

            left: `calc(14px + (100% - 28px) * ${pct(range[0]) / 100})`,

            width: `calc((100% - 28px) * ${(pct(range[1]) - pct(range[0])) / 100})`,

            top: '50%', height: 6,

            transform: 'translateY(-50%)',

            background: T.fillGradient,

            borderRadius: 999,

            boxShadow: T.fillGlow,

            pointerEvents: 'none',

          }}

        />



        {range.map((val, i) => {

          const isFocus = focused === i;

          const isHover = hovered === i;

          const isDrag = dragging === i;

          const big = isFocus || isHover || isDrag;

          return (

            <div

              key={i}

              role="slider"

              aria-valuemin={min}

              aria-valuemax={max}

              aria-valuenow={val}

              aria-valuetext={formatDay(val, monthLabel)}

              tabIndex={0}

              onPointerDown={(e) => startDrag(i, e)}

              onFocus={() => setFocused(i)}

              onBlur={() => setFocused(null)}

              onMouseEnter={() => setHovered(i)}

              onMouseLeave={() => setHovered(null)}

              onKeyDown={(e) => onThumbKey(i, e)}

              style={{

                position: 'absolute',

                top: '50%',

                left: `calc(14px + (100% - 28px) * ${pct(val) / 100})`,

                transform: `translate(-50%, -50%) scale(${big ? 1.08 : 1})`,

                width: 26, height: 26,

                borderRadius: '50%',

                background: T.thumbBg,

                boxShadow: isFocus ? T.thumbShadowFocus : T.thumbShadow,

                cursor: isDrag ? 'grabbing' : 'grab',

                outline: 'none',

                touchAction: 'none',

                transition: 'transform 160ms ease, box-shadow 200ms ease',

              }}

            >

              <div

                aria-hidden

                style={{

                  position: 'absolute',

                  bottom: 'calc(100% + 10px)',

                  left: '50%',

                  transform: `translateX(-50%) translateY(${big ? 0 : 4}px)`,

                  opacity: big ? 1 : 0,

                  pointerEvents: 'none',

                  transition: 'opacity 160ms ease, transform 160ms ease',

                  background: T.tooltipBg,

                  border: `1px solid ${T.tooltipBorder}`,

                  boxShadow: T.tooltipShadow,

                  borderRadius: 8,

                  padding: '5px 9px',

                  fontFamily: MONO,

                  fontSize: 11,

                  letterSpacing: '0.06em',

                  color: '#eaf1ff',

                  whiteSpace: 'nowrap',

                  fontVariantNumeric: 'tabular-nums',

                }}

              >

                {formatDay(val, monthLabel)}

                <div

                  style={{

                    position: 'absolute',

                    bottom: -4, left: '50%',

                    transform: 'translateX(-50%) rotate(45deg)',

                    width: 6, height: 6,

                    background: T.tooltipBg,

                    borderRight: `1px solid ${T.tooltipBorder}`,

                    borderBottom: `1px solid ${T.tooltipBorder}`,

                  }}

                />

              </div>

            </div>

          );

        })}

      </div>



      <div

        style={{

          display: 'flex',

          justifyContent: 'space-between',

          marginTop: 14,

          padding: '0 14px',

          fontFamily: MONO,

          fontSize: 10,

          letterSpacing: '0.16em',

          color: T.textMuted,

          fontVariantNumeric: 'tabular-nums',

        }}

      >

        <span>{formatDay(min, monthLabel)}</span>

        <span>{formatDay(Math.round((min + max) / 2), monthLabel)}</span>

        <span>{formatDay(max, monthLabel)}</span>

      </div>

    </div>

  );

}

```



### `src/components/DateRangeSlicer/index.ts`



```ts

export { DateRangeSlicer } from './DateRangeSlicer';

export type { DateRangeSlicerProps } from './DateRangeSlicer';

export { darkTheme, lightTheme } from './themes';

```



### Usage



```tsx

import { DateRangeSlicer } from '@/components/DateRangeSlicer';

import { useTheme } from '@/hooks/useTheme';



export function FilterBar() {

  const { theme } = useTheme(); // 'dark' | 'light'

  const [range, setRange] = React.useState<[number, number]>([12, 22]);



  return (

    <DateRangeSlicer

      theme={theme}

      monthLabel="JANUARY 2026"

      daysInMonth={31}

      value={range}

      onChange={setRange}

    />

  );

}

```



---



## 3. Things Claude Code should add on top



These are intentionally NOT in the base file — they're app-specific:



1. **Real Date objects.** Replace `daysInMonth: number` with a `Date` range API. Map `Date → dayIndex` at the boundary, keep the slider numeric internally.

2. **`prefers-reduced-motion`.** Wrap transitions in a `motionSafe` helper that returns `'none'` when reduced motion is set.

3. **Theme detection.** Wire to your existing theme context — don't introduce a new one.

4. **Snap-to-week.** Optional `snap?: 'day' | 'week'` prop that rounds drag values.

5. **Mobile sheet.** On narrow viewports, consider rendering a calendar picker fallback below 480px — drag is fiddly on small screens.

6. **Tests.** Cover: drag past the other handle (swap), keyboard arrow + shift, click-to-jump, controlled mode, theme switching.

