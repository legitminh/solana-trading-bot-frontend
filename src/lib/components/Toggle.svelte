<!-- An on/off setting as a Keyflow button: "label: on". -->
<script lang="ts">
  import { Button } from '@legitminh/keyflow';
  let { label, value, onchange, on = 'on', off = 'off', disabled = false }: {
    label: string; value: boolean; onchange: (v: boolean) => void; on?: string; off?: string; disabled?: boolean;
  } = $props();
</script>

<Button on_close={() => onchange(!value)} {disabled}>{label}: <b>{value ? on : off}</b></Button>
