import { createSlideElement } from "../features/slides.js";
import { getHTMLPolicy } from "../../../core/dom/html.js";
const KEPT = 24;
export const PREVIEW_STYLE = "data-mtrl-carousel-preview";
const transformOf = (start, sign, vertical) => vertical ? `translate3d(0, ${start}px, 0)` : `translate3d(${start * sign}px, 0, 0)`;
const insetOf = (inset, vertical) => vertical ? `${inset}px 0` : `0 ${inset}px`;
const clipOf = (inset, vertical, corner) => inset > 0 ? `inset(${insetOf(inset, vertical)} round ${corner})` : "";
const check = (slide) => {
    const { content } = slide;
    if (typeof content === "string") {
        if (content)
            getHTMLPolicy()?.sanitize(content);
    }
    else if (content !== undefined && typeof content?.nodeType !== "number") {
        throw new TypeError("A carousel slide's content is a string or a node");
    }
    return slide;
};
const toRecord = (slide) => ({ slide: check(slide), index: 0, occurrence: 0, element: null, told: null });
const loadingOf = ({ slide, index }) => slide.loading ?? (index === 0 ? "eager" : "lazy");
const sameContent = (server, client) => {
    if (server.nodeType !== client.nodeType || server.nodeName !== client.nodeName)
        return false;
    if (client.nodeType !== 1)
        return server.isEqualNode(client);
    const a = server;
    const b = client;
    const attrs = Array.from(a.attributes).filter(attr => attr.name !== "part");
    return attrs.length === b.attributes.length && attrs.every(attr => b.getAttribute(attr.name) === attr.value)
        && sameChildren(a, b);
};
const sameChildren = (a, b) => a.childNodes.length === b.childNodes.length && Array.from(a.childNodes).every((node, i) => sameContent(node, b.childNodes[i]));
export const createSlides = (host, { config, vertical, corner, onChange }, adopted) => {
    const prefix = host.getClass("carousel");
    const scroller = document.createElement("div");
    scroller.className = `${prefix}__scroller`;
    const track = document.createElement("div");
    track.className = `${prefix}__track`;
    const layer = document.createElement("div");
    layer.className = `${prefix}__layer`;
    track.appendChild(layer);
    scroller.appendChild(track);
    host.element.appendChild(scroller);
    const insetProperty = `--${config.prefix}-carousel-inset`;
    const fadeProperty = `--${config.prefix}-carousel-fade`;
    let records = [];
    let mounted = [];
    let kept;
    let current = [];
    const placement = { start: 0, inset: 0, fade: 1, offscreen: false };
    const make = (record) => createSlideElement(prefix, { ...record.slide, loading: loadingOf(record) }, record.index);
    const nameOf = ({ slide, index }) => {
        const name = slide.title?.trim() || slide.alt?.trim();
        return `${name ? `${name}, ` : ""}${index + 1} of ${records.length}`;
    };
    const label = (record) => {
        const { element, index } = record;
        if (!element)
            return;
        element.dataset.index = String(index);
        element.setAttribute("aria-label", nameOf(record));
        element.querySelector(`.${host.getClass("carousel")}__image`)?.setAttribute("loading", loadingOf(record));
    };
    const drop = (record) => {
        kept?.delete(record);
        record.element?.remove();
        record.element = null;
    };
    const mount = (record) => {
        if (!kept?.delete(record))
            record.element = make(record);
        record.told = null;
        record.origin = 0;
        label(record);
    };
    const unmount = (record) => {
        record.element.remove();
        (kept ??= new Set()).add(record);
        if (kept.size > KEPT)
            drop(kept.values().next().value);
    };
    const reconcile = (first, last, endless, pins) => {
        const next = [first, last, ...pins];
        if (next.every((value, i) => value === current[i]))
            return false;
        current = next;
        const count = records.length;
        const wanted = new Set();
        for (let at = endless ? first : Math.max(0, first); at <= (endless ? last : Math.min(count - 1, last)); at++) {
            const record = records[((at % count) + count) % count];
            record.occurrence = at;
            wanted.add(record);
        }
        for (const pin of pins) {
            if (!pin || wanted.has(pin) || records[pin.index] !== pin)
                continue;
            pin.occurrence = endless ? pin.index + count * Math.round(((first + last) / 2 - pin.index) / count) : pin.index;
            wanted.add(pin);
        }
        let changed = false;
        for (const record of mounted) {
            if (wanted.has(record))
                continue;
            unmount(record);
            changed = true;
        }
        const before = mounted;
        mounted = [...wanted].sort((a, b) => a.occurrence - b.occurrence);
        for (const record of mounted) {
            if (before.includes(record))
                continue;
            mount(record);
            changed = true;
        }
        if (!changed && mounted.every((record, i) => record === before[i]))
            return false;
        const stay = mounted.filter((record) => before.includes(record));
        const pivot = Math.max(0, mounted.indexOf(pins[0] && wanted.has(pins[0]) ? pins[0] : stay[stay.length >> 1]));
        const put = (i) => {
            const element = mounted[i].element;
            const after = mounted[i + 1]?.element ?? null;
            if (element.parentNode !== layer || element.nextSibling !== after)
                layer.insertBefore(element, after);
        };
        if (mounted.length && mounted[pivot].element.parentNode !== layer)
            layer.append(mounted[pivot].element);
        for (let i = mounted.length - 1; i > pivot; i--)
            put(i);
        for (let i = pivot - 1; i >= 0; i--)
            put(i);
        return true;
    };
    const placeOne = (record, layout, sign, shown) => {
        const element = record.element;
        let { told } = record;
        if (!told) {
            told = record.told = [NaN, NaN, NaN, NaN];
            element.style[vertical ? "height" : "width"] = `${layout.itemSize}px`;
            element.style[vertical ? "width" : "height"] = "";
            const origin = vertical ? 0 : record.origin ?? 0;
            element.style.left = sign < 0 ? "auto" : origin ? `${origin}px` : "";
            element.style.right = sign < 0 ? `${origin}px` : "";
        }
        const { start, inset, fade, offscreen } = placement;
        const hidden = offscreen && !shown ? 1 : 0;
        if (told[3] !== hidden) {
            told[3] = hidden;
            element.style.visibility = hidden ? "hidden" : "";
        }
        if (hidden)
            return;
        if (told[0] !== start) {
            told[0] = start;
            element.style.transform = transformOf(start - (vertical ? 0 : record.origin ?? 0), sign, vertical);
        }
        if (told[1] !== inset) {
            told[1] = inset;
            element.style.clipPath = clipOf(inset, vertical, corner);
            element.style.setProperty(insetProperty, insetOf(inset, vertical));
        }
        if (told[2] !== fade) {
            told[2] = fade;
            element.style.setProperty(fadeProperty, fade.toFixed(3));
        }
    };
    const reindex = () => {
        current = [];
        records.forEach((record, index) => { record.index = index; });
        mounted.forEach(label);
    };
    const changed = () => {
        reindex();
        onChange();
    };
    const place = (index) => index !== undefined && index >= 0 && index <= records.length ? index : records.length;
    const api = {
        addSlide: (slide, index) => api.addSlides([slide], index),
        addSlides(added, index) {
            if (!added.length)
                return api;
            const made = added.map(toRecord);
            records.splice(place(index), 0, ...made);
            changed();
            return api;
        },
        removeSlide(index) {
            const [record] = index >= 0 ? records.splice(index, 1) : [];
            if (!record)
                return api;
            record.index = -1;
            mounted = mounted.filter((other) => other !== record);
            reindex();
            drop(record);
            onChange();
            return api;
        },
        updateSlide(index, slide) {
            const record = records[index];
            if (!record)
                return api;
            record.slide = check(slide);
            record.element?.replaceChildren(...make(record).childNodes);
            label(record);
            return api;
        },
        getSlide: (index) => records[index]?.slide ?? null,
        getCount: () => records.length,
        getElements: () => mounted.map(({ element }) => element),
    };
    records = (config.slides ?? []).map(toRecord);
    reindex();
    if (adopted) {
        for (const element of adopted) {
            const index = Number(element.dataset.index);
            const record = records[index];
            if (!record || record.element || String(index) !== element.dataset.index
                || element.localName !== "div" || element.className !== `${prefix}__item`
                || element.getAttribute("role") !== "group" || element.getAttribute("aria-roledescription") !== "slide"
                || element.tabIndex !== 0)
                continue;
            const expected = make(record);
            if (!sameChildren(element, expected))
                element.replaceChildren(...expected.childNodes);
            record.element = element;
            label(record);
            layer.append(element);
            mounted.push(record);
        }
    }
    return {
        api,
        scroller,
        layer,
        nameOf,
        records,
        recordOf(target) {
            return mounted.find(({ element }) => element.contains(target)) ?? null;
        },
        draw(layout, position, sign, pins, preview) {
            let [first, last] = layout.range(position);
            if (preview && last - first + 1 > preview.limit) {
                const occurrence = layout.stops.bounds ? preview.index
                    : preview.index + records.length * Math.round(((first + last) / 2 - preview.index) / records.length);
                first = Math.max(first, Math.min(last - preview.limit + 1, occurrence - Math.floor(preview.limit / 2)));
                last = first + preview.limit - 1;
            }
            const changed = reconcile(first, last, !layout.stops.bounds, pins);
            const at = layout.place(position);
            for (const record of mounted) {
                at(record.occurrence, placement);
                if (!record.told && sign > 0 && record.origin && Math.abs(placement.start - record.origin) <= 0.5)
                    record.origin = 0;
                placeOne(record, layout, sign, pins.includes(record));
            }
            return changed;
        },
        anchor(rtl) {
            if (vertical)
                return;
            for (const record of mounted) {
                const value = Number.parseFloat(getComputedStyle(record.element)[rtl ? "right" : "left"]);
                if (Number.isFinite(value))
                    record.origin = value;
            }
        },
        invalidate(clearOrigin = false) {
            current = [];
            for (const record of mounted) {
                record.told = null;
                if (clearOrigin)
                    record.origin = 0;
            }
        },
        clear() {
            reconcile(0, -1, false, []);
        },
    };
};
