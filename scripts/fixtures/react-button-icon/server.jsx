import * as React from "react";
import { renderToString } from "react-dom/server";
import { Search } from "lucide-react";
import { App } from "./app.jsx";

export const markup = renderToString(<Search aria-hidden="true" />);
export const render = () => renderToString(<App markup={markup} />);
