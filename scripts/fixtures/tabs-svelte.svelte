<!-- The Svelte adapter over the tabs element: the `scrollable` prop, false then
     true then false again. -->
<script lang="ts">
  import { onMount } from "svelte";
  import { Tab, Tabs } from "../../dist/svelte/index.js";

  let scrollable = $state(false);

  onMount(() => {
    (window as unknown as { api?: unknown }).api = {
      setScrollable: (value: boolean) => {
        scrollable = value;
      },
    };
  });
</script>

<Tabs id="svelte-tabs" value="f" {scrollable}>
  <Tab value="f">Flights</Tab>
  <Tab value="t">Trips</Tab>
  <Tab value="h">Hotels</Tab>
</Tabs>
