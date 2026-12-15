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

test('Ctrl switches the snapped keyframe during a grab without changing the free drag', () => {
  let render: FrameRequestCallback;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => (render = callback));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  const drawImage = vi.fn();
  const ctx = new Proxy(
    { drawImage },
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
  const pixelsPerSecond = Math.sqrt(8 * 1000);
  const move = (clientX: number, ctrlKey = false) =>
    window.dispatchEvent(new MouseEvent('mousemove', { clientX, ctrlKey }));
  let frame = 0;
  const preview = () => {
    drawImage.mockClear();
    render(++frame);
    return drawImage.mock.calls.map(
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
