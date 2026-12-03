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
