<!--
  Strategy equity against holding SOL, one USD axis, with legend, end labels,
  crosshair + tooltip, and a table view.
  Navigation (the price axis refits to what is on screen):
  - toolbar: ← → scroll, + − zoom, fit;
  - keys on the focused chart: ← → scroll, + − zoom, 0 fits;
  - touchpad: pinch zooms around the pointer, a sideways swipe scrolls
    (an ordinary vertical scroll still scrolls the page);
  - mouse: click zooms in at the pointer, right-click zooms out, drag scrolls.
  Buy/sell markers are buttons: clicking one calls `onmark` with its trades.
  Colors: reference categorical slots 1 (blue) and 2 (orange), validated for
  light and dark surfaces.
-->
<script lang="ts">
  import { Button } from '@legitminh/keyflow';
  import { money } from '../format';

  type Mark = { x: string; side: 'buy' | 'sell'; id?: number };
  let { points, label = 'Equity against holding SOL', a = 'This strategy', b = 'Hold SOL', marks = [], onmark }:
    { points: { x: string; a: number; b: number }[]; label?: string; a?: string; b?: string;
      /** Trades to mark on the `a` line, placed on the point whose day (UTC) they fall on. */
      marks?: Mark[];
      /** A marker was clicked: the ids of its trades (in `marks` order), its side and day. */
      onmark?: (ids: number[], side: 'buy' | 'sell', day: string) => void } = $props();

  const W = 720, H = 260, L = 64, R = 92, T = 12, B = 28;
  const PW = W - L - R;
  let hover = $state<number | null>(null);
  let svg = $state<SVGSVGElement>();

  // The visible window, in point indices (fractional while zooming).
  const n = $derived(points.length);
  let lo = $state(0);
  let hi = $state(0);
  let fitted = $state(-1);
  $effect(() => { if (fitted !== n) { lo = 0; hi = Math.max(1, n - 1); fitted = n; } });
  const span = $derived(Math.max(1e-9, hi - lo));
  const minSpan = $derived(Math.min(Math.max(1, n - 1), 3));
  const whole = $derived(lo <= 0 && hi >= n - 1);

  function setView(newLo: number, newSpan: number) {
    const s = Math.min(Math.max(newSpan, minSpan), Math.max(1, n - 1));
    const l = Math.min(Math.max(newLo, 0), Math.max(0, n - 1 - s));
    lo = l;
    hi = l + s;
  }
  /** Zooms by `factor` (< 1 in, > 1 out) keeping index `at` under the same spot. */
  function zoom(factor: number, at = lo + span / 2) {
    const s = span * factor;
    setView(at - (at - lo) * (s / span), s);
  }
  const pan = (by: number) => setView(lo + by, span);
  const fit = () => setView(0, n - 1);

  const visible = $derived.by(() => {
    const from = Math.max(0, Math.floor(lo)), to = Math.min(n - 1, Math.ceil(hi));
    const out: number[] = [];
    for (let i = from; i <= to; i++) out.push(i);
    return out;
  });
  const ys = $derived(visible.flatMap((i) => [points[i].a, points[i].b]));
  const ylo = $derived(Math.min(...ys));
  const yhi = $derived(Math.max(...ys));
  const pad = $derived((yhi - ylo) * 0.08 || Math.max(1, Math.abs(yhi) * 0.02));
  const y0 = $derived(ylo - pad);
  const y1 = $derived(yhi + pad);
  const x = (i: number) => L + ((i - lo) / span) * PW;
  const y = (v: number) => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
  const path = (k: 'a' | 'b') => visible.map((i, j) => `${j ? 'L' : 'M'}${x(i).toFixed(1)},${y(points[i][k]).toFixed(1)}`).join('');
  const ticks = $derived(Array.from({ length: 4 }, (_, i) => y0 + ((y1 - y0) * i) / 3));
  const day = (s: string) => new Date(s).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const first = $derived(points[Math.max(0, Math.ceil(lo - 1e-9))]);
  const last = $derived(points[Math.min(n - 1, Math.floor(hi + 1e-9))]);

  /** The point index under a client x coordinate. */
  function indexAt(clientX: number) {
    if (!svg) return lo + span / 2;
    const r = svg.getBoundingClientRect();
    const px = ((clientX - r.left) / r.width) * W;
    return lo + ((px - L) / PW) * span;
  }
  function move(e: PointerEvent) {
    if (drag && e.buttons & 1) {
      const r = svg!.getBoundingClientRect();
      const moved = e.clientX - drag.x;
      if (Math.abs(moved) > 4) drag.dragged = true;
      if (drag.dragged) setView(drag.lo - (moved / r.width) * (W / PW) * span, span);
      return;
    }
    const i = Math.round(indexAt(e.clientX));
    hover = i >= Math.ceil(lo - 1e-9) && i <= Math.floor(hi + 1e-9) ? Math.max(0, Math.min(n - 1, i)) : null;
  }

  // Click zooms in, right-click zooms out, drag scrolls; a drag never also zooms.
  let drag: { x: number; lo: number; dragged: boolean } | null = null;
  function down(e: PointerEvent) {
    if (e.button !== 0) return;
    drag = { x: e.clientX, lo, dragged: false };
  }
  function up(e: PointerEvent) {
    if (e.button !== 0 || !drag) return;
    const dragged = drag.dragged;
    drag = null;
    if (!dragged) zoom(0.5, indexAt(e.clientX));
  }
  function context(e: MouseEvent) {
    e.preventDefault();
    zoom(2, indexAt(e.clientX));
  }
  function key(e: KeyboardEvent) {
    const k = e.key;
    if (k === 'ArrowLeft' || k === 'ArrowRight') pan((k === 'ArrowRight' ? 1 : -1) * Math.max(1, span * 0.2));
    else if (k === '+' || k === '=') zoom(0.5);
    else if (k === '-' || k === '_') zoom(2);
    else if (k === '0') fit();
    else return;
    e.preventDefault();
  }
  // Pinch (ctrl + wheel) zooms and a sideways swipe scrolls. Registered by hand:
  // a passive listener could not keep the page from zooming or scrolling.
  $effect(() => {
    const el = svg;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      const r = el.getBoundingClientRect();
      if (e.ctrlKey) {
        zoom(Math.exp(e.deltaY * 0.01), indexAt(e.clientX));
      } else if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey) {
        const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        pan((d / r.width) * (W / PW) * span);
      } else {
        return; // vertical scroll: the page scrolls as usual
      }
      e.preventDefault();
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  });

  // Buys and sells per point, keyed by UTC day like the curve, with the trades they stand for.
  const groups = $derived.by(() => {
    const at = new Map(points.map((p, i) => [p.x.slice(0, 10), i]));
    const g = points.map(() => ({ buys: [] as number[], sells: [] as number[] }));
    marks.forEach((m, k) => {
      const i = at.get(new Date(m.x).toISOString().slice(0, 10));
      if (i !== undefined) g[i][m.side === 'buy' ? 'buys' : 'sells'].push(m.id ?? k);
    });
    return g;
  });
  const plural = (c: number, w: string) => `${c} ${w}${c === 1 ? '' : 's'}`;
  function pick(e: Event, ids: number[], side: 'buy' | 'sell', i: number) {
    e.stopPropagation();
    drag = null;
    onmark?.(ids, side, points[i].x);
  }
  // Keep end labels apart when the lines finish close together.
  const ends = $derived.by(() => {
    if (!last) return { a: 0, b: 0 };
    let ya = y(last.a), yb = y(last.b);
    if (Math.abs(ya - yb) < 14) { const mid = (ya + yb) / 2, s = ya <= yb ? -1 : 1; ya = mid + s * 7; yb = mid - s * 7; }
    return { a: ya, b: yb };
  });
  const clip = `clip-${Math.random().toString(36).slice(2)}`;
</script>

<figure class="viz-root">
  <figcaption class="small muted">{label}</figcaption>
  <div class="legend small" aria-hidden="true">
    <span><i class="sw sa"></i>{a}</span><span><i class="sw sb"></i>{b}</span>
    {#if marks.length}<span><svg class="key" viewBox="-6 -6 12 12"><path class="mk" d="M0,-5L5,4L-5,4Z" /></svg>buys</span>
      <span><svg class="key" viewBox="-6 -6 12 12"><path class="mk" d="M0,5L5,-4L-5,-4Z" /></svg>sells</span>{/if}
  </div>
  {#if n < 2}
    <p class="small muted">Not enough data yet: the chart fills in as days pass.</p>
  {:else}
    <div class="toolbar small" role="group" aria-label="chart view">
      <Button on_close={() => pan(-Math.max(1, span * 0.2))} disabled={lo <= 0}>←</Button>
      <Button on_close={() => pan(Math.max(1, span * 0.2))} disabled={hi >= n - 1}>→</Button>
      <Button on_close={() => zoom(0.5)} disabled={span <= minSpan}>+</Button>
      <Button on_close={() => zoom(2)} disabled={whole}>−</Button>
      <Button on_close={fit} disabled={whole}>fit</Button>
      <span class="muted range">{first ? day(first.x) : ''} – {last ? day(last.x) : ''}{whole ? '' : ` · ${visible.length} of ${n} days`}</span>
    </div>
    <div class="wrap">
      <!-- The chart is a keyboard widget (arrows scroll, + − zoom, 0 fits); the table below is the non-visual fallback. -->
      <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
      <svg bind:this={svg} viewBox="0 0 {W} {H}" role="application" aria-roledescription="chart" tabindex="0"
        aria-label="{label}. Left and right arrows scroll, plus and minus zoom, 0 shows everything."
        onpointermove={move} onpointerdown={down} onpointerup={up} oncontextmenu={context}
        onpointerleave={() => { hover = null; drag = null; }} onkeydown={key} onblur={() => (hover = null)}>
        <defs><clipPath id={clip}><rect x={L} y="0" width={PW} height={H} /></clipPath></defs>
        {#each ticks as t}
          <line class="grid" x1={L} x2={W - R} y1={y(t)} y2={y(t)} />
          <text class="tick" x={L - 8} y={y(t) + 4} text-anchor="end">{money(t)}</text>
        {/each}
        {#if first}<text class="tick" x={L} y={H - 8}>{day(first.x)}</text>{/if}
        {#if last}<text class="tick" x={W - R} y={H - 8} text-anchor="end">{day(last.x)}</text>{/if}
        <g clip-path="url(#{clip})">
          <path class="line lb" d={path('b')} />
          <path class="line la" d={path('a')} />
          {#each visible as i}
            {@const g = groups[i]}
            {#if g.buys.length}
              <!-- svelte-ignore a11y_click_events_have_key_events -->
              <path class="mk" class:pick={!!onmark} role={onmark ? 'button' : undefined} tabindex={onmark ? 0 : undefined}
                aria-label="{day(points[i].x)}: {plural(g.buys.length, 'buy')}{onmark ? ', show in the trades' : ''}"
                d="M{x(i)},{y(points[i].a) + 7}l6,11h-12z"
                onpointerdown={(e) => e.stopPropagation()} onpointerup={(e) => e.stopPropagation()}
                onclick={(e) => pick(e, g.buys, 'buy', i)} onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') pick(e, g.buys, 'buy', i); }}>
                <title>{day(points[i].x)}: {plural(g.buys.length, 'buy')}</title></path>
            {/if}
            {#if g.sells.length}
              <!-- svelte-ignore a11y_click_events_have_key_events -->
              <path class="mk" class:pick={!!onmark} role={onmark ? 'button' : undefined} tabindex={onmark ? 0 : undefined}
                aria-label="{day(points[i].x)}: {plural(g.sells.length, 'sell')}{onmark ? ', show in the trades' : ''}"
                d="M{x(i)},{y(points[i].a) - 7}l6,-11h-12z"
                onpointerdown={(e) => e.stopPropagation()} onpointerup={(e) => e.stopPropagation()}
                onclick={(e) => pick(e, g.sells, 'sell', i)} onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') pick(e, g.sells, 'sell', i); }}>
                <title>{day(points[i].x)}: {plural(g.sells.length, 'sell')}</title></path>
            {/if}
          {/each}
        </g>
        {#if last}
          <text class="end" x={W - R + 6} y={ends.a + 4}>{money(last.a)}</text>
          <text class="end" x={W - R + 6} y={ends.b + 4}>{money(last.b)}</text>
        {/if}
        {#if hover !== null}
          <line class="cross" x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} />
          <circle class="dot da" cx={x(hover)} cy={y(points[hover].a)} r="4" />
          <circle class="dot db" cx={x(hover)} cy={y(points[hover].b)} r="4" />
        {/if}
      </svg>
      {#if hover !== null}
        <div class="tip small" style:left="{(x(hover) / W) * 100}%" role="status">
          <span class="muted">{day(points[hover].x)}</span>
          <span><i class="sw sa"></i><b>{money(points[hover].a, 2)}</b> <span class="muted">{a}</span></span>
          <span><i class="sw sb"></i><b>{money(points[hover].b, 2)}</b> <span class="muted">{b}</span></span>
          {#if groups[hover].buys.length || groups[hover].sells.length}<span class="muted">{plural(groups[hover].buys.length, 'buy')} · {plural(groups[hover].sells.length, 'sell')} copied</span>{/if}
        </div>
      {/if}
    </div>
    <details class="small">
      <summary>Show as a table</summary>
      <table>
        <thead><tr><th>Date</th><th>{a}</th><th>{b}</th>{#if marks.length}<th>buys</th><th>sells</th>{/if}</tr></thead>
        <tbody>{#each points as p, i}<tr><td>{day(p.x)}</td><td>{money(p.a, 2)}</td><td>{money(p.b, 2)}</td>
          {#if marks.length}<td>{groups[i].buys.length || ''}</td><td>{groups[i].sells.length || ''}</td>{/if}</tr>{/each}</tbody>
      </table>
    </details>
  {/if}
</figure>

<style>
  .viz-root { --series-1: #2a78d6; --series-2: #eb6834; margin: .6em 0; }
  :global(:root[data-theme='dark']) .viz-root { --series-1: #3987e5; --series-2: #d95926; }
  @media (prefers-color-scheme: dark) { :global(:root:not([data-theme='light'])) .viz-root { --series-1: #3987e5; --series-2: #d95926; } }
  figcaption { margin-bottom: .2em; }
  .legend { display: flex; flex-wrap: wrap; gap: .2em 1.4em; color: var(--primary); }
  .legend span { display: inline-flex; align-items: center; white-space: nowrap; }
  .sw { display: inline-block; width: 1em; height: 2px; vertical-align: middle; margin-right: .45em; }
  .sa { background: var(--series-1); }
  .sb { background: var(--series-2); }
  .toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: .2em .5em; margin: .3em 0; }
  .range { margin-left: .4em; }
  .wrap { position: relative; }
  svg { width: 100%; height: auto; display: block; touch-action: pan-y; cursor: zoom-in; user-select: none; }
  svg:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
  .grid { stroke: var(--tertiary); stroke-opacity: .25; stroke-width: 1; }
  .tick, .end { font: 11px var(--font-mono); fill: var(--tertiary); }
  .end { fill: var(--primary); }
  .line { fill: none; stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
  .la { stroke: var(--series-1); }
  .lb { stroke: var(--series-2); }
  /* The crosshair only shows the hovered day; clicks go to the markers and the plot under it. */
  .cross { stroke: var(--tertiary); stroke-width: 1; pointer-events: none; }
  .dot { stroke: var(--background); stroke-width: 2; pointer-events: none; }
  .da { fill: var(--series-1); }
  .db { fill: var(--series-2); }
  .mk { fill: var(--primary); stroke: var(--background); stroke-width: 1; }
  .mk.pick { cursor: pointer; }
  .mk.pick:hover, .mk.pick:focus-visible { fill: var(--series-1); outline: none; }
  .key { width: .8em; height: .8em; vertical-align: middle; margin-right: .45em; overflow: visible; }
  .tip { position: absolute; top: 0; transform: translateX(-50%); display: flex; flex-direction: column; gap: .1em; padding: .4em .6em;
    background: var(--background); border: 1px solid var(--tertiary); pointer-events: none; white-space: nowrap; z-index: 2; }
  table { border-collapse: collapse; margin-top: .4em; }
  th, td { text-align: right; padding: .1em .8em; font-variant-numeric: tabular-nums; }
  th:first-child, td:first-child { text-align: left; }
  details { max-height: 18em; overflow: auto; }
</style>
