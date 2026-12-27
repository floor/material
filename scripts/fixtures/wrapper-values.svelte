<script>
  let { Control, initial } = $props();
  let props = $state(initial);
  export function update(next) { props = next; }
</script>

<Control {...props} />
