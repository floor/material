import assert from "node:assert/strict";
import type { ProgressComponent, ProgressConfig } from "../../src/components/progress/types";
import { createConformanceHarness, fixtureEngine, type Case } from "./measure";
import { fieldProperties,part,runFieldFixture } from "./field-fixture";

type Config={
  variant:NonNullable<ProgressConfig["variant"]>;
  shape:NonNullable<ProgressConfig["shape"]>;
  state:"determinate"|"indeterminate";
  direction:"ltr"|"rtl";
  value?:number;
  size?:number;
  probe?:"strokes"|"wave";
  thickness?:ProgressConfig["thickness"];
  stop?:boolean;
  disabled?:boolean;
};

const mount:Case["mount"]=(mtrl,host,data)=>{
  const options=data as Config;
  const page=window as Window & { measuredProgress?:ProgressComponent };
  page.measuredProgress?.destroy();
  document.documentElement.dir=options.direction;
  host.style.cssText="width:min(360px,calc(100vw - 48px));min-height:80px";
  const create=mtrl.createProgress as unknown as (config:ProgressConfig)=>ProgressComponent;
  const progress=create({
    variant:options.variant,shape:options.shape,value:options.value ?? 50,
    indeterminate:options.state==="indeterminate",showLabel:false,
    size:options.size,thickness:options.thickness, showStopIndicator:options.stop,disabled:options.disabled,
    ariaLabel:"Upload",
  });
  if (options.probe === "wave" && options.state === "determinate") {
    // Sample a fixed wave phase so the circular peak interpolation repeats.
    progress.element.style.setProperty("--mtrl-progress-wave-speed", "0");
  }
  host.append(progress.element);
  page.measuredProgress=progress;
  if (!options.probe) return;

  const canvas = progress.element.querySelector("canvas")!;
  const ctx = canvas.getContext("2d")!;
  const circular = options.variant === "circular";
  // Pass the drawing readings through the fixture's existing part reader so
  // the matrix can use its regular per-engine and per-theme comparisons.
  const record = (key: string, value: string) => canvas.style.setProperty(`--conformance-${key}`, value);
  const length = (key: string, value: number) => record(key, `${value}px`);
  const shape = (key: string, cap: CanvasLineCap) => record(key, cap === "round" ? "CornerFull" : cap);

  type Point = [number, number];
  type Arc = { x: number; y: number; radius: number; start: number; end: number };
  type Stroke = { points: Point[]; arc?: Arc; width: number; cap: CanvasLineCap; color: string };
  let points: Point[] = [];
  let arc: Arc | undefined;
  let track: Stroke | undefined;
  let waveRead = false;
  const clear = ctx.clearRect.bind(ctx);
  const begin = ctx.beginPath.bind(ctx);
  const move = ctx.moveTo.bind(ctx);
  const line = ctx.lineTo.bind(ctx);
  const drawArc = ctx.arc.bind(ctx);
  const stroke = ctx.stroke.bind(ctx);
  const fill = ctx.fill.bind(ctx);
  ctx.clearRect = (x, y, width, height) => {
    track = undefined;
    clear(x, y, width, height);
  };
  ctx.beginPath = () => {
    points = [];
    arc = undefined;
    begin();
  };
  ctx.moveTo = (x, y) => { points.push([x, y]); move(x, y); };
  ctx.lineTo = (x, y) => { points.push([x, y]); line(x, y); };
  ctx.arc = (x, y, radius, start, end, counterclockwise) => {
    arc = { x, y, radius, start, end };
    drawArc(x, y, radius, start, end, counterclockwise);
  };
  ctx.stroke = () => {
    const active: Stroke = { points, arc, width: ctx.lineWidth, cap: ctx.lineCap, color: String(ctx.strokeStyle) };
    if (options.probe === "wave") {
      if (!waveRead && points.length > 4) {
        const centre = track?.arc;
        if (!circular || centre) {
          let previousAngle = 0;
          let travelled = 0;
          const samples = points.map(([x, y], i) => {
            if (!centre) return { position: x, height: y };
            const angle = Math.atan2(y - centre.y, x - centre.x);
            if (i) travelled += (angle - previousAngle + 2 * Math.PI) % (2 * Math.PI);
            previousAngle = angle;
            return { position: travelled * centre.radius, height: Math.hypot(x - centre.x, y - centre.y) };
          });
          // Use interior crests, with a parabolic interpolation for circular
          // paths whose renderer steps can fall on either side of the peak.
          const peaks: number[] = [];
          for (let i = 2; i < samples.length - 2; i++) {
            const left = samples[i - 1]!, crest = samples[i]!, right = samples[i + 1]!;
            if (crest.height <= left.height || crest.height < right.height) continue;
            const curvature = left.height + right.height - 2 * crest.height;
            peaks.push(crest.position + (left.height - right.height) / (2 * curvature) * (right.position - crest.position));
          }
          if (peaks.length >= 2) {
            const heights = samples.map(sample => sample.height);
            const amplitude = (Math.max(...heights) - Math.min(...heights)) / 2;
            const wavelength = (peaks.at(-1)! - peaks[0]!) / (peaks.length - 1);
            // Report wave geometry to a tenth of a CSS pixel because the
            // circular curve is sampled as a sequence of straight segments.
            length("waveAmplitude", Math.round(amplitude * 10) / 10);
            length("waveWavelength", Math.round(wavelength * 10) / 10);
            waveRead = true;
          }
        }
      }
    }
    if (track && options.state === "determinate") {
      length("activeThickness", active.width);
      length("trackThickness", track.width);
      record("activeColor", active.color);
      record("trackColor", track.color);
      shape("activeShape", active.cap);
      shape("trackShape", track.cap);
      const end = active.points.at(-1);
      let centrelineGap: number;
      if (track.arc) {
        const { x, y, start, radius } = track.arc;
        const activeEnd = active.arc?.end ?? Math.atan2(end![1] - y, end![0] - x);
        const turn = 2 * Math.PI;
        centrelineGap = ((start - activeEnd + turn) % turn) * radius;
      } else {
        centrelineGap = track.points[0]![0] - end![0];
      }
      const capExtension = (item: Stroke) => item.cap === "butt" ? 0 : item.width / 2;
      length("trackGap", centrelineGap - capExtension(active) - capExtension(track));
    }
    track = active;
    stroke();
  };
  ctx.fill = () => {
    if (options.state === "determinate" && arc) {
      length("stopSize", 2 * arc.radius);
      length("stopTrailing", canvas.width / ctx.getTransform().a - arc.x - arc.radius);
      record("stopColor", String(ctx.fillStyle));
      record("stopShape", arc.end - arc.start >= 2 * Math.PI ? "CornerFull" : "Partial arc");
    }
    fill();
  };
  // Capture a draw after mounting, including for flat indicators that do not
  // have a frame loop. Later redraws also capture the applied theme palette.
  progress.setValue(options.value ?? 50, false);
};

const canvas=part("canvas",".mtrl-progress canvas");
const parts=[
  part("root",".mtrl-progress"),{...canvas,bitmap:true},
  part("progressbar",".mtrl-progress[role='progressbar'][aria-label='Upload']"),
  part("value",".mtrl-progress[aria-valuenow]"),
  part("disabled",".mtrl-progress[aria-disabled='true']"),
];
const cases:Case[]=[];
const canvasProperties = [
  "activeThickness", "trackThickness", "trackGap", "activeColor", "trackColor", "stopColor",
  "activeShape", "trackShape", "stopShape", "stopSize", "stopTrailing", "waveAmplitude", "waveWavelength",
].map(name => `--conformance-${name}`);
for(const variant of ["linear","circular"] as const)for(const shape of ["flat","wavy"] as const){
  const add=(id:string,custom:Partial<Config>,scheme:"light"|"dark"="light",density=0)=>{
    const config:Config={variant,shape,state:"determinate",direction:"ltr",...custom};
    const animated = shape === "wavy" || config.state === "indeterminate";
    const measuringIndeterminateWave = config.probe === "wave" && config.state === "indeterminate";
    cases.push({id:`${variant}/${shape}/${id}`,mount,config,
      // Animated bitmaps cannot satisfy the harness's stability check.
      parts:animated ? parts.map(part => ({...part,bitmap:false})) : parts,scheme,density,
      before:measuringIndeterminateWave ? 600 : 240,
      properties:[...fieldProperties,"transitionDuration",...(config.probe ? canvasProperties : [])]});
  };
  for(const scheme of ["light","dark"] as const){
    add(`half/${scheme}`,{probe:shape === "flat" ? "strokes" : "wave"},scheme);
    add(`quarter/${scheme}`,{value:25},scheme);
    add(`indeterminate/${scheme}`,{state:"indeterminate"},scheme);
  }
  if (shape === "wavy" && variant === "linear") {
    add("indeterminate/geometry", {state:"indeterminate",probe:"wave"});
  }
  // The Measurements diagrams pair 8px strokes with 44px flat and 52px
  // wavy circular containers. Linear samples derive their height from stroke and wave.
  // The thick circular size token is 52dp, so it has its own flat case.
  if (variant === "circular" && shape === "flat") {
    add("thick-size", { thickness: "thick", size: 52, probe: "strokes" });
  }
  add("thick-example", {
    thickness:8,
    size:variant === "circular" ? (shape === "flat" ? 44 : 52) : undefined,
    probe:shape === "flat" ? "strokes" : "wave",
  });
  add("zero",{value:0});
  add("full",{value:100});
  add("rtl",{direction:"rtl"});
  add("no-stop",{stop:false});
  add("custom-thickness",{thickness:8});
  add("disabled",{disabled:true});
  for(const d of [-1,-2,-3])add(`density/${d}`,{},"light",d);
}
async function measureWaves() {
  const engine = fixtureEngine();
  const harness = await createConformanceHarness({ component: "progress", engine });
  try {
    const { records, flat } = await harness.page.evaluate(async () => {
      const create = (window as unknown as {mtrl: {
        createProgress: (config: ProgressConfig) => ProgressComponent;
      }}).mtrl.createProgress;
      const host = document.querySelector<HTMLElement>("#mount")!;
      host.style.width = "360px";
      const results = [];
      for (const config of [
        { variant: "linear", indeterminate: false, size: undefined },
        { variant: "linear", indeterminate: true, size: undefined },
        { variant: "circular", indeterminate: false, size: 40 },
        { variant: "circular", indeterminate: false, size: 48 },
      ] as const) {
        const progress = create({ ...config, shape: "wavy", value: 50 });
        host.replaceChildren(progress.element);
        const canvas = progress.element.querySelector("canvas")!;
        const context = canvas.getContext("2d")!;
        const moveTo = context.moveTo.bind(context);
        const lineTo = context.lineTo.bind(context);
        const stroke = context.stroke.bind(context);
        let points: [number, number][] = [];
        let path: [number, number][] = [];
        let cap = "";
        let width = 0;
        // Observe the coordinates sent to the live canvas before rasterisation
        // rounds the peaks. The original drawing calls still execute.
        context.moveTo = (x, y) => { points = [[x, y]]; moveTo(x, y); };
        context.lineTo = (x, y) => { points.push([x, y]); lineTo(x, y); };
        context.stroke = () => {
          if (points.length > 20 && (!config.indeterminate || points.length >= path.length)) {
            path = points;
            cap = context.lineCap;
            width = context.lineWidth;
          }
          points = [];
          stroke();
        };
        await new Promise(resolve => setTimeout(resolve, 900));
        const circular = config.variant === "circular";
        const cx = canvas.getBoundingClientRect().width / 2;
        const cy = canvas.getBoundingClientRect().height / 2;
        const positions = path.map(([x,y]) => circular ? Math.atan2(y-cy,x-cx) : x);
        const values = path.map(([x,y]) => circular ? Math.hypot(x-cx,y-cy) : y);
        const amplitude = (Math.max(...values)-Math.min(...values))/2;
        const radius = (Math.max(...values)+Math.min(...values))/2;
        const peaks: number[] = [];
        let offset = 0;
        for (let i = 1; i + 1 < values.length; i++) {
          if (circular && positions[i]! < positions[i-1]! - Math.PI) offset += 2*Math.PI;
          if (values[i]! <= values[i-1]! || values[i]! < values[i+1]!) continue;
          peaks.push(circular ? (positions[i]!+offset)*radius : positions[i]!);
        }
        const wavelength = peaks.length >= 2 ? (peaks.at(-1)!-peaks[0]!)/(peaks.length-1) : 0;
        progress.destroy();
        results.push({ ...config, amplitude, wavelength, cap, width, peaks: peaks.length });
      }
      const flat = [];
      for (const variant of ["linear", "circular"] as const) {
        const progress = create({ variant, shape: "flat", value: 50 });
        host.replaceChildren(progress.element);
        await new Promise(resolve => setTimeout(resolve, 250));
        const canvas = progress.element.querySelector("canvas")!;
        const context = canvas.getContext("2d")!;
        const begin = context.beginPath.bind(context);
        const move = context.moveTo.bind(context);
        const line = context.lineTo.bind(context);
        const arc = context.arc.bind(context);
        const stroke = context.stroke.bind(context);
        const fill = context.fill.bind(context);
        let segment: number[] = [];
        const paint: { width: number; cap: string; path: number[] }[] = [];
        let endpoint: number[] = [];
        context.beginPath = () => { segment = []; begin(); };
        context.moveTo = (x, y) => { segment = [x, y]; move(x, y); };
        context.lineTo = (x, y) => { segment.push(x, y); line(x, y); };
        context.arc = (x, y, radius, start, end, counterclockwise) => {
          segment = [x, y, radius, start, end];
          arc(x, y, radius, start, end, counterclockwise);
        };
        context.stroke = () => {
          paint.push({ width: context.lineWidth, cap: context.lineCap, path: segment });
          stroke();
        };
        context.fill = () => { if (segment.length === 5) endpoint = segment; fill(); };
        progress.setValue(49, false);
        paint.length = 0;
        progress.setValue(50, false);
        await new Promise(resolve => setTimeout(resolve, 180));
        const segments = paint.filter(p => p.path.length === (variant === "linear" ? 4 : 5));
        const [track, active] = segments.slice(-2);
        if (!active || !track) throw new Error(`Missing ${variant} canvas segments (${paint.length} captured strokes)`);
        const capInset = (active.width + track.width) / 2;
        const gap = variant === "linear"
          ? track.path[0]! - active.path[2]! - capInset
          : (track.path[3]! - active.path[4]!) * active.path[2]! - capInset;
        const drawingWidth = canvas.width / context.getTransform().a;
        flat.push({
          variant, activeThickness: active.width, trackThickness: track.width,
          activeCap: active.cap, trackCap: track.cap, gap,
          stopDiameter: endpoint.length ? endpoint[2]! * 2 : null,
          stopTrailing: endpoint.length ? drawingWidth - endpoint[0]! - endpoint[2]! : null,
        });
        progress.destroy();
      }
      return { records: results, flat };
    });
    assert.ok(records.every(row => row.peaks >= 2 && row.amplitude > 0), "A wavy path did not yield adjacent peaks");
    console.log(JSON.stringify({ source: harness.source, engine, records, flat }));
  } finally {
    await harness.close();
  }
}

if (process.argv.includes("--waves")) await measureWaves();
else await runFieldFixture("progress",cases,id=>[
  "root","canvas","progressbar",
  ...(id.includes("/indeterminate/")?[]:["value"]),
]);
