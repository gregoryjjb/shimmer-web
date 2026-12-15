// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from 'vitest';
import { HOUSE_LAYOUT } from '../timeline/layout';
import bundledLayout from './default.json';
import { LayoutDocument } from './document';

const stores = vi.hoisted(() => ({
  layouts: { getItem: vi.fn(), setItem: vi.fn() },
}));
vi.mock('localforage', () => ({
  default: {
    INDEXEDDB: 'asyncStorage',
    createInstance: () => stores.layouts,
  },
}));
import { loadLayout, saveLayout } from './storage';

const rectangle = { x: 0.2, y: 0.3, width: 0.1, height: 0.05, color: '#ff8800' };
const document: LayoutDocument = {
  updatedAt: '2026-11-08T12:00:00.000Z',
  tree: [{ type: 'track', id: 'Roof' }],
  visuals: {
    backgroundImage: 'data:image/png;base64,cGhvdG8=',
    trackObjects: { Roof: [rectangle] },
  },
};

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  stores.layouts.getItem.mockResolvedValue(null);
  stores.layouts.setItem.mockResolvedValue(undefined);
});

test('first use loads the bundled tree and visuals without writing to storage', async () => {
  const layout = await loadLayout();
  expect(layout).toEqual(bundledLayout);
  expect(layout.tree).toEqual(HOUSE_LAYOUT);
  expect(layout.tree).not.toBe(bundledLayout.tree);
  expect(layout.visuals.trackObjects).not.toBe(bundledLayout.visuals.trackObjects);
  expect(stores.layouts.setItem).not.toHaveBeenCalled();
});

test('saves tree, objects and embedded image together under one IndexedDB key', async () => {
  await saveLayout(document);
  expect(stores.layouts.setItem).toHaveBeenCalledWith('current', document);
  stores.layouts.getItem.mockResolvedValue(document);
  expect(await loadLayout()).toEqual(document);
  expect(localStorage.length).toBe(0);
});

test('storage errors are surfaced and corrupt saved documents are not replaced by defaults', async () => {
  stores.layouts.setItem.mockRejectedValue(new Error('Storage full'));
  await expect(saveLayout(document)).rejects.toThrow('Storage full');
  stores.layouts.getItem.mockResolvedValue({ tree: 'broken' });
  stores.layouts.setItem.mockClear();
  await expect(loadLayout()).rejects.toThrow();
  expect(stores.layouts.setItem).not.toHaveBeenCalled();
});
