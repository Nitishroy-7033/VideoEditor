// Desktop: the Electron main process asks for the place and writes straight to the disk, so any size works.
import type { PlatformAdapter, SaveFile } from './types';

/** A newer version on GitHub, and how far it is. */
export type FolderKind = 'recordings' | 'exports';

/** What a look for a newer version found. `development`: the app is not installed, so nothing can be replaced. */
export type UpdateCheck = 'newer' | 'newest' | 'nothing' | 'offline' | 'development';
export interface UpdateState { state: 'none' | 'available' | 'downloading' | 'ready' | 'failed'; version?: string; percent?: number }

/** What happens on the way from the phone. `done` and `total` are bytes. */
export type LinkEvent =
  | { kind: 'phone'; name: string }
  | { kind: 'begin' | 'progress'; id: string; title: string; done: number; total: number }
  | { kind: 'ready' | 'cut'; id: string; title: string };

/** A place that a live stream is sent to. Its key stays in the main process. */
export interface LivePlatform { id: string; kind: 'youtube' | 'instagram' | 'facebook' | 'twitch' | 'kick' | 'other'; name: string; server: string; on: boolean; /** It has a key. */ ready: boolean; /** The key is there again after the app was closed. */ kept: boolean }
export type LiveState = 'connecting' | 'live' | 'again' | 'failed';
export interface LiveLook { id: string; state: LiveState; /** Bytes that wait. */ waiting: number; /** Bytes sent in the last second. */ out: number; dropped: number }

/** A slider of a plugin. The same as EffectValue of the catalog. */
interface PluginValue { key: string; label: string; min: number; max: number; normal: number; part?: true }
interface PluginThing { id: string; name: string }
interface PluginFile extends PluginThing { file: string }
/** What a plugin adds, after electron/plugin-check.cjs looked at it. The files are read from `plugin://<id>/<file>`. */
export interface PluginThings {
  effects: (PluginFile & { group: string; values: PluginValue[]; amount?: number; both?: true; people?: true })[];
  moves: PluginFile[];
  looks: (PluginFile & { kind: 'creative' | 'log' | 'technical' })[];
  sounds: (PluginFile & { values: PluginValue[]; amount?: number })[];
  sources: PluginFile[];
  panels: PluginFile[];
  platforms: (PluginThing & { server: string; mbit: number; tallest: number; help: string })[];
  /** Parts of the app that are only there with this plugin. */
  parts: PluginThing[];
}
/** A workspace of the app. A plugin is used in one of them or in both. */
export type Place = 'record' | 'edit';
/** A plugin of the app. `on`: it is loaded now. `wanted`: it is switched on. `can`: where it is able to work. `places`: where people use it, nothing when it is off. */
export interface PluginInfo {
  id: string; name: string; about: string; on: boolean; wanted: boolean; errors: string[]; can: Place[]; places: Place[];
  /** Another number after each loading. */ stamp: number; icon: string | null;
  program: 'none' | 'off' | 'starting' | 'on' | 'failed' | 'ended'; /** Why the program does not run. */ why: string; things: PluginThings | null;
}
/** `safe`: why no plugin is loaded. `next`: the next start is without plugins. */
export interface PluginList { plugins: PluginInfo[]; safe: null | 'asked' | 'crash'; next: boolean }
/** An answer of the main process, or a text for people that says why not. */
export type Answer<T = unknown> = { value: T; error?: undefined } | { error: string; value?: undefined };
export type PluginNews = { is: 'list' } | { is: 'say'; text: string } | { is: 'tell'; id: string; kind: string; value: unknown };
/** The remote control in the language of obs-websocket. `hosts`: the addresses of this computer that tools can use. */
export interface RemoteState { on: boolean; port: number; password: string; network: boolean; running: boolean; count: number; why: string; hosts: string[] }

/** One part on the grid of the phone desk. `of`: the name of its scene, sound or source. The kinds are in src/features/desk/grid.ts. */
export interface DeskTile { id: string; kind: string; x: number; y: number; w: number; h: number; of?: string; set?: DeskSet }
/** The properties of one part. Each kind uses only some of them; src/features/desk/grid.ts says which. */
export interface DeskSet {
  /** Its own name instead of the one OneClick gives. */ name?: string;
  /** One of TONES in grid.ts. */ tone?: string;
  /** One of the icons in grid.ts, for the buttons. */ icon?: string;
  /** Live and Record: false lets a tap start it, without holding. */ hold?: boolean;
  /** Chat: the size of the letters. */ text?: 'small' | 'normal' | 'large';
  /** Chat: show who wrote a line. */ names?: boolean;
  /** Chat: the Twitch channel and the id of the YouTube live video. They win over the ones of the Chat panel. */ twitch?: string; youtube?: string; kick?: string;
  /** Status: `run` the time since the start, `day` the time of day, `none` no clock. */ clock?: 'run' | 'day' | 'none';
  /** Status: the line under the clock. */ details?: boolean;
  /** Mixer: the names of the sounds to show. Empty or missing: all of them. Scenes: the same for scenes. */ only?: string[];
  /** Mixer: the mute buttons next to the sliders. */ mutes?: boolean;
  /** Picture: `fit` shows all of it, `fill` fills the part. */ fit?: 'fit' | 'fill';
}
/** `p`: the phone stands upright. `l`: it lies on its side. */
export interface DeskLayouts { p: DeskTile[]; l: DeskTile[] }
/** The studio as a phone sees it (electron/desk.cjs). Every `since` is a moment of the clock of the computer, or 0. */
export interface DeskView {
  scenes: { id: string; name: string; items: { id: string; name: string; kind: string; on: boolean }[] }[];
  scene: string;
  sounds: { id: string; name: string; kind: string; muted: boolean; volume: number }[];
  live: { phase: 'off' | 'starting' | 'live' | 'ending'; since: number; fps: number; left: number };
  record: { on: boolean; paused: boolean; since: number };
}
export interface DeskLine { id: string; from: 'twitch' | 'youtube' | 'kick'; name: string; text: string }
/** `question`: a new phone waits for a yes. `wants`: what the phones show now, as the picture. */
export interface DeskState {
  on: boolean; running: boolean; why: string; port: number; hosts: string[]; layouts: DeskLayouts | null; question: { n: number; name: string; number: string } | null; wants: string[];
  phones: { id: string; name: string; made: number; here: boolean }[]; view: DeskView | null;
}

interface DesktopBridge {
  saveOpen(name: string): Promise<number | null>;
  saveFolder(names: string[]): Promise<number[] | null>;
  saveWrite(id: number, data: Uint8Array, position: number): Promise<void>;
  saveEnd(id: number, keep: boolean): Promise<string>;
  /** Writes a text file next to the finished file. Gives its place. */
  saveBeside(id: number, text: string): Promise<string>;
  /** The same with another ending, for subtitles. */
  saveAlso(id: number, ending: string, text: string): Promise<string>;
  /** Reads what was written so far. */
  saveRead(id: number, position: number, length: number): Promise<Uint8Array>;
  /** Free bytes where the file is written. */
  saveFree(id: number): Promise<number>;
  reveal(id: number): void;
  recentList(): Promise<{ name: string; at: number }[]>;
  /** A TinyASR speech model in the app data folder, or null. */
  asrModelGet?(name: string): Promise<Uint8Array | null>;
  asrModelPut?(name: string, bytes: Uint8Array): Promise<boolean>;
  /** The AI models downloaded once, in the app data folder. See electron/aimodels.cjs. */
  aiModelGet?(id: string, name: string): Promise<Uint8Array | null>;
  aiModelPut?(id: string, name: string, bytes: Uint8Array): Promise<boolean>;
  aiModelSize?(id: string): Promise<number>;
  aiModelDelete?(id: string): Promise<boolean>;
  /** The AI that reads and sees, for "Make Shorts". See electron/brain.cjs. `left`: bytes still to download, `size`: bytes on this computer. */
  brainState?(): Promise<{ can: boolean; ready: boolean; left: number; size: number }>;
  brainGet?(): Promise<void>;
  brainStart?(): Promise<void>;
  /** `messages`: as in the chat of OpenAI. `schema`: what the answer has to look like. `most`: tokens of the answer. */
  brainAsk?(what: { messages: object[]; schema: object; most: number }): Promise<string>;
  brainStop?(): void;
  brainDelete?(): Promise<void>;
  /** How far the download is, 0 to 1. */
  onBrain?(cb: (state: { done: number; checking: boolean }) => void): () => void;
  recentShow(at: number): void;
  zoom(factor: number): void;
  windowDo(what: 'minimize' | 'large' | 'close'): void;
  onLarge(cb: (large: boolean) => void): () => void;
  appVersion(): Promise<string>;
  updateCheck(): Promise<UpdateCheck>;
  updateDo(what: 'download' | 'install'): void;
  /** Lets the phone connect. `url` goes into the QR code. `waiting`: transfers that were not opened yet. */
  linkOpen(fresh: boolean): Promise<{ url: string; name: string; waiting: { id: string; title: string }[] }>;
  linkClose(): Promise<void>;
  linkSizes(id: string): Promise<number[]>;
  linkRead(id: string, file: number, at: number, length: number): Promise<Uint8Array>;
  linkForget(id: string): Promise<void>;
  /** Answers what the phone asks for. */
  onLinkAsk(answer: (what: string) => unknown): () => void;
  onLink(cb: (e: LinkEvent) => void): () => void;
  /** A recording that goes to the disk while it runs. `info` is given back by `recLeft` when nobody took it. */
  recOpen(info: string): Promise<string>;
  recAdd(id: string, data: Uint8Array): Promise<void>;
  /** Gives the bytes it has. */
  recEnd(id: string): Promise<number>;
  recRead(id: string, at: number, length: number): Promise<Uint8Array>;
  /** `keepAs`: the file goes to the folder for recordings under this name, when one was chosen. */
  recForget(id: string, keepAs?: string): Promise<void>;
  /** Folders chosen once for recordings and exports. A chosen folder is used without a dialog. */
  foldersList(): Promise<Record<FolderKind, { path: string; there: boolean } | null>>;
  foldersChoose(kind: FolderKind): Promise<boolean>;
  foldersForget(kind: FolderKind): Promise<void>;
  foldersOpen(kind: FolderKind): Promise<boolean>;
  recLeft(): Promise<{ id: string; info: string; size: number }[]>;
  /** Free bytes on the disk. */
  recFree(): Promise<number>;
  screenList(): Promise<{ id: string; name: string }[]>;
  /** Can the windows of the app be left out of a recording of the screen? */
  canHide: boolean;
  /** The next `getDisplayMedia` gives this screen or window. `sound`: with the sound of the computer. */
  screenPick(id: string, sound: boolean): Promise<void>;
  /** Small pictures of the screens and windows, as addresses of data. */
  screenPictures(): Promise<{ id: string; picture: string }[]>;
  /** Opens a page of the web in its own window, to be recorded. Null: it cannot be opened. */
  recordWeb(address: string): Promise<{ id: string; name: string } | null>;
  /** Draws a page of the web away from the screen, with a clear background. Null: it cannot be opened. */
  pageOpen?(address: string): Promise<number | null>;
  pageClose(id: number): void;
  /** Each new picture of an open page: BGRA, from the top left. Only for one listener: when it returns, the page sends its next picture. */
  onPageFrame(cb: (id: number, width: number, height: number, data: Uint8Array) => void): () => void;
  /** While the record view is open its keys work in every program. `hide`: the app is not seen in a recording. */
  recordView(state: { open: boolean; hide: boolean }): void;
  /** `sceneN`: the key for the scene with this number, from 1. */
  onRecordKey(cb: (what: 'record' | 'pause' | 'mark' | 'next' | `scene${number}`) => void): () => void;
  /** The programs that have sound now. */
  /** What this computer is and how busy it is now. `card`: the pixels a second that the graphics card writes. Takes about three seconds. */
  systemFacts?(): Promise<{ card: number | null; processor: string; cores: number; memory: number; busy: number; battery: boolean; screens: { width: number; height: number }[] }>;
  capturePrograms(): Promise<{ exe: string; name: string }[]>;
  /** Starts the helper: the sound of one program, or a screen as H.264. Null: not on this computer. */
  captureStart(what: { kind: 'program'; exe: string } | { kind: 'screen'; id: string; fps: number; bits: number; short: number; pointer: boolean; whole: number; steady: boolean }): Promise<number | null>;
  /** `key`: the next picture is a whole one. */
  captureDo(id: number, what: 'key' | 'stop'): void;
  /** The clock of the helper, in milliseconds. */
  captureNow(): Promise<number>;
  /** `kind`: 0 over, 1 facts, 2 picture, 3 sound, 4 error. */
  onCapture(cb: (id: number, kind: number, key: boolean, time: number, data: Uint8Array | null) => void): () => void;
  liveList(): Promise<LivePlatform[]>;
  /** Without an `id` it is a new one. A key is only given, never read. */
  liveSave(platform: Partial<Pick<LivePlatform, 'id' | 'kind' | 'name' | 'server' | 'on'>> & { key?: string }): Promise<LivePlatform | { bad: 'server' | 'key' }>;
  liveRemove(id: string): Promise<void>;
  /** Megabits a second that this internet can send. Null: not known. */
  liveCheck(): Promise<number | null>;
  /** Opens the page of the platform on which the key is found. */
  livePage(kind: LivePlatform['kind']): void;
  /** False when none of them has a key, or a stream runs already. */
  /** `delay`: seconds that the viewers see it later. */
  liveStart(ids: string[], facts: { /** The pictures that are sent, and the platforms of each one. */ outputs: { id: string; width: number; height: number; bits: number; ids: string[] }[]; fps: number; sound: number; delay?: number }): Promise<boolean>;
  liveHead(kind: 'video' | 'audio', data: Uint8Array, out?: string): void;
  /** `time` in milliseconds. */
  liveSend(kind: 'video' | 'audio', whole: boolean, time: number, data: Uint8Array, out?: string): void;
  liveBits(bits: number, out?: string): void;
  liveAgain(id: string): void;
  liveStop(ids: string[]): Promise<void>;
  onLive(cb: (what: { id: string; state: LiveState; why: string } | { look: LiveLook[] }) => void): () => void;
  onUpdate(cb: (state: UpdateState) => void): () => void;
  /** Answers what plugins and the remote control want to be done in the studio. */
  onStudioAsk?(answer: (what: string, args: unknown[]) => Promise<Answer>): () => void;
  /** What the studio looks like now. Null: the record view is closed. */
  studioState?(state: object | null): void;
  pluginsList?(): Promise<PluginList>;
  /** Where a plugin works. With no place it is switched off. */
  pluginPlaces?(id: string, places: Place[]): Promise<Answer<Place[]>>;
  pluginSwitch?(id: string, on: boolean): Promise<Answer>;
  /** Starts the program of a plugin again. */
  pluginAgain?(id: string): Promise<Answer>;
  /** The next start is without plugins. */
  pluginsSafe?(on: boolean): Promise<boolean>;
  /** A panel of this plugin asks for something. */
  pluginAsk?(id: string, is: string, body: object): Promise<Answer>;
  onPlugins?(cb: (news: PluginNews) => void): () => void;
  remoteState?(): Promise<RemoteState>;
  /** `password: true` makes a new one. */
  remoteSet?(next: Partial<Pick<RemoteState, 'on' | 'port' | 'network'>> & { password?: true }): Promise<RemoteState>;
  onRemote?(cb: (state: RemoteState) => void): () => void;
  deskState?(): Promise<DeskState>;
  deskSwitch?(on: boolean): Promise<DeskState>;
  /** A link that works once and for two minutes. Null: the desk does not run. */
  deskCode?(): Promise<{ url: string; until: number } | null>;
  deskNoCode?(): void;
  /** Opens the desk in the browser of this computer. False: the desk does not run. */
  deskOpen?(): Promise<boolean>;
  deskAnswer?(n: number, yes: boolean): void;
  deskRemove?(id: string): void;
  deskLayouts?(layouts: DeskLayouts): void;
  deskPicture?(jpeg: Uint8Array): void;
  /** Which chats the phones can show. */
  deskChats?(chats: { twitch?: string; youtube?: string }): void;
  onDesk?(cb: (state: DeskState) => void): () => void;
  /** Only from the sites of the online search. */
  soundGet(url: string): Promise<{ type: string; data: Uint8Array<ArrayBuffer> }>;
}

declare global {
  interface Window { desktop?: DesktopBridge }
}

/** The error of the main process has a technical text, so the user gets a plain one. */
const plain = <T,>(work: Promise<T>, text: string): Promise<T> => work.catch((cause) => { throw new Error(text, { cause }); });

const fileOf = (bridge: DesktopBridge, id: number): SaveFile => ({
  write: (data, position) => plain(bridge.saveWrite(id, data, position), 'The disk is full or was removed'),
  done: () => plain(bridge.saveEnd(id, true), 'The file with this name is in use. Close it or choose another name'),
  cancel: async () => { await bridge.saveEnd(id, false); },
  reveal: () => bridge.reveal(id),
  beside: (text) => bridge.saveBeside(id, text),
  also: (ending, text) => bridge.saveAlso(id, ending, text),
  read: (position, length) => plain(bridge.saveRead(id, position, length), 'The finished file cannot be read'),
  free: () => bridge.saveFree(id),
});

export const desktopAdapter = (bridge: DesktopBridge): PlatformAdapter => ({
  name: 'desktop',
  free: () => bridge.recFree(),
  async getSound(url) {
    const { type, data } = await plain(bridge.soundGet(url), 'The file could not be loaded. Look at your internet connection');
    return new Blob([data], { type });
  },
  async save(name) {
    const id = await plain(bridge.saveOpen(name), 'Nothing can be saved in this folder');
    return id === null ? null : fileOf(bridge, id);
  },
  async saveMany(names) {
    const ids = await plain(bridge.saveFolder(names), 'Nothing can be saved in this folder');
    return ids && ids.map((id) => fileOf(bridge, id));
  },
});
