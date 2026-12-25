import { scenario } from "../../shared/harness.js";
import { createTimePicker } from "../../../../dist/components/timepicker/index.js";

const log = (body) => {
  const line = document.createElement("p");
  line.style.font = "14px monospace";
  body.append(line);
  return (text) => { line.textContent = text; };
};

const watch = (picker, write) => {
  write(`value ${picker.getValue()}`);
  picker.on("input", ({ value, draftValue }) => write(`input: draft ${draftValue}, value ${value}`));
  picker.on("change", ({ value }) => write(`change: ${value}`));
};

// Follow the same pointer outside the field. Leaving a row is not a release.
const diagnoseThrow = (list, write) => {
  list.addEventListener("pointerdown", (down) => {
    if (!down.isPrimary || down.button !== 0) return;
    const owner = new AbortController();
    const options = { capture: true, signal: owner.signal };
    const samePointer = (ev) => ev.pointerId === down.pointerId && ev.pointerType === down.pointerType;
    const moves = [];
    const sample = (ev) => [ev.timeStamp, ev.clientY];
    window.addEventListener("pointermove", (ev) => {
      if (!samePointer(ev) || !moves.length && Math.abs(ev.clientY - down.clientY) < (down.pointerType === "mouse" ? 4 : 8)) return;
      moves.push({ event: sample(ev), coalesced: (ev.getCoalescedEvents?.() ?? []).map(sample) });
    }, options);
    const end = (ev) => {
      if (!samePointer(ev) || (ev.type === "lostpointercapture" && ev.target !== list)) return;
      owner.abort();
      const elapsed = ([time]) => ev.timeStamp - time;
      const recentMoves = moves.filter(({ event }) => elapsed(event) <= 100);
      const old = [sample(down), ...moves.map(({ event }) => event)].filter(point => elapsed(point) <= 100);
      const trail = [sample(down)];
      for (const { event, coalesced } of moves) {
        trail.push(...coalesced);
        const last = trail.at(-1);
        if (last[0] !== event[0] || last[1] !== event[1]) trail.push(event);
      }
      const release = sample(ev);
      if (ev.type === "pointerup" && trail.at(-1)[1] !== release[1]) trail.push(release);
      const last = trail.at(-1);
      const recent = trail.filter(point => elapsed(point) <= 100);
      let start = recent[0];
      if (recent.length < 2 || start[0] >= last[0]) {
        start = trail.slice(0, -1).reverse().find(point =>
          point[0] < last[0] && elapsed(point) <= 150 && point[1] !== last[1],
        );
      }
      const speed = (first, last, minSpan = 0, cap = Infinity) => {
        if ((ev.type !== "pointerup" && ev.type !== "lostpointercapture") || !first || last[0] <= first[0]) return 0;
        const velocity = (first[1] - last[1]) * 1000 / Math.max(minSpan, last[0] - first[0]);
        return Math.round(Math.max(-cap, Math.min(cap, velocity)));
      };
      const target = ev.target instanceof Element ? ev.target.localName + "." + [...ev.target.classList].join(".") : String(ev.target);
      const age = (point) => `${Math.round(elapsed(point))} ms ago at y=${Math.round(point[1])}`;
      const samples = recentMoves.flatMap(({ coalesced }) => coalesced);
      write([
        `${ev.type} → ${target} · capture: ${list.hasPointerCapture(ev.pointerId) ? "held" : "none"}`,
        `Moves in the last 100 ms: ${recentMoves.length} · ${recentMoves.map(({ event }) => age(event)).join(", ") || "none"}`,
        `Coalesced samples in those moves: ${samples.length} · ${samples.map(age).join(", ") || "none"}`,
        `Estimated hand speed: ${speed(start, last, 4, 8000)} px/s · previous estimate: ${speed(old[0], old.at(-1))} px/s`,
      ].join("\n"));
    };
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
      window.addEventListener(type, end, options);
    }
    window.addEventListener("blur", () => owner.abort(), { signal: owner.signal });
  }, { capture: true });
};

/** Inline and modal scroll pickers, in the given section. */
export const mountScroll = (parent) => {
  for (const format of ["12h", "24h"]) {
    scenario(parent, {
      title: `Scroll, inline, ${format}`,
      lookFor: "Swipe, drag with the mouse, use the wheel, click the value above or below, or focus a field and press Down and Up.",
      expected: "Values snap to the centre and wrap. The keyboard icon goes to typing and back. Each choice changes the value.",
      mount: (body) => {
        body.style.maxWidth = "320px";
        const picker = createTimePicker({ type: "scroll", inline: true, format, value: format === "12h" ? "07:00" : "19:07" });
        body.append(picker.element);
        watch(picker, log(body));
      },
    });
  }
  scenario(parent, {
    title: "Scroll, mouse-throw diagnostics",
    lookFor: "Flick the hour field up and release the mouse outside it, or release pointer capture mid-flick. Then drag, stop past 100 ms, and release.",
    expected: "A flick keeps moving after release — including when pointer capture is lost mid-flick before pointerup. A stopped drag settles on the nearest value. The readout shows which samples reached the field.",
    mount: (body) => {
      body.id = "mouse-throw-diagnostics";
      const picker = createTimePicker({ type: "scroll", inline: true, value: "07:46" });
      picker.element.style.maxWidth = "320px";
      body.append(picker.element);
      const readout = document.createElement("pre");
      readout.style.whiteSpace = "pre-wrap";
      readout.setAttribute("aria-live", "polite");
      readout.textContent = "Release a drag to see the pointer samples.";
      body.append(readout);
      void (async () => {
        let list = null;
        for (let attempt = 0; attempt < 500 && !list; attempt++) {
          list = picker.element.querySelector(".mtrl-time-picker__hours .mtrl-scroll-field__list");
          if (!list) await new Promise(resolve => setTimeout(resolve, 0));
        }
        if (list) diagnoseThrow(list, (text) => { readout.textContent = text; });
      })();
    },
  });
  scenario(parent, {
    title: "Scroll, inline, wide",
    lookFor: "The two fields in a wide pane.",
    expected: "The fields share the width evenly.",
    mount: (body) => {
      const picker = createTimePicker({ type: "scroll", inline: true, value: "07:00" });
      picker.element.style.width = "560px";
      body.append(picker.element);
    },
  });
  scenario(parent, {
    title: "Scroll, inline, 09:30 to 17:45 in quarter hours",
    lookFor: "Scroll past the ends of the range, and switch AM and PM.",
    expected: "Values out of reach are dimmed, and a field let go on one goes to the nearest that can be picked.",
    mount: (body) => {
      body.style.maxWidth = "320px";
      const picker = createTimePicker({ type: "scroll", inline: true, value: "10:15", minTime: "09:30", maxTime: "17:45", minuteStep: 15 });
      body.append(picker.element);
      watch(picker, log(body));
    },
  });
  scenario(parent, {
    title: "Scroll, inline, disabled",
    lookFor: "Try to scroll and Tab to it.",
    expected: "Nothing moves and nothing takes focus.",
    mount: (body) => {
      body.style.maxWidth = "320px";
      body.append(createTimePicker({ type: "scroll", inline: true, value: "07:00", disabled: true }).element);
    },
  });
  for (const format of ["12h", "24h"]) {
    scenario(parent, {
      title: `Scroll, modal, ${format}`,
      lookFor: "Open it, choose a time, then OK or Cancel.",
      expected: format === "12h" ? "304 by 200 px. OK changes the value once; Cancel keeps it." : "240 px wide, no AM and PM.",
      mount: (body) => {
        const open = document.createElement("button");
        open.type = "button";
        open.textContent = "Open";
        const picker = createTimePicker({ type: "scroll", format, value: "19:07" });
        open.addEventListener("click", () => picker.open());
        body.append(open, picker.element);
        watch(picker, log(body));
      },
    });
  }
  scenario(parent, {
    title: "Scroll, inline, right to left and at zoom 0.75",
    lookFor: "Drag a field.",
    expected: "The fields stay left to right, AM and PM come first from the left, and the value follows the pointer.",
    mount: (body) => {
      body.dir = "rtl";
      body.style.zoom = "0.75";
      body.style.maxWidth = "320px";
      body.append(createTimePicker({ type: "scroll", inline: true, value: "07:00" }).element);
    },
  });
};
