/** A file that is being written. Nothing is left behind when it is cancelled. */
export interface SaveFile {
  write(data: Uint8Array, position: number): Promise<void>;
  /** Gives the place of the finished file, in words for the user. */
  done(): Promise<string>;
  cancel(): Promise<void>;
  /** Opens the folder with the file, where the system can do that. */
  reveal?(): void;
  /** Writes a text file next to the finished file, like the chapters. Gives its place. */
  beside?(text: string): Promise<string>;
}

/** The one contract every platform implements. UI code only talks to this. */
export interface PlatformAdapter {
  name: 'desktop' | 'android' | 'web';
  /** Asks where to save. Null when the user cancels. */
  save(name: string, type: string): Promise<SaveFile | null>;
  /** Asks only once, for a folder. Without it, `save` is asked for every file. */
  saveMany?(names: string[], type: string): Promise<SaveFile[] | null>;
}
