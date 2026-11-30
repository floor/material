// test/pages/shared/upgrade-form-scenario.js
import { section, scenario } from "./harness.js";

const controls = {
  "text-field": {
    define: "defineTextField",
    attributes: 'label="Sample entry" value="Default"',
    fields: '<input part="input" aria-label="Sample entry" value="Default" data-mtrl-text-origin="editable">',
    action: "Edit the sample entry and select some text",
    expected: "The field keeps the edit and selection. It submits the live value and leaves browser restoration state empty.",
  },
  checkbox: {
    define: "defineCheckbox",
    attributes: 'value="yes" label="Include details"',
    fields: '<label><input part="input" type="checkbox" value="yes"> Include details</label>',
    action: "Check Include details",
  },
  switch: {
    define: "defineSwitch",
    attributes: 'value="yes" label="Include details"',
    fields: '<label><input part="input" type="checkbox" role="switch" value="yes"> Include details</label>',
    action: "Turn Include details on",
  },
  radios: {
    define: "defineRadios",
    attributes: 'value="alpha" aria-label="Choice"',
    fields: '<label><input part="input" type="radio" name="options" value="alpha" checked> Alpha</label> ' +
      '<label><input part="input" type="radio" name="options" value="beta"> Beta</label>',
    declarations: '<m-radio value="alpha">Alpha</m-radio><m-radio value="beta">Beta</m-radio>',
    action: "Choose Beta",
  },
};

/** Lets the control be used while its definition is delayed. */
export function upgradeFormScenario(main, kind) {
  const control = controls[kind];
  scenario(section(main, "Edge cases"), {
    title: "Focus and form edits before upgrade",
    lookFor: `Press Upgrade in 3 seconds, then use Shift+Tab to return to the control. ${control.action} before the timer ends.`,
    expected: `Focus and its indicator stay on the control. ${control.expected ?? "The control keeps the edit and submits it."}`,
    mount(body) {
      const frame = document.createElement("iframe");
      const output = document.createElement("output");
      output.className = "tp-measure";
      const update = () => { output.textContent = measure(frame, kind); };
      frame.addEventListener("load", () => {
        const doc = frame.contentDocument;
        const root = doc?.getElementById("subject")?.shadowRoot;
        if (!root) return;
        for (const event of ["input", "change", "select", "focusin", "focusout"]) root.addEventListener(event, update, true);
        doc.addEventListener("material-form-upgraded", update);
        update();
      });
      frame.title = "Form control before and after upgrade";
      frame.style.cssText = "width:100%;height:140px;border:0";
      frame.srcdoc = `<!doctype html><html lang="en" data-theme="baseline"><style>
        body { font: 16px system-ui; margin: 12px }
        form { display: flex; align-items: center; flex-wrap: wrap; gap: 12px }
        </style><form id="form">
        <m-${kind} id="subject" name="q" ${control.attributes}>
          <template shadowrootmode="open" shadowrootdelegatesfocus>${control.fields}</template>
          ${control.declarations ?? ""}
        </m-${kind}>
        <button id="upgrade" type="button">Upgrade in 3 seconds</button>
        </form>
        <script type="module">
        const button = document.getElementById("upgrade");
        button.addEventListener("click", async () => {
          button.textContent = "Upgrading in 3 seconds";
          await new Promise(resolve => setTimeout(resolve, 3000));
          button.disabled = true;
          await import("/dist/elements/css/${kind}.js");
          const element = await import("/dist/elements/${kind}.js");
          ${kind === "text-field" ? `
          const field = document.getElementById("subject");
          const set = ElementInternals.prototype.setFormValue;
          ElementInternals.prototype.setFormValue = function (...args) {
            set.apply(this, args);
            field.dataset.restoration = args.length === 2 && args[1] === null ? "empty" : "present";
          };` : ""}
          element.${control.define}();
          document.dispatchEvent(new Event("material-form-upgraded"));
        }, { once: true });
        </script>`;
      body.append(frame, output);
    },
  });
}

function measure(frame, kind) {
  const document = frame.contentDocument;
  const host = document.getElementById("subject");
  const inputs = host.shadowRoot.querySelectorAll("input");
  const after = !!frame.contentWindow.customElements.get(host.localName);
  const submitted = new frame.contentWindow.FormData(document.getElementById("form")).get("q");
  const input = inputs[0];
  const focused = host.shadowRoot.activeElement;
  const focus = focused ? (focused.matches(":focus-visible") ? "visible focus" : "focus") : "focus elsewhere";
  if (kind === "text-field") {
    const selection = `${input.selectionStart}–${input.selectionEnd}`;
    return `${after ? "Upgraded" : "Before upgrade"} · ${focus} · Selection ${selection} · Form value ${JSON.stringify(submitted)} · Restoration state ${host.dataset.restoration ?? "not yet written"}`;
  }
  const value = kind === "radios"
      ? Array.from(inputs).find(input => input.checked)?.value ?? "no selection"
      : input.checked ? "checked" : "unchecked";
  return `${after ? "Upgraded" : "Before upgrade"} · ${focus} · ${value} · form value ${submitted === null ? "absent" : JSON.stringify(submitted)}`;
}
