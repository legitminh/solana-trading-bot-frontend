<!--
  Strategy equity against holding SOL, one USD axis. Crosshair + tooltip on
  pointer or arrow keys, legend and end labels, and a table view.
  Colors: reference categorical slots 1 (blue) and 2 (orange), validated for
  light and dark surfaces.
-->
<script lang="ts">
  import { money } from '../format';

  let { points, label = 'Equity against holding SOL', a = 'This strategy', b = 'Hold SOL', marks = [] }:
    { points: { x: string; a: number; b: number }[]; label?: string; a?: string; b?: string;
      /** Trades to mark on the `a` line, placed on the point whose day (UTC) they fall on. */
      marks?: { x: string; side: 'buy' | 'sell' }[] } = $props();

  const W = 720, H = 260, L = 64, R = 92, T = 12, B = 28;
  let hover = $state<number | null>(null);
  let svg = $state<SVGSVGElement>();

  const ys = $derived(points.flatMap((p) => [p.a, p.b]));
  const lo = $derived(Math.min(...ys));
  const hi = $derived(Math.max(...ys));
  const pad = $derived((hi - lo) * 0.08 || Math.max(1, Math.abs(hi) * 0.02));
  const y0 = $derived(lo - pad);
  const y1 = $derived(hi + pad);
  const x = (i: number) => L + (points.length <= 1 ? 0 : (i / (points.length - 1)) * (W - L - R));
  const y = (v: number) => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
  const path = (k: 'a' | 'b') => points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p[k]).toFixed(1)}`).join('');
  const ticks = $derived(Array.from({ length: 4 }, (_, i) => y0 + ((y1 - y0) * i) / 3));
  const day = (s: string) => new Date(s).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

  function move(e: PointerEvent) {
    if (!svg) return;
    const r = svg.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    hover = Math.max(0, Math.min(points.length - 1, Math.round(((px - L) / (W - L - R)) * (points.length - 1))));
  }
  function key(e: KeyboardEvent) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const h = hover ?? points.length - 1;
    hover = Math.max(0, Math.min(points.length - 1, h + (e.key === 'ArrowRight' ? 1 : -1)));
  }
  const last = $derived(points[points.length - 1]);
  // Buys and sells per point, keyed by UTC day like the curve.
  const counts = $derived.by(() => {
    const at = new Map(points.map((p, i) => [p.x.slice(0, 10), i]));
    const c = points.map(() => ({ buys: 0, sells: 0 }));
    for (const m of marks) {
      const i = at.get(new Date(m.x).toISOString().slice(0, 10));
      if (i !== undefined) c[i][m.side === 'buy' ? 'buys' : 'sells']++;
    }
    return c;
  });
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
  // Keep end labels apart when the lines finish close together.
  const ends = $derived.by(() => {
    if (!last) return { a: 0, b: 0 };
    let ya = y(last.a), yb = y(last.b);
    if (Math.abs(ya - yb) < 14) { const mid = (ya + yb) / 2, s = ya <= yb ? -1 : 1; ya = mid + s * 7; yb = mid - s * 7; }
    return { a: ya, b: yb };
  });
</script>

<figure class="viz-root">
  <figcaption class="small muted">{label}</figcaption>
  <div class="legend small" aria-hidden="true">
    <span><i class="sw sa"></i>{a}</span><span><i class="sw sb"></i>{b}</span>
    {#if marks.length}<span><svg class="key" viewBox="-6 -6 12 12"><path class="mk" d="M0,-5L5,4L-5,4Z" /></svg>buys</span>
      <span><svg class="key" viewBox="-6 -6 12 12"><path class="mk" d="M0,5L5,-4L-5,-4Z" /></svg>sells</span>{/if}
  </div>
  {#if points.length < 2}
    <p class="small muted">Not enough data yet: the chart fills in as days pass.</p>
  {:else}
    <div class="wrap">
      <!-- The chart is a keyboard widget (arrow keys move the crosshair); the table below is the non-visual fallback. -->
      <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
      <svg bind:this={svg} viewBox="0 0 {W} {H}" role="application" aria-roledescription="chart" aria-label="{label}. Use left and right arrow keys to read values." tabindex="0"
        onpointermove={move} onpointerleave={() => (hover = null)} onkeydown={key} onblur={() => (hover = null)}>
        {#each ticks as t}
          <line class="grid" x1={L} x2={W - R} y1={y(t)} y2={y(t)} />
          <text class="tick" x={L - 8} y={y(t) + 4} text-anchor="end">{money(t)}</text>
        {/each}
        <text class="tick" x={L} y={H - 8}>{day(points[0].x)}</text>
        <text class="tick" x={W - R} y={H - 8} text-anchor="end">{day(last.x)}</text>
        <path class="line lb" d={path('b')} />
        <path class="line la" d={path('a')} />
        {#each counts as c, i}
          {#if c.buys}<path class="mk" d="M{x(i)},{y(points[i].a) + 7}l5,9h-10z"><title>{day(points[i].x)}: {plural(c.buys, 'buy')}</title></path>{/if}
          {#if c.sells}<path class="mk" d="M{x(i)},{y(points[i].a) - 7}l5,-9h-10z"><title>{day(points[i].x)}: {plural(c.sells, 'sell')}</title></path>{/if}
        {/each}
        <text class="end" x={W - R + 6} y={ends.a + 4}>{money(last.a)}</text>
        <text class="end" x={W - R + 6} y={ends.b + 4}>{money(last.b)}</text>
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
          {#if counts[hover].buys || counts[hover].sells}<span class="muted">{plural(counts[hover].buys, 'buy')} · {plural(counts[hover].sells, 'sell')} copied</span>{/if}
        </div>
      {/if}
    </div>
    <details class="small">
      <summary>Show as a table</summary>
      <table>
        <thead><tr><th>Date</th><th>{a}</th><th>{b}</th>{#if marks.length}<th>buys</th><th>sells</th>{/if}</tr></thead>
        <tbody>{#each points as p, i}<tr><td>{day(p.x)}</td><td>{money(p.a, 2)}</td><td>{money(p.b, 2)}</td>
          {#if marks.length}<td>{counts[i].buys || ''}</td><td>{counts[i].sells || ''}</td>{/if}</tr>{/each}</tbody>
      </table>
    </details>
  {/if}
</figure>

<style>
  .viz-root { --series-1: #2a78d6; --series-2: #eb6834; margin: .6em 0; }
  :global(:root[data-theme='dark']) .viz-root { --series-1: #3987e5; --series-2: #d95926; }
  @media (prefers-color-scheme: dark) { :global(:root:not([data-theme='light'])) .viz-root { --series-1: #3987e5; --series-2: #d95926; } }
  figcaption { margin-bottom: .2em; }
  .legend { display: flex; gap: 1.4em; color: var(--primary); }
  .sw { display: inline-block; width: 1em; height: 2px; vertical-align: middle; margin-right: .45em; }
  .sa { background: var(--series-1); }
  .sb { background: var(--series-2); }
  .wrap { position: relative; }
  svg { width: 100%; height: auto; display: block; touch-action: pan-y; }
  svg:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
  .grid { stroke: var(--tertiary); stroke-opacity: .25; stroke-width: 1; }
  .tick, .end { font: 11px var(--font-mono); fill: var(--tertiary); }
  .end { fill: var(--primary); }
  .line { fill: none; stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
  .la { stroke: var(--series-1); }
  .lb { stroke: var(--series-2); }
  .cross { stroke: var(--tertiary); stroke-width: 1; }
  .dot { stroke: var(--background); stroke-width: 2; }
  .da { fill: var(--series-1); }
  .db { fill: var(--series-2); }
  .mk { fill: var(--primary); stroke: var(--background); stroke-width: 1; }
  .key { width: .8em; height: .8em; vertical-align: middle; margin-right: .45em; overflow: visible; }
  .tip { position: absolute; top: 0; transform: translateX(-50%); display: flex; flex-direction: column; gap: .1em; padding: .4em .6em;
    background: var(--background); border: 1px solid var(--tertiary); pointer-events: none; white-space: nowrap; z-index: 2; }
  table { border-collapse: collapse; margin-top: .4em; }
  th, td { text-align: right; padding: .1em .8em; font-variant-numeric: tabular-nums; }
  th:first-child, td:first-child { text-align: left; }
  details { max-height: 18em; overflow: auto; }
</style>
