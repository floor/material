<script>
  import ScrollField from "../../dist/svelte/ScrollField.svelte";
  let { initial } = $props();
  let field = $state(initial);
  export function update(next) { field = next; }
</script>

<ScrollField {...field} />
