import { debounce, DebouncedFunc } from 'lodash-es';

import { parseProjectData } from '../export';
import { ProjectData } from '../types';

/**
 * A Persistor is something capable of loading and saving
 * projects (i.e. either locally or to a remote server)
 */
export interface Persistor {
  loadName: () => Promise<string>;
  saveName: (value: string) => Promise<void>;

  // Stored data may use an older format; OpenedProject converts it on load.
  loadData: () => Promise<unknown>;
  saveData: (value: ProjectData) => Promise<void>;

  loadAudio: () => Promise<Blob | undefined>;
  saveAudio: (value: Blob) => Promise<void>;
}

export type SaveStatus =
  | { state: 'unsaved' | 'saving' | 'saved' }
  | { state: 'error'; error: unknown };

/**
 * In-memory representation of a project backed by some kind of persistence.
 *
 * I'm not a huge fan of how this keeps a duplicate copy of everything in memory.
 */
export class OpenedProject {
  autosave = true;

  private _name: string;
  private _data: ProjectData;
  private _audio: Blob;

  private persistor: Persistor;
  private autosaveData: DebouncedFunc<(value: ProjectData, revision: number) => void>;
  private saveQueue = Promise.resolve();
  private saveRevision = 0;
  private savingData = false;

  constructor(
    name: string,
    data: unknown,
    audio: Blob,
    persistor: Persistor,
    private onSaveStatus?: (status: SaveStatus) => void,
  ) {
    this._name = name;
    this._data = parseProjectData(data);
    this._audio = audio;

    this.persistor = persistor;

    this.autosaveData = debounce((value, revision) => {
      // Each write replaces the whole show, so wait for earlier writes to finish.
      this.saveQueue = this.saveQueue.then(() => this.writeData(value, revision));
    }, 1000);
  }

  /**
   * Reads the project into memory from the provided
   * Persistor and creates a new OpenedProject for it
   */
  static async open(
    p: Persistor,
    onSaveStatus?: (status: SaveStatus) => void,
  ): Promise<OpenedProject> {
    const [name, data, audio] = await Promise.all([p.loadName(), p.loadData(), p.loadAudio()]);

    if (!data) throw new Error('missing data');
    if (!audio) throw new Error('missing audio');

    return new OpenedProject(name, data, audio, p, onSaveStatus);
  }

  get name() {
    return this._name;
  }

  get data() {
    return this._data;
  }

  get audio() {
    return this._audio;
  }

  /** Writes the complete in-memory project to its backing persistence. */
  async persist() {
    await Promise.all([
      this.persistor.saveName(this._name),
      this.persistor.saveData(this._data),
      this.persistor.saveAudio(this._audio),
    ]);
  }

  saveData(value: ProjectData) {
    this._data = value;
    if (!this.autosave) return;

    this.autosaveData(value, ++this.saveRevision);
    if (!this.savingData) this.onSaveStatus?.({ state: 'unsaved' });
  }

  private async writeData(value: ProjectData, revision: number) {
    if (revision !== this.saveRevision) return;

    this.savingData = true;
    this.onSaveStatus?.({ state: 'saving' });
    let status: SaveStatus;
    try {
      await this.persistor.saveData(value);
      status = { state: revision === this.saveRevision ? 'saved' : 'unsaved' };
    } catch (error) {
      console.error('Autosave failed:', error);
      status = { state: 'error', error };
    }
    this.savingData = false;
    this.onSaveStatus?.(status);
  }

  saveAudio(value: Blob) {
    this._audio = value;

    if (this.autosave) this.persistor.saveAudio(value);
  }
}
