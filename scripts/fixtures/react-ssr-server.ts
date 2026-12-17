// scripts/fixtures/react-ssr-server.ts
import "material/ssr/react";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { App } from "./react-ssr-app";
import { ScrollField } from "../../src/react/scroll-field";
export const render = () => renderToString(React.createElement(App));
export const renderScrollField = () =>
  renderToString(React.createElement(ScrollField, { values: [0, 1, 2], value: 1 }));
