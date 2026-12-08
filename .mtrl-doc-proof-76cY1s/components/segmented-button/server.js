const KEY = Symbol.for("mtrl.ssr");
const frameworks = ["react", "vue", "solid", "svelte"];
const answered = new WeakSet();
const noShadow = (framework, args) => framework === "vue" || framework === "svelte" ? "" : framework === "solid" ? args[1] : undefined;
const answer = (framework, render) => {
    const wrapped = (tag, ...args) => tag === `${String(args[args.length - 1])}-segmented-button` ? noShadow(framework, args) : render(tag, ...args);
    answered.add(wrapped);
    return wrapped;
};
function install(bridge) {
    if (answered.has(bridge))
        return;
    answered.add(bridge);
    for (const framework of frameworks) {
        let current = bridge[framework];
        if (current && !answered.has(current))
            current = answer(framework, current);
        Object.defineProperty(bridge, framework, {
            configurable: true,
            enumerable: true,
            get: () => current,
            set: (next) => {
                current = next && !answered.has(next) ? answer(framework, next) : next;
            },
        });
    }
}
const globals = globalThis;
const existing = globals[KEY];
if (existing && typeof existing === "object") {
    install(existing);
}
else {
    let bridge;
    Object.defineProperty(globals, KEY, {
        configurable: true,
        enumerable: true,
        get: () => bridge,
        set: (next) => {
            bridge = next;
            if (next && typeof next === "object")
                install(next);
        },
    });
}
export {};
