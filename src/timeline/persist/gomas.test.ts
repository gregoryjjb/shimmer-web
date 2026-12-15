import { afterEach, expect, test, vi } from 'vitest';
import { OpenedProject } from '.';
import { ProjectData } from '../types';
import { GomasPersistor } from './gomas';

const show: ProjectData = { version: '3', tracks: {} };
const edit: ProjectData = {
  ...show,
  tracks: { Roof: { locked: false, keyframes: [{ ts: 1, value: 1 }] } },
};

function openShow() {
  vi.useFakeTimers();
  const fetch = vi.fn<typeof globalThis.fetch>();
  vi.stubGlobal('fetch', fetch);
  const status = vi.fn();
  const project = new OpenedProject(
    'Test show',
    show,
    new Blob(),
    GomasPersistor('https://shows.example', 'Test show'),
    status,
  );
  return { fetch, project, status };
}

function pendingResponse() {
  let respond!: (response: Response) => void;
  const response = new Promise<Response>((resolve) => {
    respond = resolve;
  });
  return { response, respond };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test('an older response leaves the status blank while the latest edit waits for autosave', async () => {
  const { fetch, project, status } = openShow();
  const first = pendingResponse();
  fetch
    .mockReturnValueOnce(first.response)
    .mockResolvedValueOnce(new Response(null, { status: 204 }));

  project.saveData(show);
  expect(status).toHaveBeenLastCalledWith({ state: 'unsaved' });
  expect(fetch).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1000);
  expect(status).toHaveBeenLastCalledWith({ state: 'saving' });

  project.saveData(edit);
  first.respond(new Response(null, { status: 204 }));
  await vi.advanceTimersByTimeAsync(999);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(status).toHaveBeenLastCalledWith({ state: 'unsaved' });
  expect(status).not.toHaveBeenCalledWith({ state: 'saved' });

  await vi.advanceTimersByTimeAsync(1);
  expect(fetch.mock.calls[1][1]?.body).toBe(JSON.stringify(edit));
  expect(status).toHaveBeenLastCalledWith({ state: 'saved' });
});

test('serializes requests and reports the full HTTP error before the next save', async () => {
  const { fetch, project, status } = openShow();
  const first = pendingResponse();
  const second = pendingResponse();
  fetch
    .mockReturnValueOnce(first.response)
    .mockReturnValueOnce(second.response)
    .mockResolvedValueOnce(new Response(null, { status: 204 }));
  const logError = vi.spyOn(console, 'error').mockImplementation(() => {});

  project.saveData(show);
  await vi.advanceTimersByTimeAsync(1000);
  project.saveData(edit);
  await vi.advanceTimersByTimeAsync(1000);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(status).toHaveBeenLastCalledWith({ state: 'saving' });

  first.respond(new Response(null, { status: 204 }));
  await vi.advanceTimersByTimeAsync(0);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(status).toHaveBeenLastCalledWith({ state: 'saving' });
  expect(status).not.toHaveBeenCalledWith({ state: 'saved' });

  const detail = 'Show is locked.\nUnlock it on the host to save.';
  second.respond(new Response(detail, { status: 403, statusText: 'Forbidden' }));
  await vi.advanceTimersByTimeAsync(0);
  const error = status.mock.lastCall?.[0].error;
  expect(status).toHaveBeenLastCalledWith({ state: 'error', error: expect.any(Error) });
  expect(error.message).toBe(`Show save failed with HTTP 403 Forbidden\n${detail}`);
  expect(logError).toHaveBeenLastCalledWith('Autosave failed:', error);
  expect(status).not.toHaveBeenCalledWith({ state: 'saved' });

  project.saveData(show);
  await vi.advanceTimersByTimeAsync(1000);
  expect(status).toHaveBeenLastCalledWith({ state: 'saved' });
});
