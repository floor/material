import * as React from "react";
import { hydrateRoot } from "react-dom/client";
import { defineButton } from "material/elements";
import { App } from "./app.jsx";

const state = window.iconCase = { errors: [], glyphRef: React.createRef() };
if (window.early) defineButton();
hydrateRoot(document.getElementById("root"), <App markup={window.markup} glyphRef={state.glyphRef}
  ready={controls => Object.assign(state, controls)} />, {
  onRecoverableError: error => state.errors.push(String(error)),
});
