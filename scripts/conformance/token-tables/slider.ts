import type { ComponentTables } from "../token-tables";

/**
 * The slider fixture renders the standard, discrete, centered, range and
 * vertical presentations at five sizes. The shared table has no handle, track
 * or stop rule, so those tokens stay manual. The handle exposes icon paint.
 */
const tables: ComponentTables = {
  parts: {
    icon: "insetIcon",
    container: "root",
  },
  cases: [
    { match: { size: "xs" }, fixtureCase: "xs/rest/light" },
    { match: { size: "s" }, fixtureCase: "s/rest/light" },
    { match: { size: "m" }, fixtureCase: "m/rest/light" },
    { match: { size: "l" }, fixtureCase: "l/rest/light" },
    { match: { size: "xl" }, fixtureCase: "xl/rest/light" },
    { match: { state: "hover" }, fixtureCase: "m/hover/light" },
    { match: { state: "focus-visible" }, fixtureCase: "m/focus/light" },
    { match: { state: "pressed" }, fixtureCase: "m/pressed/light" },
    { match: { state: "rest" }, fixtureCase: "m/rest/light" },
  ],
  manual: [
    { suffix: "state-layer.color", reason: "The fixture cannot isolate state-layer paint from the slider handle." },
    { suffix: "state-layer.opacity", reason: "The fixture cannot isolate state-layer opacity from the slider handle." },
    { suffix: "handle.width", reason: "The shared table has no handle rule; the fixture reads the painted handle box through the handleInk part." },
    { suffix: "handle.height", reason: "The shared table has no handle rule; the fixture reads the painted handle box through the handleInk part." },
    { suffix: "handle.shape", reason: "The shared table has no handle shape rule; the handle is a full-radius dot." },
    { suffix: "track.height", reason: "The shared table has no track rule; the active and inactive tracks are read as boxes." },
    { suffix: "track.shape", reason: "The shared table has no track shape rule." },
    { suffix: "stop.size", reason: "The shared table has no stop rule; the stop indicators are read through the dot and tick parts." },
    { suffix: "stop.color", reason: "The shared table has no stop rule; the stop indicators are read through the dot and tick parts." },
    { suffix: "active-track.color", reason: "The shared table has no active-track rule; the track paint is read through the active part." },
    { suffix: "inactive-track.color", reason: "The shared table has no inactive-track rule; the track paint is read through the rest part." },
    { suffix: "active-track.height", reason: "The shared table has no active-track rule; the track box is read through the active part." },
    { suffix: "inactive-track.height", reason: "The shared table has no inactive-track rule; the track box is read through the rest part." },
  ],
};

export default tables;
