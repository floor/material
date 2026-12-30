/** @jsxImportSource solid-js */
import { createSignal } from "solid-js";
import { render } from "solid-js/web";
import { List, ListItem } from "../../dist/solid/index.js";
import { Scaffold } from "../../dist/solid/scaffold.js";

function App() {
  const [headline, setHeadline] = createSignal("Inbox");
  const [listLabel, setListLabel] = createSignal<string | undefined>("Conversations");
  const [snapAnchors, setSnapAnchors] = createSignal<string | undefined>(undefined);

  (window as unknown as Record<string, unknown>).solidAttrsApi = {
    setHeadline,
    setListLabel,
    setSnapAnchors,
  };

  return (
    <main>
      <List id="csr-list">
        <ListItem id="csr-item" headline={headline()} value="row-1" supportingText="Unread" />
      </List>
      <Scaffold
        id="csr-scaffold"
        layout="list-detail"
        listLabel={listLabel()}
        detailLabel="Message"
        snapAnchors={snapAnchors()}
      >
        <div slot="list">List pane</div>
        <div slot="detail">Detail pane</div>
      </Scaffold>
    </main>
  );
}

render(() => <App />, document.getElementById("root")!);
(window as unknown as Record<string, unknown>).solidAttrsReady = true;
