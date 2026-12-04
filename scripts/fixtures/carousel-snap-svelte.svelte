<script lang="ts">
  import Carousel from "../../dist/svelte/Carousel.svelte";
  import CarouselItem from "../../dist/svelte/CarouselItem.svelte";

  let { settings }: { settings: Record<string, unknown> } = $props();
</script>

<Carousel index={5} {...settings}>
  {#each Array.from({ length: 24 }, (_, i) => i) as i (i)}
    <CarouselItem label={"Slide " + (i + 1)} />
  {/each}
</Carousel>
