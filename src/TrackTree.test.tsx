// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import Sidebar from './Sidebar';
import Timeline from './timeline/timeline';

vi.mock('./TimelineContext', () => ({ useTimeline: () => context }));
vi.mock('./timeline/timeline-audio', () => ({
  default: class {
    currentTime = 0;
    on() {}
    isPlaying() {
      return false;
    }
    destroy() {}
  },
}));

function makeContext(timeline: Timeline) {
  const [visibleRows, setRows] = createSignal(timeline.visibleRows);
  const [pan, setPan] = createSignal(timeline.pan);
  timeline.on('collapsedGroupsChanged', () => setRows(timeline.visibleRows));
  timeline.on('dataChanged', () => setRows(timeline.visibleRows));
  timeline.on('pan', setPan);
  return { timeline, visibleRows, pan, currentTime: () => 0 };
}

let context: ReturnType<typeof makeContext>;
let timeline: Timeline;
let host: HTMLDivElement;
let canvasHost: HTMLDivElement;
let dispose: () => void;
const button = (label: string) => host.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!;
const firstRowY = () => {
  const { timelineHeight, waveformHeight, channelHeight } = timeline.layout;
  return timelineHeight + waveformHeight + channelHeight / 2;
};
const rowY = (id: string) =>
  firstRowY() + timeline.visibleRows.find((row) => row.id === id)!.startY;
const lastRowY = () => {
  const rows = timeline.visibleRows;
  return firstRowY() + rows[rows.length - 1].startY;
};
const pointer = (
  target: EventTarget,
  type: string,
  x: number,
  y: number,
  button = 0,
  buttons = 0,
) =>
  target.dispatchEvent(
    new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button, buttons }),
  );

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  host = document.createElement('div');
  canvasHost = document.createElement('div');
  document.body.append(host, canvasHost);
  timeline = new Timeline();
  timeline.attach(canvasHost);
  timeline.resizeCanvas(1000, 600);
  timeline.replaceData({
    version: '3',
    tracks: {
      'Roof 1': { locked: false, keyframes: [{ ts: 1, value: 1, selected: true }] },
      'Fence 1': { locked: false, keyframes: [{ ts: 1, value: 1 }] },
      'Fence 2': { locked: false, keyframes: [{ ts: 1, value: 1 }] },
      'Fence 3': { locked: true, keyframes: [{ ts: 1, value: 1 }] },
    },
  });
  context = makeContext(timeline);
  dispose = render(() => <Sidebar />, host);
});

afterEach(() => {
  dispose();
  timeline.destroy();
  host.remove();
  canvasHost.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test('disclosure buttons hide descendants and preserve nested collapse choices', () => {
  button('Collapse group Roof parkview').click();
  expect(button('Expand group Roof parkview').getAttribute('aria-expanded')).toBe('false');
  expect(host.querySelector('[title="Roof 1"]')).toBeNull();
  button('Collapse group Roof').click();
  expect(host.querySelector('[title="Roof parkview"]')).toBeNull();
  expect(button('Lock group Roof').disabled).toBe(true);
  button('Expand group Roof').click();
  expect(button('Expand group Roof parkview')).not.toBeNull();
  expect(host.querySelector('[title="Roof 1"]')).toBeNull();
  button('Expand group Roof parkview').click();
  expect(host.querySelector('[title="Roof 1"]')).not.toBeNull();
});

test('canvas selection and insertion target the rows displayed after collapsing', () => {
  button('Collapse group Roof').click();
  const canvas = canvasHost.querySelector('canvas')!;
  const pixelsPerSecond = Math.sqrt(8 * 1000);
  pointer(canvas, 'mousedown', pixelsPerSecond, rowY('Fence 1'));
  pointer(window, 'mouseup', pixelsPerSecond, rowY('Fence 1'));
  expect(timeline.projectData.tracks['Fence 1'].keyframes[0].selected).toBe(true);
  expect(timeline.projectData.tracks['Roof 1'].keyframes[0].selected).toBe(true);
  pointer(canvas, 'mousedown', pixelsPerSecond * 2, rowY('Fence 1'), 2);
  expect(timeline.projectData.tracks['Fence 1'].keyframes.map((kf) => kf.ts)).toEqual([1, 2]);
  expect(timeline.projectData.tracks['Roof 1'].keyframes).toHaveLength(1);
});

test('box selection uses visible row coordinates and skips locked tracks', () => {
  button('Collapse group Roof').click();
  const canvas = canvasHost.querySelector('canvas')!;
  pointer(canvas, 'mousedown', 1, rowY('Fence 1') - 10);
  pointer(window, 'mousemove', 150, rowY('Fence 3') + 10, 0, 1);
  pointer(window, 'mouseup', 150, rowY('Fence 3') + 10);
  expect(timeline.projectData.tracks['Fence 1'].keyframes[0].selected).toBe(true);
  expect(timeline.projectData.tracks['Fence 2'].keyframes[0].selected).toBe(true);
  expect(timeline.projectData.tracks['Fence 3'].keyframes[0].selected).toBeUndefined();
  expect(timeline.projectData.tracks['Roof 1'].keyframes[0].selected).toBe(true);
});

test('trackpad scrolling keeps the sidebar, timeline and keyframe hit testing aligned', () => {
  vi.stubGlobal('devicePixelRatio', 2);
  timeline.resizeCanvas(1000, 600);
  const canvas = canvasHost.querySelector('canvas')!;
  const wheel = new WheelEvent('wheel', { deltaX: 25, deltaY: 60.5, cancelable: true });
  canvas.dispatchEvent(wheel);
  vi.advanceTimersByTime(16);
  expect(wheel.defaultPrevented).toBe(true);
  expect(timeline.pan.y).toBe(60.5);
  expect(timeline.pan.x).toBeCloseTo(25 / Math.sqrt(8 * 1000));
  expect(context.pan()).toEqual(timeline.pan);

  host.querySelector('aside')!.dispatchEvent(new WheelEvent('wheel', { deltaY: 29.5 }));
  vi.advanceTimersByTime(16);
  expect(context.pan().y).toBe(90);
  const y = rowY('Roof 1') - 90;
  pointer(canvas, 'mousedown', 40, y - 10);
  expect(timeline.projectData.tracks['Roof 1'].keyframes[0].selected).toBeUndefined();
  pointer(window, 'mousemove', 85, y + 10, 0, 1);
  pointer(window, 'mouseup', 85, y + 10);
  expect(timeline.projectData.tracks['Roof 1'].keyframes[0].selected).toBe(true);
});

test('wheel scrolling can bring the last track to the top at any viewport height', () => {
  const canvas = canvasHost.querySelector('canvas')!;
  const wheel = (init: WheelEventInit) => canvas.dispatchEvent(new WheelEvent('wheel', init));
  const { timelineHeight, waveformHeight, channelHeight } = timeline.layout;
  const header = timelineHeight + waveformHeight;
  const fullHeight = header + timeline.visibleRows.length * channelHeight;
  wheel({ deltaY: 1, deltaMode: WheelEvent.DOM_DELTA_PAGE });
  expect(timeline.pan.y).toBe(600 - header);
  wheel({ deltaY: 5000 });
  expect(lastRowY() - timeline.pan.y).toBe(firstRowY());
  timeline.resizeCanvas(1000, fullHeight + 50);
  expect(lastRowY() - timeline.pan.y).toBe(firstRowY());
  wheel({ deltaY: -1, deltaMode: WheelEvent.DOM_DELTA_LINE });
  expect(lastRowY() - timeline.pan.y).toBe(firstRowY() + channelHeight);
  wheel({ deltaY: -5000 });
  expect(timeline.pan.y).toBe(0);
  wheel({ deltaY: 5000 });
  vi.advanceTimersByTime(16);
  expect(lastRowY() - context.pan().y).toBe(firstRowY());
});

test('pinch zoom keeps the time under the pointer and the vertical scroll position', () => {
  const canvas = canvasHost.querySelector('canvas')!;
  const seek = () => {
    pointer(canvas, 'mousedown', 300, 20);
    pointer(window, 'mouseup', 300, 20);
    return timeline.currentTime;
  };
  canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: 60 }));
  const anchor = seek();
  canvas.dispatchEvent(new WheelEvent('wheel', { clientX: 300, deltaY: -100, ctrlKey: true }));
  expect(timeline.pan.x).toBeGreaterThan(0);
  expect(timeline.pan.y).toBe(60);
  expect(seek()).toBeCloseTo(anchor);
});

test('collapsing a group keeps it in place and updates the pan limit', () => {
  const canvas = canvasHost.querySelector('canvas')!;
  const groupY = firstRowY() + 2 * timeline.layout.channelHeight;
  canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: rowY('Bushes') - groupY }));
  vi.advanceTimersByTime(16);
  expect(rowY('Bushes') - context.pan().y).toBe(groupY);

  button('Collapse group Bushes').click();
  vi.advanceTimersByTime(16);
  expect(rowY('Bushes') - timeline.pan.y).toBe(groupY);
  expect(context.pan().y).toBe(timeline.pan.y);

  pointer(canvas, 'mousedown', 300, 400, 1);
  pointer(window, 'mousemove', 300, -1600, 1, 4);
  pointer(window, 'mouseup', 300, -1600, 1);
  vi.advanceTimersByTime(16);
  expect(lastRowY() - timeline.pan.y).toBe(firstRowY());
  expect(context.pan().y).toBe(timeline.pan.y);
});
