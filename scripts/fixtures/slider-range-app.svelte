<script>
  import Slider from "../../dist/svelte/Slider.svelte";
  let { initial } = $props();
  let slider = $state(initial);
  export function update(next) { slider = next; }
</script>

<Slider {...slider} />
