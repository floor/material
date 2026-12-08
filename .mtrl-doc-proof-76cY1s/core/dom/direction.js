import { isServerDocument } from "./server-document.js";
import { PREFIX } from "../config.js";
import { shadowHost } from "./shadow-host.js";
const observers = new WeakMap();
const created = new WeakMap();
const WATCH = {
    attributes: true,
    attributeFilter: ["dir"],
    childList: true,
    subtree: true,
};
const noop = () => { };
const waiting = new Set();
const WAITING_CHECKS = 16;
const WAITING_STEP = 256;
let waitingPass;
let waitingAgain = false;
let finishing = false;
const checkWaiting = (limit) => {
    while (limit--) {
        if (!waitingPass) {
            if (!waitingAgain)
                return;
            waitingAgain = false;
            if (!waiting.size)
                return;
            waitingPass = waiting.values();
        }
        const next = waitingPass.next();
        if (next.done) {
            waitingPass = undefined;
            continue;
        }
        const element = next.value.deref();
        if (element?._m === 1 && element.isConnected)
            readFactory(element);
        if (element?._m !== 1)
            waiting.delete(next.value);
    }
};
const finishWaiting = () => {
    if (finishing || typeof MessageChannel !== "function")
        return;
    finishing = true;
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
        checkWaiting(WAITING_STEP);
        if (waitingPass || waitingAgain)
            port2.postMessage(0);
        else {
            finishing = false;
            port1.close();
            port2.close();
        }
    };
    port2.postMessage(0);
};
const found = new Set();
let readHosts;
let report;
const reflect = (element, rtl, ltr) => {
    element.classList.toggle(PREFIX + "-rtl", rtl);
    element.classList.toggle(PREFIX + "-ltr", ltr);
    report?.(element, rtl);
};
const watch = (element) => {
    const owner = element.ownerDocument;
    let observer = observers.get(owner);
    if (!observer) {
        observers.set(owner, (observer = new MutationObserver(onRecords)));
        observer.observe(owner.documentElement, WATCH);
    }
    let root = element.getRootNode();
    for (let host = shadowHost(root); host; host = shadowHost(root)) {
        if (!observers.has(root) && !host._h) {
            observers.set(root, observer);
            observer.observe(root, WATCH);
        }
        root = host.getRootNode();
    }
};
let locations;
export const onFactoryLocation = (element, callback) => {
    const listeners = locations ??= new WeakMap();
    listeners.set(element, callback);
    report = tell;
    return () => { listeners.delete(element); };
};
const readFactory = (element) => {
    watch(element);
    const nearest = element.closest("[dir]");
    const dir = nearest?.getAttribute("dir");
    element._m = 2;
    reflect(element, dir === "rtl", dir === "ltr" && !!nearest?.closest("[dir=rtl]"));
};
const settle = (owner) => {
    const fresh = created.get(owner);
    created.delete(owner);
    fresh?.forEach((element) => {
        if (element._m !== 1)
            return;
        if (!element.isConnected)
            waiting.add((element._p = new WeakRef(element)));
        else if (!observers.has(element.getRootNode()))
            readFactory(element);
    });
};
const sweep = (node) => {
    if (node.nodeType !== 1 || !node.isConnected)
        return;
    if (node._m)
        found.add(node);
    if (!node.firstElementChild)
        return;
    const walker = node.ownerDocument.createTreeWalker(node, 1);
    for (let current = walker.nextNode(); current; current = walker.nextNode()) {
        if (current._m)
            found.add(current);
    }
};
function onRecords(records) {
    let flipped = false;
    for (const record of records) {
        if (record.type === "attributes") {
            flipped = true;
            sweep(record.target);
        }
        else {
            const added = record.addedNodes;
            for (let index = 0; index < added.length; index++)
                sweep(added[index]);
            const removed = record.removedNodes;
            for (let index = 0; index < removed.length; index++)
                sweep(removed[index]);
        }
    }
    found.forEach((element) => element._m && readFactory(element));
    found.clear();
    if (waiting.size) {
        waitingAgain = true;
        checkWaiting(WAITING_CHECKS);
        if (waitingPass || waitingAgain)
            finishWaiting();
    }
    settle(records[0].target.ownerDocument);
    readHosts?.(records, flipped);
}
const hosts = /* @__PURE__ */ new WeakMap();
const groups = /* @__PURE__ */ new Set();
const groupFor = (owner) => {
    const existing = hosts.get(owner);
    if (existing)
        return existing;
    const group = Object.assign(new Set(), { owner });
    groups.add(group.ref = new WeakRef(group));
    hosts.set(owner, group);
    return group;
};
const AUTO = "[dir=auto i]";
let autoHosts = 0;
const underAuto = (element, auto) => {
    if (auto !== !!element._a) {
        element._a = auto;
        autoHosts += auto ? 1 : -1;
    }
};
const readHost = (element, rtl) => {
    if (rtl === undefined) {
        rtl = typeof getComputedStyle === "function" && getComputedStyle(element).direction === "rtl";
        let auto = false;
        for (let node = element; node && !auto; node = shadowHost(node.getRootNode())) {
            auto = !!node.closest(AUTO);
        }
        underAuto(element, auto);
    }
    return rtl ? 2 : element.closest("[dir=rtl]") ? 3 : 1;
};
const flush = (ref, frame) => {
    const group = ref.deref();
    if (!group || group.frame !== frame || !group.pending)
        return;
    const { owner, pending } = group;
    group.pending = undefined;
    for (const host of pending) {
        if (host._v === 0 && host.ownerDocument === owner)
            host._v = host.isConnected ? readHost(host) : undefined;
    }
    for (const host of pending) {
        const value = host._v;
        if (value && host.ownerDocument === owner) {
            host._v = undefined;
            if (host.isConnected)
                reflect(host, value === 2, value === 3);
        }
    }
};
const schedule = (group) => {
    const { owner } = group;
    const view = owner.defaultView;
    const frame = owner.readyState === "loading" && !owner.hidden && view?.requestAnimationFrame;
    if (group.pending) {
        if (!group.frame || frame)
            return;
    }
    else
        group.pending = new Set();
    group.frame = !!frame;
    const run = flush.bind(null, group.ref, !!frame);
    if (frame)
        frame.call(view, run);
    else
        queueMicrotask(run);
};
const readChangedHosts = (records, flipped) => {
    if (!flipped && !(autoHosts && records.some(record => record.target.closest?.(AUTO))))
        return;
    for (const ref of groups) {
        const group = ref.deref();
        if (!group) {
            groups.delete(ref);
            continue;
        }
        for (const host of group) {
            if (!host.isConnected || (!flipped && !host._a))
                continue;
            const owner = host.ownerDocument;
            const current = owner === group.owner ? group : groupFor(owner);
            if (!current.pending || current.frame && current !== group)
                schedule(current);
            host._v = 0;
            current.pending.add(host);
        }
        if (group.frame && group.pending)
            schedule(group);
    }
};
export function trackDirection(element, semantic) {
    element._h = true;
    if (typeof MutationObserver !== "function" || !element.isConnected)
        return noop;
    const owner = element.ownerDocument;
    let group = groupFor(owner);
    group.add(element);
    readHosts = readChangedHosts;
    watch(element);
    let rtl;
    if (semantic === true && owner.readyState) {
        try {
            rtl = element.matches(":dir(rtl)");
        }
        catch { }
    }
    const value = readHost(element, rtl);
    if (rtl === undefined)
        reflect(element, value === 2, value === 3);
    else {
        element.classList.toggle(PREFIX + "-rtl", value === 2);
        element.classList.toggle(PREFIX + "-ltr", value === 3);
        if (!group.pending || group.frame && (owner.hidden || owner.readyState !== "loading"))
            schedule(group);
        element._v = 0;
        group.pending.add(element);
    }
    return () => {
        if (!group)
            return;
        group.delete(element);
        group.pending?.delete(element);
        group = undefined;
        element._v = undefined;
        underAuto(element, false);
    };
}
export const trackFactoryDirection = (element) => {
    if (typeof MutationObserver !== "function" || isServerDocument(element.ownerDocument))
        return noop;
    element._m = 1;
    if (element.isConnected)
        readFactory(element);
    else {
        watch(element);
        const owner = element.ownerDocument;
        let fresh = created.get(owner);
        if (!fresh) {
            created.set(owner, (fresh = []));
            queueMicrotask(() => settle(owner));
        }
        fresh.push(element);
    }
    return () => {
        element._m = 0;
        waiting.delete(element._p);
    };
};
const callListener = (callback, rtl) => {
    try {
        callback(rtl);
    }
    catch (error) {
        if (typeof reportError === "function")
            reportError(error);
        else
            queueMicrotask(() => { throw error; });
    }
};
const tell = (element, rtl) => {
    const location = locations?.get(element);
    if (location)
        callListener(location, rtl);
    if (!element._c || rtl === element._r)
        return;
    element._r = rtl;
    element._c.forEach((callback) => callListener(callback, rtl));
    if (waiting.size) {
        waitingAgain = true;
        finishWaiting();
    }
};
export const onDirectionChange = (element, callback) => {
    report = tell;
    if (!element._c)
        element._r = element.classList.contains(PREFIX + "-rtl");
    const callbacks = element._c || (element._c = new Set());
    callbacks.add(callback);
    return () => callbacks.delete(callback);
};
