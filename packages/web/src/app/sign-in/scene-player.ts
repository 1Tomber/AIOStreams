/* eslint-disable lingui/no-unlocalized-strings -- c38: SVG and CSS, no text for anyone */

/**
 * c38: plays a scene's SVG in the app's own renderer, which draws an SVG file as one still picture. A scene is a
 * stack of figures' poses, each shown for a slice of the loop by a CSS animation, among scenery that SMIL moves
 * (media/branding/app-style/stickman in the c38 repo writes both). Here the page keeps the time: `at` gives what
 * the scene shows at one moment as plain SVG, without what is hidden, so little is laid out and drawn.
 */

interface Animation {
  attribute: string;
  /** A transform's kind, for `animateTransform`. */
  type: string | null;
  additive: boolean;
  begin: number;
  seconds: number;
  mode: 'discrete' | 'linear' | 'spline';
  times: number[];
  values: string[];
  curves: number[][];
}

interface Shape {
  tag: string;
  attributes: Record<string, string>;
  animations: Animation[];
  children: Part[];
  /** Something in it says for itself whether it shows, even where it doesn't. */
  mayShow: boolean;
  /** The logo's own digits, which the server's CSS shows over the logo. */
  onLogo: boolean;
  /** Digits one below the other, which roll through a window in the logo. */
  isDrum: boolean;
}

/** A pose, kept as text: it only ever comes and goes as a whole. */
interface Pose {
  svg: string;
  begin: number;
  /** How long it shows in each loop. */
  shows: number;
}

type Part = Shape | Pose;

const isPose = (part: Part): part is Pose => 'svg' in part;

const TAG = /<(\/?)([a-zA-Z]+)((?:\s+[\w:-]+="[^"]*")*)\s*(\/?)>/g;
const ATTRIBUTE = /([\w:-]+)="([^"]*)"/g;
const NUMBER = /-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi;

const attributesOf = (text: string): Record<string, string> => {
  const all: Record<string, string> = {};
  for (const [, name, value] of text.matchAll(ATTRIBUTE)) all[name] = value;
  return all;
};

const seconds = (text: string | undefined) => parseFloat(text ?? '') || 0;

/** Past the end of the `<g>` that opens at `from`. */
function endOfGroup(text: string, from: number): number {
  const group = /<g\b[^>]*?(\/?)>|<\/g>/g;
  group.lastIndex = from;
  let depth = 0;
  for (let m = group.exec(text); m; m = group.exec(text)) {
    if (m[0] === '</g>') depth--;
    else if (!m[1]) depth++;
    if (depth === 0) return group.lastIndex;
  }
  return text.length;
}

/** A figure's lines as one path, as every path is drawn on its own. */
const joined = (pose: string) =>
  pose.replace(/(?:<path d="[^"]*"\/>){2,}/g, (run) => {
    const lines = [...run.matchAll(/d="([^"]*)"/g)].map(([, d]) => d);
    return `<path d="${lines.join('')}"/>`;
  });

function animationOf(tag: string, a: Record<string, string>): Animation {
  const values = (a.values ?? '').split(';').map((value) => value.trim());
  return {
    attribute: a.attributeName,
    type: tag === 'animateTransform' ? (a.type ?? 'translate') : null,
    additive: a.additive === 'sum',
    begin: seconds(a.begin),
    seconds: seconds(a.dur),
    mode:
      a.calcMode === 'discrete' || a.calcMode === 'spline'
        ? a.calcMode
        : 'linear',
    times: a.keyTimes
      ? a.keyTimes.split(';').map(Number)
      : values.map((_, i) => i / Math.max(1, values.length - 1)),
    values,
    curves: (a.keySplines ?? '')
      .split(';')
      .filter(Boolean)
      .map((curve) =>
        curve
          .trim()
          .split(/[\s,]+/)
          .map(Number)
      ),
  };
}

/** How far along a `cubic-bezier` is at `x`. */
function eased([x1, y1, x2, y2]: number[], x: number): number {
  if (x <= 0 || x >= 1) return x;
  const on = (a: number, b: number, t: number) =>
    3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3;
  let low = 0;
  let high = 1;
  for (let i = 0; i < 18; i++) {
    const t = (low + high) / 2;
    if (on(x1, x2, t) < x) low = t;
    else high = t;
  }
  return on(y1, y2, (low + high) / 2);
}

const COLOR = /^#[0-9a-f]{6}$/i;
const channels = (color: string) =>
  [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));

/** Between two values that differ in their numbers only. */
function between(from: string, to: string, share: number): string {
  if (from === to || share <= 0) return from;
  if (share >= 1) return to;
  if (COLOR.test(from) && COLOR.test(to)) {
    const end = channels(to);
    const mixed = channels(from).map((v, i) =>
      Math.round(v + (end[i] - v) * share)
    );
    return `rgb(${mixed.join()})`;
  }
  const ends = to.match(NUMBER) ?? [];
  let i = 0;
  return from.replace(NUMBER, (text) => {
    const start = Number(text);
    const end = Number(ends[i++] ?? text);
    return String(Math.round((start + (end - start) * share) * 1000) / 1000);
  });
}

/** Null before it begins. */
function valueAt(animation: Animation, time: number): string | null {
  const { begin, times, values, mode, curves } = animation;
  if (time < begin || !animation.seconds) return null;
  const at = ((time - begin) % animation.seconds) / animation.seconds;
  let i = 0;
  while (i + 1 < times.length && times[i + 1] <= at) i++;
  if (mode === 'discrete' || i + 1 >= values.length) return values[i];
  const share = (at - times[i]) / (times[i + 1] - times[i]);
  const curve = mode === 'spline' ? curves[i] : undefined;
  return between(values[i], values[i + 1], curve ? eased(curve, share) : share);
}

const lengths = new Map<string, number>();

/** How long a path is, for lines that are drawn in: the renderer takes no `pathLength`. */
function lengthOf(d: string): number {
  const known = lengths.get(d);
  if (known !== undefined) return known;
  let total = 0;
  let [x, y, startX, startY, lastX, lastY] = [0, 0, 0, 0, 0, 0];
  const curve = (points: number[]) => {
    // The points of a line, or of a curve of either degree.
    const STEPS = points.length > 2 ? 16 : 1;
    let [fromX, fromY] = [x, y];
    for (let s = 1; s <= STEPS; s++) {
      const t = s / STEPS;
      let row = [x, y, ...points];
      while (row.length > 2)
        row = row.slice(2).map((v, i) => row[i] + (v - row[i]) * t);
      total += Math.hypot(row[0] - fromX, row[1] - fromY);
      [fromX, fromY] = row;
    }
    [x, y] = points.slice(-2);
  };
  for (const [, command, rest] of d.matchAll(/([a-z])([^a-df-z]*)/gi)) {
    const kind = command.toUpperCase();
    const relative = command !== kind;
    const numbers = (rest.match(NUMBER) ?? []).map(Number);
    if (kind === 'Z') {
      curve([startX, startY]);
      continue;
    }
    const size =
      { M: 2, L: 2, T: 2, H: 1, V: 1, Q: 4, S: 4, C: 6, A: 7 }[kind] ?? 2;
    for (let i = 0; i + size <= numbers.length; i += size) {
      const part = numbers.slice(i, i + size);
      const [dx, dy] = relative ? [x, y] : [0, 0];
      if (kind === 'H') curve([part[0] + dx, y]);
      else if (kind === 'V') curve([x, part[0] + dy]);
      else if (kind === 'A') {
        // From one end to the other round the circle they are on.
        const [r, , , large, , endX, endY] = part;
        const chord = Math.hypot(endX + dx - x, endY + dy - y);
        const half = 2 * Math.asin(Math.min(1, chord / 2 / (r || 1)));
        total += r * (large ? 2 * Math.PI - half : half);
        [x, y] = [endX + dx, endY + dy];
      } else {
        const points = part.map((v, j) => v + (j % 2 ? dy : dx));
        if (kind === 'M' && i === 0) {
          [x, y] = points;
          [startX, startY] = points;
        } else if (kind === 'S' || kind === 'T') {
          const again = 'SCTQ'.includes(kind)
            ? [2 * x - lastX, 2 * y - lastY]
            : [x, y];
          curve([...again, ...points]);
        } else curve(points);
        [lastX, lastY] = points.length > 2 ? points.slice(-4) : [x, y];
      }
    }
  }
  if (lengths.size > 500) lengths.clear();
  lengths.set(d, total);
  return total;
}

const pathLengthOf = (tag: string, a: Record<string, string>) =>
  tag === 'path'
    ? lengthOf(a.d ?? '')
    : tag === 'circle'
      ? 2 * Math.PI * Number(a.r)
      : 0;

/** Its dashes in the drawing's own units; false where none of the line shows. */
function dashed(tag: string, a: Record<string, string>): boolean {
  if (!a.pathLength) return true;
  const of = Number(a.pathLength);
  delete a.pathLength;
  if (!a['stroke-dasharray']) return true;
  const offset = Number(a['stroke-dashoffset'] ?? 0) / of;
  // One dash as long as the line, which its offset draws in and wipes away.
  const whole = a['stroke-dasharray']
    .split(/[\s,]+/)
    .every((dash) => Number(dash) === of);
  if (whole && Math.abs(offset) >= 0.999) return !!a.fill && a.fill !== 'none';
  if (whole && Math.abs(offset) < 0.001) {
    delete a['stroke-dasharray'];
    delete a['stroke-dashoffset'];
    return true;
  }
  const scale = pathLengthOf(tag, a) / of;
  a['stroke-dasharray'] = a['stroke-dasharray']
    .split(/[\s,]+/)
    .map((dash) => (Number(dash) * scale).toFixed(2))
    .join(' ');
  a['stroke-dashoffset'] = (offset * of * scale).toFixed(2);
  return true;
}

function write(part: Part, time: number, loop: number, shown: boolean): string {
  if (isPose(part)) {
    const at = time - part.begin;
    return at >= 0 && at % loop < part.shows ? part.svg : '';
  }
  const { tag, animations, children } = part;
  const a = { ...part.attributes };
  let added = '';
  for (const animation of animations) {
    const value = valueAt(animation, time);
    if (value === null) continue;
    if (!animation.type) {
      a[animation.attribute] = value;
      continue;
    }
    const move = `${animation.type}(${value})`;
    if (animation.additive) added += ` ${move}`;
    else [a.transform, added] = [move, ''];
  }
  if (added) a.transform = `${a.transform ?? ''}${added}`;
  if (a.visibility) shown = a.visibility !== 'hidden';
  delete a.visibility;
  if (Number(a.opacity ?? 1) < 0.004) return '';
  // Whatever others refer to is there whether it shows or not.
  const defines = tag === 'defs' || tag === 'clipPath' || tag === 'filter';
  if (!shown && !part.mayShow && !defines) return '';
  const isGroup = tag === 'g' || defines;
  if (!isGroup && !tag.startsWith('fe') && (!shown || !dashed(tag, a)))
    return '';
  let inside = '';
  const drawn = part.isDrum ? onDrum(children, a.transform) : children;
  for (const child of drawn) inside += write(child, time, loop, shown);
  if (isGroup && !inside) return '';
  let start = `<${tag}`;
  for (const name in a) start += ` ${name}="${a[name]}"`;
  return `${start}>${inside}</${tag}>`;
}

const DROP = /^translate\([-\d.]+[ ,]+([-\d.]+)\)/;
const dropOf = (part: Part) =>
  Number(DROP.exec((!isPose(part) && part.attributes.transform) || '')?.[1]);

/** Where a rolling digit's foot is while any of it is in the logo's window, with some to spare. */
const IN_WINDOW = [40, 160];

/** The digits that show of those on a drum, dozens of which would be drawn for nothing. */
function onDrum(digits: Part[], transform: string | undefined): Part[] {
  const by = Number(DROP.exec(transform ?? '')?.[1] ?? 0);
  return digits.filter((digit) => {
    const foot = dropOf(digit) + by;
    return !(foot < IN_WINDOW[0] || foot > IN_WINDOW[1]);
  });
}

const saysItself = ({ attributes, animations }: Shape) =>
  !!attributes.visibility ||
  animations.some(({ attribute }) => attribute === 'visibility');

export interface PlayableScene {
  viewBox: string;
  /** Whether it draws digits of its own over the logo's. */
  hasDigits: boolean;
  /** What shows `time` seconds after its start, for the inside of an `<svg>`: the digits, or all but them. */
  at(time: number, digits?: boolean): string;
  /** How many shapes a picture has on average. */
  shapes(): number;
}

/** Null for a file that isn't a scene. */
export function readScene(text: string): PlayableScene | null {
  const style = /<style>([\s\S]*?)<\/style>/.exec(text)?.[1] ?? '';
  const slice = /\.sm-f\{[^}]*animation:([\w-]+) ([\d.]+)s/.exec(style);
  const viewBox = /<svg[^>]*\sviewBox="([^"]*)"/.exec(text)?.[1];
  if (!slice || !viewBox) return null;
  const loop = Number(slice[2]);
  // How long each of the slices shows, from where its keyframes hide it.
  const slices = new Map<string, number>();
  for (const [, name, share] of style.matchAll(
    /@keyframes ([\w-]+)\{0%\{visibility:visible\}([\d.]+)%\{visibility:hidden\}/g
  ))
    slices.set(name, (Number(share) / 100) * loop);

  const root: Shape = {
    tag: 'g',
    attributes: {},
    animations: [],
    children: [],
    mayShow: true,
    onLogo: false,
    isDrum: false,
  };
  const open: Shape[] = [root];
  TAG.lastIndex = Math.max(0, text.indexOf('</style>'));
  for (let m = TAG.exec(text); m; m = TAG.exec(text)) {
    const [, closes, tag, rest, empty] = m;
    if (tag === 'svg' || tag === 'style') continue;
    const inner = open[open.length - 1];
    if (closes) {
      if (tag.startsWith('animate')) continue;
      inner.isDrum =
        !!open[1]?.onLogo && inner.children.filter(dropOf).length > 4;
      if (open.length > 1) open.pop();
      if (inner.mayShow || saysItself(inner))
        open[open.length - 1].mayShow = true;
      continue;
    }
    const attributes = attributesOf(rest);
    if (tag === 'g' && attributes.class?.startsWith('sm-')) {
      const start = m.index + m[0].length;
      if (empty) continue;
      const end = endOfGroup(text, m.index);
      TAG.lastIndex = end;
      // The one still picture for who wants less motion plays no scene.
      if (attributes.class !== 'sm-f') continue;
      const css = attributes.style ?? '';
      const svg = joined(text.slice(start, end - '</g>'.length));
      if (!svg) continue;
      inner.children.push({
        svg,
        begin: seconds(/animation-delay:([\d.]+)s/.exec(css)?.[1]),
        shows:
          slices.get(/animation-name:([\w-]+)/.exec(css)?.[1] ?? slice[1]) ?? 0,
      });
      inner.mayShow = true;
      continue;
    }
    if (tag === 'animate' || tag === 'animateTransform') {
      inner.animations.push(animationOf(tag, attributes));
      continue;
    }
    const shape: Shape = {
      tag,
      attributes,
      animations: [],
      children: [],
      mayShow: false,
      onLogo: false,
      isDrum: false,
    };
    if (attributes.id?.startsWith('c38logo-') && open[1]) open[1].onLogo = true;
    inner.children.push(shape);
    if (!empty) open.push(shape);
  }
  const at = (time: number, digits = false) => {
    let svg = '';
    for (const part of root.children)
      if ((!isPose(part) && part.onLogo) === digits)
        svg += write(part, time, loop, true);
    return svg;
  };
  return {
    viewBox,
    hasDigits: root.children.some((part) => !isPose(part) && part.onLogo),
    at,
    shapes: () => {
      const TIMES = 12;
      let all = 0;
      for (let i = 0; i < TIMES; i++)
        all +=
          at(((i + 0.5) / TIMES) * loop).match(
            /<(?:path|circle|ellipse|rect|line|poly)/g
          )?.length ?? 0;
      return all / TIMES;
    },
  };
}
