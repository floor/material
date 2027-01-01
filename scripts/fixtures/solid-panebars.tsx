/** @jsxImportSource solid-js */
import { createSignal } from "solid-js";
import { render } from "solid-js/web";
import { Scaffold } from "../../dist/solid/scaffold.js";

function Pair(props: { id: string }) {
  const [bars, setBars] = createSignal<string[] | undefined>(["feed-top"]);
  const [anchors, setAnchors] = createSignal([0.3, 0.5]);
  const api = window as unknown as Record<string, unknown>;
  api[props.id] = {
    registered: !!customElements.get("m-scaffold"),
    update() {
      setBars(["feed-top", "feed-bottom"]);
      setAnchors([0.4, 0.6]);
    },
    clear() { setBars(undefined); },
  };
  return (
    <main>
      <Scaffold id={props.id + "-feed"} layout="feed" paneBars={bars()} style={{ height: "300px" }}>
        <div slot="feed-top">Feed header</div>
        <div slot="feed">Feed content</div>
      </Scaffold>
      <Scaffold id={props.id + "-detail"} layout="list-detail" resizable snapAnchors={anchors()} style={{ height: "300px" }}>
        <div slot="list">List pane</div>
        <div slot="detail">Detail pane</div>
      </Scaffold>
    </main>
  );
}

render(() => <Pair id="early" />, document.getElementById("root")!);
render(() => <Pair id="late" />, document.getElementById("second")!);
