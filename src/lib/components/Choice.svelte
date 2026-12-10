<!--
  A Keyflow dropdown: the trigger shows "label: current choice"; choosing opens
  a full-page menu (Escape or back returns) with the current choice marked.
-->
<script lang="ts" generics="T extends string | number">
  import { SubKeyframe } from '@legitminh/keyflow';
  let { label, value, options, onchange, disabled = false }: {
    label: string; value: T; options: { value: NoInfer<T>; label: string; hint?: string }[]; onchange: (v: NoInfer<T>) => void; disabled?: boolean;
  } = $props();
  const current = $derived(options.find((o) => o.value === value)?.label ?? String(value));
  const items = $derived(options.map((o) => ({
    id: String(o.value),
    label: `${o.value === value ? '✓ ' : ''}${o.label}${o.hint ? ` · ${o.hint}` : ''}`,
    on_select: () => onchange(o.value)
  })));
</script>

<SubKeyframe {label} {items} {disabled}>
  {#snippet triggerContent()}{label}: <b class="current">{current}</b>{/snippet}
</SubKeyframe>

<style>
  .current { font-weight: 500; }
</style>
