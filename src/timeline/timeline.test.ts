// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import Timeline from './timeline';

vi.mock('./timeline-audio', () => ({
  default: class {
    currentTime = 5;
    on() {}
    getPeaks() {}
    isPlaying() {
      return false;
    }
    destroy() {}
  },
}));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setupTimeline() {
  let render: FrameRequestCallback;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => (render = callback));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  const ctx = new Proxy(
    { drawImage: vi.fn(), scale: vi.fn(), fillRect: vi.fn(), rect: vi.fn() },
    { get: (target, key) => Reflect.get(target, key) ?? vi.fn() },
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    ctx as unknown as CanvasRenderingContext2D,
  );

  const timeline = new Timeline();
  const host = document.createElement('div');
  timeline.attach(host);
  timeline.resizeCanvas(1000, 600);
  const canvas = host.querySelector('canvas')!;
  let frame = 0;
  return { timeline, canvas, ctx, draw: () => render(++frame) };
}

const pixelsPerSecond = Math.sqrt(8 * 1000);

test.each([1, 1.5, 2])('scrubber and box selection use CSS pixels at %sx DPI', (dpi) => {
  vi.stubGlobal('devicePixelRatio', dpi);
  const { timeline, canvas, ctx, draw } = setupTimeline();
  try {
    canvas.dispatchEvent(new MouseEvent('mousedown', { clientX: 50, clientY: 20 }));
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: 300, clientY: 20, buttons: 1 }));
    window.dispatchEvent(new MouseEvent('mouseup'));
    expect(timeline.currentTime).toBeCloseTo(300 / pixelsPerSecond);

    canvas.dispatchEvent(new MouseEvent('mousedown', { clientX: 100, clientY: 200 }));
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: 350, clientY: 290, buttons: 1 }));
    draw();

    expect(canvas.width).toBe(1000 * dpi);
    expect(ctx.scale.mock.calls).toEqual([[dpi, dpi]]);
    expect(ctx.fillRect).toHaveBeenLastCalledWith(expect.closeTo(300), 0, 1, 600);
    expect(ctx.rect).toHaveBeenLastCalledWith(100, 200, 250, 90);
  } finally {
    timeline.destroy();
  }
});

test('Ctrl switches the snapped keyframe during a grab without changing the free drag', () => {
  const { timeline, canvas, ctx, draw } = setupTimeline();
  const move = (clientX: number, ctrlKey = false) =>
    window.dispatchEvent(new MouseEvent('mousemove', { clientX, ctrlKey }));
  const preview = () => {
    ctx.drawImage.mockClear();
    draw();
    return ctx.drawImage.mock.calls.map(
      ([, x]) => (x + timeline.layout.keyframeSize / 2) / pixelsPerSecond,
    );
  };
  try {
    timeline.replaceData({
      version: '3',
      tracks: {
        'Roof 1': { locked: false, keyframes: [{ ts: 2, value: 1, selected: true }] },
        'Roof 2': { locked: false, keyframes: [{ ts: 6, value: 1, selected: true }] },
      },
    });
    const times = () =>
      Object.values(timeline.projectData.tracks).map((track) => track.keyframes[0].ts);
    timeline.execute('grab');
    move(0);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Control', ctrlKey: true }));
    expect(preview()).toEqual([1, 5]);
    move(150, true);
    expect(preview()).toEqual([5, 9]);
    expect(times()).toEqual([2, 6]);

    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Control' }));
    expect(preview()[0]).toBeCloseTo(2 + 150 / pixelsPerSecond);
    canvas.dispatchEvent(new MouseEvent('mousedown', { clientX: 150, ctrlKey: true }));
    expect(times()).toEqual([5, 9]);
    timeline.execute('undo');
    expect(times()).toEqual([2, 6]);
  } finally {
    timeline.destroy();
  }
});
