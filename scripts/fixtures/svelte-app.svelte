<!-- The app scripts/check-svelte.ts renders on the server and hydrates in the
     browser. Built against dist/svelte. -->
<script lang="ts">
  import { flushSync, onMount, tick } from "svelte";
  import {
    Button, Checkbox, Chip, Chips, List, ListItem, NavigationRail, NavigationRailItem, Progress, Radio, Radios, Slider,
    Switch, Tab, Tabs, TextField,
  } from "../../dist/svelte/index.js";
  import { Select, SelectOption } from "../../dist/svelte/index.js";
  import { Dialog } from "../../dist/svelte/index.js";
  import { Datepicker } from "../../dist/svelte/index.js";
  import { Search, SearchSuggestion } from "../../dist/svelte/index.js";

  const ICON = '<svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>';
  // The suggestions a search offers, filtered by the query as the user types.
  const FRUITS = ["Apple", "Apricot", "Banana"];

  type Log = Array<{ id: string; detail: unknown }>;
  const log: Log = [];
  const modelLog: Array<{ id: string; detail: unknown; host: unknown }> = [];
  let submits = 0;
  let bound = $state(false);
  let agreed = $state(false);
  let level = $state(50);
  let text = $state("");
  let size = $state<string | null>("m");
  let diet = $state<string | string[] | null>(["veg"]);
  let tab = $state<string | null>("t2");
  let destination = $state<string | null>("inbox");
  let extra = $state(false);
  let order = $state(["a", "b"]);
  let show = $state(true);
  let progress = $state(30);
  let releaseBindings = false;
  let resetChecked = $state<boolean | undefined>(false);
  let normalized = $state<string | undefined>("");
  let directlyReset = $state<string | null>(null);
  const bindingEvents: unknown[] = [];
  let transient = $state<string | null>();
  let fruit = $state<string | null>("b");
  let listenerValues = $state<Record<string, string | null>>({ change: null, activate: null, parent: null });
  let listenerChecked = $state(false);
  let batchRows = $state<Record<string, string | null>>({ choose: null, flush: null, twice: null });
  let handlerReset = $state<string | null>(null);
  let listenerReset = $state<string | null>(null);
  let oneWay = $state<string | null>(null);
  let selectedRows = $state<string[]>([]);
  let firstRow = $state<string | null>(null);
  let allRows = $state<string[]>([]);
  let resetMultiple = false;
  let unrelated = $state(0);
  let low = $state(20);
  let high = $state(70);
  let pet = $state<string | null>("cat");
  let dialog = $state(false);
  let rail = $state(false);
  let due = $state("2026-09-10");
  let query = $state("ap");
  let ref = $state<{ readonly element: HTMLElement | null } | undefined>();
  // Callbacks that are not snippets: never called by rendering
  let renderCalls = 0;
  const callbacks = { onFoo: () => void renderCalls++ };

  const record = (id: string) => (event: CustomEvent<unknown>) => log.push({ id, detail: event.detail });
  const recordModel = (id: string, event: CustomEvent<{ value: unknown }>, field: "value" | "checked" = "value") => {
    const host = event.target as HTMLElement & { value: unknown; checked: boolean };
    modelLog.push({ id, detail: structuredClone(event.detail.value), host: structuredClone(host[field]) });
  };

  onMount(() => {
    (window as unknown as { api: unknown }).api = {
      log,
      modelLog,
      bindingEvents,
      tick,
      flushSync,
      chooseBatchRow: (value: string) => { batchRows.choose = value; },
      chooseOther: () => { listenerValues.change = "other"; },
      chooseRow: () => { handlerReset = listenerReset = oneWay = "row"; },
      chooseRows: (values: string[]) => { selectedRows = values; },
      restoreRows: (values: string[]) => { firstRow = "a"; allRows = values; },
      renderAgain: () => { unrelated++; },
      resetOnActivate: () => { resetMultiple = true; },
      raiseUpper: () => { high = 85; },
      releaseBindings: () => { releaseBindings = true; },
      get submits() { return submits; },
      setBound: (v: boolean) => (bound = v),
      setExtra: (v: boolean) => (extra = v),
      setOrder: (v: string[]) => (order = v),
      setShow: (v: boolean) => (show = v),
      setProgress: (v: number) => (progress = v),
      setDialog: (v: boolean) => (dialog = v),
      setRail: (v: boolean) => (rail = v),
      get ref() { return ref?.element ?? null; },
      get renderCalls() { return renderCalls; },
    };
  });
</script>

<main>
  <form id="f" onsubmit={(e) => { e.preventDefault(); submits++; }}>
    <Switch id="u" name="u" defaultChecked onchange={(e) => { record("u")(e); recordModel("boolean", e, "checked"); }}>Uncontrolled</Switch>
    <Switch id="m" bind:checked={bound}>Bound</Switch>
    <Switch id="d" disabled supportingText="Unavailable">Disabled</Switch>
    <Button id="b" type="submit" variant="filled" class="save" data-test="1">Save</Button>
  </form>
  <Tabs id="t" bind:value={tab}>
    <Tab value="t1">Flights</Tab>
    <Tab value="t2">Trips</Tab>
    {#if extra}<Tab value="t3">Hotels</Tab>{/if}
  </Tabs>
  <output id="tab">{String(tab)}</output>
  <output id="bound">{String(bound)}</output>
  <Progress id="pg" value={progress} ariaLabel="Uploading" />
  <Checkbox id="cb" bind:checked={agreed}>Agree</Checkbox>
  <output id="agreed">{String(agreed)}</output>
  <Slider id="sl" ariaLabel="Level" bind:value={level} />
  <output id="level">{String(level)}</output>
  <TextField id="tf" label="Name" bind:value={text} oninput={(e) => recordModel("string", e)} />
  <output id="text">{text}</output>
  <Radios id="rd" ariaLabel="Size" bind:value={size}>
    <Radio value="s">Small</Radio>
    <Radio value="m">Medium</Radio>
    <Radio value="l">Large</Radio>
  </Radios>
  <output id="size">{String(size)}</output>
  <NavigationRail id="nr" ariaLabel="Main" bind:value={destination}>
    <NavigationRailItem value="inbox" icon={ICON}>Inbox</NavigationRailItem>
    <NavigationRailItem value="sent" icon={ICON}>Sent</NavigationRailItem>
    <NavigationRailItem value="starred" icon={ICON}>Starred</NavigationRailItem>
  </NavigationRail>
  <output id="destination">{String(destination)}</output>
  <Chips id="ck" ariaLabel="Diet" bind:value={diet} onchange={(e) => recordModel("array", e)}>
    <Chip value="veg">Vegetarian</Chip>
    <Chip value="gf">Gluten free</Chip>
  </Chips>
  <output id="diet">{String(diet)}</output>
  <List id="li" ariaLabel="Fruits" bind:value={fruit}>
    <ListItem value="a">Apple</ListItem>
    <ListItem value="b">Banana</ListItem>
    <ListItem value="c">Cherry</ListItem>
  </List>
  <output id="fruit">{String(fruit)}</output>
  {#each ["change", "activate", "parent"] as kind}
    <div id={`listener-${kind}`}>
      <List id={`bound-${kind}`} ariaLabel={`Bound ${kind}`} bind:value={listenerValues[kind]}>
        <ListItem value="action">Bound action</ListItem>
        <ListItem value="other">Other action</ListItem>
      </List>
      <output id={`bound-${kind}-value`}>{String(listenerValues[kind])}</output>
      <List id={`unbound-${kind}`} ariaLabel={`Unbound ${kind}`}>
        <ListItem value="action">Unbound action</ListItem>
      </List>
    </div>
  {/each}
  <Switch id="bound-switch" bind:checked={listenerChecked}>Bound listener</Switch>
  <output id="bound-switch-value">{String(listenerChecked)}</output>
  <Switch id="unbound-switch">Unbound listener</Switch>
  {#each ["choose", "flush", "twice"] as kind}
    <List id={`batch-${kind}`} bind:value={batchRows[kind]}>
      <ListItem value="a">A</ListItem>
      <ListItem value="b">B</ListItem>
    </List>
    <output id={`batch-${kind}-value`}>{String(batchRows[kind])}</output>
  {/each}
  <List id="handler-reset" bind:value={handlerReset} onactivate={() => { handlerReset = null; }}>
    <ListItem value="row">Handler row</ListItem>
  </List>
  <output id="handler-reset-value">{String(handlerReset)}</output>
  <List id="listener-reset" bind:value={listenerReset}>
    <ListItem value="row">Listener row</ListItem>
  </List>
  <output id="listener-reset-value">{String(listenerReset)}</output>
  <List id="single-direction" value={oneWay}>
    <ListItem value="row">One way row</ListItem>
  </List>
  <output id="single-direction-value">{String(oneWay)}</output>
  <List id="array-selection" bind:values={selectedRows}>
    <ListItem value="a">First</ListItem>
    <ListItem value="b">Second</ListItem>
  </List>
  <output id="array-selection-value">{selectedRows.join(",")}</output>
  <List id="multiple-selection" selection="multiple" bind:value={firstRow} bind:values={allRows}
    ariaLabel={`Multiple ${unrelated}`} onactivate={() => { if (resetMultiple) firstRow = null; }}>
    <ListItem value="a">First</ListItem>
    <ListItem value="b">Second</ListItem>
    <ListItem value="c">Third</ListItem>
  </List>
  <output id="multiple-value">{String(firstRow)}</output>
  <output id="multiple-values">{allRows.join(",")}</output>
  <Slider id="listener-range" ariaLabel="Range" range bind:value={low} bind:secondValue={high} />
  <output id="listener-range-value">{low},{high}</output>
  <List id="transient" ariaLabel="Actions" bind:value={transient} onactivate={() => { bindingEvents.push(transient); transient = releaseBindings ? undefined : null; }}
    onchange={() => bindingEvents.push("list change")}>
    <ListItem value="action">Run action</ListItem>
  </List>
  <output id="transient-value">{String(transient)}</output>
  <List ariaLabel="Direct actions" bind:value={directlyReset}
    onactivate={(e) => { bindingEvents.push(directlyReset); (e.currentTarget as HTMLElement & { value: string | null }).value = null; }}
    onchange={() => bindingEvents.push("direct list change")}>
    <ListItem value="direct">Run direct action</ListItem>
  </List>
  <output id="direct-value">{String(directlyReset)}</output>
  <Checkbox bind:checked={resetChecked} onchange={() => { bindingEvents.push(resetChecked); resetChecked = releaseBindings ? undefined : false; }}>Reset checkbox</Checkbox>
  <output id="reset-checked">{String(resetChecked)}</output>
  <TextField label="Normalized input" bind:value={normalized}
    oninput={(e) => { bindingEvents.push(normalized); if (releaseBindings) { if (normalized === "b") normalized = undefined; } else (e.currentTarget as HTMLElement & { value: string }).value = normalized?.toUpperCase() ?? ""; }} />
  <output id="normalized">{String(normalized)}</output>
  <Select id="se" label="Pet" bind:value={pet}>
    <SelectOption value="cat">Cat</SelectOption>
    <SelectOption value="dog">Dog</SelectOption>
  </Select>
  <output id="pet">{String(pet)}</output>
  <!-- Controlled: Escape closes the dialog, and onclose puts the state in step -->
  <!-- Named snippets are the named slots -->
  <Dialog id="dg" open={dialog} onclose={() => (dialog = false)}>
    {#snippet headline()}Discard draft?{/snippet}
    {#snippet actions()}<Button id="dga">Discard</Button>{/snippet}
    Your changes will be lost.
  </Dialog>
  <output id="dialog">{String(dialog)}</output>
  <!-- Controlled: expanded is state; Escape collapses the modal rail, and oncollapse puts the state in step -->
  <NavigationRail id="mr" layout="modal" ariaLabel="Modal rail" expanded={rail}
    onexpand={() => (rail = true)} oncollapse={() => (rail = false)}>
    <NavigationRailItem value="inbox" icon={ICON}>Inbox</NavigationRailItem>
    <NavigationRailItem value="sent" icon={ICON}>Sent</NavigationRailItem>
  </NavigationRail>
  <output id="rail">{String(rail)}</output>
  <Datepicker id="dt" variant="modal" label="Due" bind:value={due} />
  <output id="due">{due}</output>
  <!-- Bound, its suggestions replaced as the query changes -->
  <Search id="sq" ariaLabel="Query" bind:value={query}>
    {#each FRUITS.filter((f) => f.toLowerCase().includes(query.toLowerCase())) as f (f)}
      <SearchSuggestion value={f.toLowerCase()}>{f}</SearchSuggestion>
    {/each}
  </Search>
  <output id="query">{query}</output>
  <!-- A camelCase handler and a spread callback are not snippets -->
  <Button id="cbk" onClick={() => void renderCalls++} {...callbacks}>Callbacks</Button>
  <Button id="empty-button" label="Empty" />
  <!-- bind:this reads the element; an attachment reaches it -->
  <Switch id="bt" bind:this={ref}>Ref</Switch>
  <Switch id="at" {@attach (node: HTMLElement) => { node.dataset.attached = "yes"; }}>Attached</Switch>
  {#each order as key (key)}<Switch id={`o${key}`}>Order {key}</Switch>{/each}
  {#if show}<Switch id="gone">Gone</Switch>{/if}
  <!-- Mounted in the browser after the element is defined: Svelte writes a
       key the element has as a property. -->
  {#if extra}<Switch id="late" defaultChecked disabled>Late</Switch>{/if}
</main>
