// scripts/fixtures/solid-ssr-async.tsx
/** @jsxImportSource solid-js */
// The review's Suspense shapes. Shared by the server and development hydration build.
import { createContext, createResource, Suspense, useContext, type Accessor } from "solid-js";
import { Button, Card } from "material/solid";

export const counts = { fetches: 0, children: 0 };
const Context = createContext("missing context");
type Loader = () => Promise<string>;
const load = async (shellWritten?: Promise<void>): Promise<string> => {
  counts.fetches++;
  await (shellWritten ?? new Promise((resolve) => setTimeout(resolve, 20)));
  return "loaded";
};
const Read = (props: { data: Accessor<string | undefined> }) => {
  counts.children++;
  return <i>{useContext(Context)} {props.data()}</i>;
};
const Slow = (props: { load: Loader }) => {
  const [data] = createResource(props.load);
  return <Read data={data} />;
};
const scenarios = {
  A: (load: Loader) => <Suspense fallback={<em>pending</em>}><Button id="async-host"><Slow load={load} /></Button></Suspense>,
  B: (load: Loader) => <Card id="async-host"><Suspense fallback={<em>pending</em>}><Slow load={load} /></Suspense></Card>,
  C: (load: Loader) => {
    const [data] = createResource(load);
    return <Suspense fallback={<em>pending</em>}><Button id="async-host"><Read data={data} /></Button></Suspense>;
  },
  D: (load: Loader) => {
    const [data] = createResource(load);
    return <Suspense fallback={<em>pending</em>}><Button id="async-host" label={data()} /></Suspense>;
  },
  F: (load: Loader) => <Button id="async-host"><Slow load={load} /></Button>,
};
export type Shape = keyof typeof scenarios;
export const AsyncApp = (props: { shape: Shape; shellWritten?: Promise<void> }) =>
  <Context.Provider value="provided">{scenarios[props.shape](() => load(props.shellWritten))}</Context.Provider>;
