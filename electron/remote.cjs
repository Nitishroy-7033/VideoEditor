// Remote control: speaks the language of obs-websocket 5, so tools that were made for OBS (Stream Deck, Companion, Touch Portal) can work with OneClick.
// Off by default, always with a password, and only for this computer until people open it for their network. What is not there is said with the code that obs-websocket has for it.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { pack, unpack } = require('./msgpack.cjs');
const { listen } = require('./websocket.cjs');

const PORT = 4455;
const JSON_WAY = 'obswebsocket.json';
const PACK_WAY = 'obswebsocket.msgpack';
/** Tools look at this to know which requests they may use. OneClick speaks the language of this version. */
const AS_OBS = '30.0.0';
const AS_SOCKET = '5.3.0';
const TRIES = 5; // wrong passwords, then everybody has to wait
const WAIT = 30000;
const LATE = 15000; // ms to give the password
const CODE = { good: 100, unknown: 204, failed: 205, notReady: 207, missing: 300, wrong: 400, range: 402, running: 500, notRunning: 501, paused: 502, notPaused: 503, noStudio: 506, notFound: 600, state: 604 };
const GROUP = { general: 1, config: 2, scenes: 4, inputs: 8, transitions: 16, outputs: 64, items: 128, ui: 1024 };
const NORMAL_EVENTS = 2047;
const sha = (text) => crypto.createHash('sha256').update(text).digest('base64');
const secretFor = (password, salt) => sha(password + salt);
/** What a client has to answer. */
const answerFor = (password, salt, challenge) => sha(secretFor(password, salt) + challenge);

class Refused extends Error { constructor(code, text) { super(text); this.code = code; } }
const timecode = (ms) => { const p = (n, l = 2) => String(Math.floor(n)).padStart(l, '0'); return `${p(ms / 3600000)}:${p((ms / 60000) % 60)}:${p((ms / 1000) % 60)}.${p(ms % 1000, 3)}`; };
const db = (volume) => (volume > 0 ? Math.max(-100, 20 * Math.log10(volume)) : -100);
const MOVES = [['cut', 'Cut'], ['fade', 'Fade'], ['slide', 'Slide'], ['push', 'Push'], ['zoom', 'Zoom'], ['wipe', 'Wipe']];

/** The requests, for the state of the studio (src/features/remote/studio.ts). */
function createRequests({ studio, version = '0.0.0', now = Date.now, stats = () => ({}) }) {
  const numbers = new Map(); // obs-websocket knows a source in a scene by a number
  const numberOf = (id) => { if (!numbers.has(id)) numbers.set(id, numbers.size + 1); return numbers.get(id); };
  const s = () => { if (!studio.state) throw new Refused(CODE.notReady, 'Open Record or Go live in OneClick first'); return studio.state; };
  const act = async (what, ...args) => { const a = await studio.do(what, ...args); if (a.error) throw new Refused(CODE.failed, a.error); return a.value; };
  const need = (d, ...names) => { const n = names.find((x) => d[x] !== undefined && d[x] !== null); if (!n) throw new Refused(CODE.missing, `Missing: ${names.join(' or ')}`); return d[n]; };
  const scene = (d, name = 'scene') => {
    const by = need(d, `${name}Name`, `${name}Uuid`);
    const found = d[`${name}Name`] !== undefined ? s().scenes.find((x) => x.name === by) : s().scenes.find((x) => x.id === by);
    if (!found) throw new Refused(CODE.notFound, `There is no scene "${by}"`);
    return found;
  };
  const input = (d) => {
    const by = need(d, 'inputName', 'inputUuid', 'sourceName', 'sourceUuid');
    const named = d.inputName !== undefined || d.sourceName !== undefined;
    const found = s().inputs.find((x) => (named ? x.name : x.id) === by);
    if (!found) throw new Refused(CODE.notFound, `There is no source "${by}"`);
    return found;
  };
  const sounding = (d) => { const i = input(d); if (!i.sound) throw new Refused(CODE.state, 'This source has no sound'); return i; };
  const item = (d) => {
    const where = scene(d);
    const n = need(d, 'sceneItemId');
    const found = where.items.find((x) => numberOf(x.id) === n);
    if (!found) throw new Refused(CODE.notFound, 'There is no such source in this scene');
    return { where, found };
  };
  const yes = (d, name) => { const v = need(d, name); if (typeof v !== 'boolean') throw new Refused(401, `${name} must be true or false`); return v; };
  const flag = (v) => ({ outputActive: v });
  const kindOf = (i) => `oneclick_${i.kind}`;
  const since = (at) => (at ? Math.max(0, now() - at) : 0);
  const moveName = () => s().moves.find((m) => m.id === s().move.kind)?.name ?? MOVES.find(([k]) => k === s().move.kind)?.[1] ?? s().move.kind;
  const transition = () => ({ transitionName: moveName(), transitionUuid: s().move.kind, transitionKind: `${s().move.kind}_transition`, transitionFixed: s().move.kind === 'cut', transitionDuration: s().move.ms, transitionConfigurable: false, transitionSettings: {} });
  const itemsOf = (where) => [...where.items].reverse().map((i, n) => ({ // the lowest layer first, as in OBS
    sceneItemId: numberOf(i.id), sceneItemIndex: n, sourceName: i.name, sourceUuid: i.id, sourceType: 'OBS_SOURCE_TYPE_INPUT', inputKind: kindOf(i), isGroup: null, sceneItemEnabled: i.on, sceneItemLocked: false, sceneItemBlendMode: 'OBS_BLEND_NORMAL', sceneItemTransform: {},
  }));
  const program = () => { const x = s().scenes.find((y) => y.id === s().scene); return { sceneName: x.name, sceneUuid: x.id, currentProgramSceneName: x.name, currentProgramSceneUuid: x.id }; };
  const preview = () => { if (!s().studioMode) throw new Refused(CODE.noStudio, 'Studio mode is off'); const x = s().scenes.find((y) => y.id === (s().next ?? s().scene)); return { sceneName: x.name, sceneUuid: x.id, currentPreviewSceneName: x.name, currentPreviewSceneUuid: x.id }; };
  const streamOn = () => s().live.phase !== 'off';
  const need501 = (v, text) => { if (!v) throw new Refused(CODE.notRunning, text); };
  const need500 = (v, text) => { if (v) throw new Refused(CODE.running, text); };

  const all = {
    GetVersion: () => ({ obsVersion: AS_OBS, obsWebSocketVersion: AS_SOCKET, rpcVersion: 1, availableRequests: Object.keys(all), supportedImageFormats: [], platform: 'windows', platformDescription: `OneClick ${version}` }),
    GetStats: () => ({ cpuUsage: 0, memoryUsage: 0, availableDiskSpace: 0, activeFps: s().live.fps ?? 0, averageFrameRenderTime: 0, renderSkippedFrames: 0, renderTotalFrames: 0, outputSkippedFrames: s().live.left ?? 0, outputTotalFrames: s().live.sent ?? 0, webSocketSessionIncomingMessages: 0, webSocketSessionOutgoingMessages: 0, ...stats() }),
    GetHotkeyList: () => ({ hotkeys: [] }),
    GetProfileList: () => ({ currentProfileName: 'OneClick', profiles: ['OneClick'] }),
    GetSceneCollectionList: () => ({ currentSceneCollectionName: 'OneClick', sceneCollections: ['OneClick'] }),
    GetVideoSettings: () => { const { width, height, fps } = s().video; return { baseWidth: width, baseHeight: height, outputWidth: width, outputHeight: height, fpsNumerator: fps, fpsDenominator: 1 }; },

    GetSceneList: () => {
      const { scenes, next, studioMode } = s();
      const p = studioMode ? scenes.find((x) => x.id === (next ?? s().scene)) : null;
      const { sceneName, sceneUuid } = program();
      return { currentProgramSceneName: sceneName, currentProgramSceneUuid: sceneUuid, currentPreviewSceneName: p?.name ?? null, currentPreviewSceneUuid: p?.id ?? null, scenes: [...scenes].reverse().map((x, n) => ({ sceneIndex: n, sceneName: x.name, sceneUuid: x.id })) };
    },
    GetGroupList: () => ({ groups: [] }),
    GetCurrentProgramScene: program,
    SetCurrentProgramScene: async (d) => { await act('scene.show', scene(d).id); },
    GetCurrentPreviewScene: preview,
    SetCurrentPreviewScene: async (d) => { preview(); await act('scene.next', scene(d).id); },
    GetStudioModeEnabled: () => ({ studioModeEnabled: s().studioMode }),
    SetStudioModeEnabled: async (d) => { await act('studio.mode', yes(d, 'studioModeEnabled')); },
    TriggerStudioModeTransition: async () => { preview(); if (s().next) await act('scene.switch'); },

    GetInputList: (d) => ({ inputs: s().inputs.filter((i) => !d.inputKind || kindOf(i) === d.inputKind).map((i) => ({ inputName: i.name, inputUuid: i.id, inputKind: kindOf(i), unversionedInputKind: kindOf(i) })) }),
    GetInputKindList: () => ({ inputKinds: [...new Set(s().inputs.map(kindOf))] }),
    GetSpecialInputs: () => { const of = (kind) => s().inputs.filter((i) => i.kind === kind).map((i) => i.name); const [sound, mic] = [of('sound'), of('mic')]; return { desktop1: sound[0] ?? null, desktop2: sound[1] ?? null, mic1: mic[0] ?? null, mic2: mic[1] ?? null, mic3: mic[2] ?? null, mic4: mic[3] ?? null }; },
    GetInputSettings: (d) => { const i = input(d); return { inputSettings: i.text === undefined ? {} : { text: i.text }, inputKind: kindOf(i) }; },
    SetInputSettings: async (d) => { const i = input(d); const { text } = need(d, 'inputSettings'); if (i.text === undefined || typeof text !== 'string') throw new Refused(CODE.state, 'Only the text of a text can be changed'); await act('text.set', i.id, text); },
    GetInputMute: (d) => ({ inputMuted: sounding(d).muted }),
    SetInputMute: async (d) => { await act('sound.mute', sounding(d).id, yes(d, 'inputMuted')); },
    ToggleInputMute: async (d) => { const i = sounding(d); await act('sound.mute', i.id, !i.muted); return { inputMuted: !i.muted }; },
    GetInputVolume: (d) => { const { volume } = sounding(d); return { inputVolumeMul: volume, inputVolumeDb: db(volume) }; },
    SetInputVolume: async (d) => {
      const i = sounding(d);
      need(d, 'inputVolumeMul', 'inputVolumeDb');
      const v = typeof d.inputVolumeMul === 'number' ? d.inputVolumeMul : d.inputVolumeDb <= -100 ? 0 : 10 ** (d.inputVolumeDb / 20);
      if (!(v >= 0 && v <= 20)) throw new Refused(CODE.range, 'This volume is not possible');
      await act('sound.volume', i.id, Math.min(2, v)); // twice as loud is the most
    },
    GetSourceActive: (d) => { const i = input(d); const on = s().scenes.find((x) => x.id === s().scene).items.some((x) => x.id === i.id && x.on); return { videoActive: on && streamOn(), videoShowing: on }; },
    GetSourceFilterList: () => ({ filters: [] }),

    GetSceneItemList: (d) => ({ sceneItems: itemsOf(scene(d)) }),
    GetSceneItemId: (d) => { const name = need(d, 'sourceName'); const found = scene(d).items.find((i) => i.name === name); if (!found) throw new Refused(CODE.notFound, `There is no source "${name}" in this scene`); return { sceneItemId: numberOf(found.id) }; },
    GetSceneItemSource: (d) => { const { found } = item(d); return { sourceName: found.name, sourceUuid: found.id }; },
    GetSceneItemEnabled: (d) => ({ sceneItemEnabled: item(d).found.on }),
    SetSceneItemEnabled: async (d) => { const { where, found } = item(d); const on = yes(d, 'sceneItemEnabled'); if (where.id !== s().scene) throw new Refused(CODE.state, 'Only in the scene that is shown now'); await act('source.show', found.id, on); },
    GetSceneItemLocked: (d) => { item(d); return { sceneItemLocked: false }; },

    GetTransitionKindList: () => ({ transitionKinds: s().moves.map((m) => `${m.id}_transition`) }),
    GetSceneTransitionList: () => ({ currentSceneTransitionName: moveName(), currentSceneTransitionUuid: s().move.kind, currentSceneTransitionKind: `${s().move.kind}_transition`, transitions: s().moves.map((m) => ({ transitionName: m.name, transitionUuid: m.id, transitionKind: `${m.id}_transition`, transitionFixed: m.id === 'cut', transitionConfigurable: false })) }),
    GetCurrentSceneTransition: transition,
    SetCurrentSceneTransition: async (d) => { const name = need(d, 'transitionName'); const found = s().moves.find((m) => m.name === name); if (!found) throw new Refused(CODE.notFound, `There is no movement "${name}"`); await act('move.set', { kind: found.id }); },
    SetCurrentSceneTransitionDuration: async (d) => { const ms = need(d, 'transitionDuration'); if (!(ms >= 50 && ms <= 20000)) throw new Refused(CODE.range, 'From 50 to 20000'); await act('move.set', { ms: Math.min(3000, ms) }); },
    GetCurrentSceneTransitionCursor: () => ({ transitionCursor: 1 }),

    GetStreamStatus: () => { const l = s().live; const ms = since(l.since); return { outputActive: l.phase === 'live', outputReconnecting: false, outputTimecode: timecode(ms), outputDuration: ms, outputCongestion: 0, outputBytes: 0, outputSkippedFrames: l.left ?? 0, outputTotalFrames: l.sent ?? 0 }; },
    ToggleStream: async () => { const on = streamOn(); await act(on ? 'live.end' : 'live.start'); return flag(!on); },
    StartStream: async () => { need500(streamOn(), 'You are live already'); await act('live.start'); },
    StopStream: async () => { need501(streamOn(), 'You are not live'); await act('live.end'); },
    GetRecordStatus: () => { const r = s().record; return { outputActive: r.on, outputPaused: r.paused, outputTimecode: timecode(since(r.since)), outputDuration: since(r.since), outputBytes: 0 }; },
    ToggleRecord: async () => { const { on } = s().record; await act(on ? 'record.stop' : 'record.start'); return flag(!on); },
    StartRecord: async () => { need500(s().record.on, 'A recording runs already'); await act('record.start'); },
    StopRecord: async () => { need501(s().record.on, 'No recording runs'); await act('record.stop'); return { outputPath: '' }; },
    ToggleRecordPause: async () => { need501(s().record.on, 'No recording runs'); const { paused } = s().record; await act(paused ? 'record.resume' : 'record.pause'); return { outputPaused: !paused }; },
    PauseRecord: async () => { need501(s().record.on, 'No recording runs'); if (s().record.paused) throw new Refused(CODE.paused, 'It is paused already'); await act('record.pause'); },
    ResumeRecord: async () => { need501(s().record.on, 'No recording runs'); if (!s().record.paused) throw new Refused(CODE.notPaused, 'It is not paused'); await act('record.resume'); },
    CreateRecordChapter: async () => { need501(s().record.on, 'No recording runs'); await act('record.mark'); },
    GetVirtualCamStatus: () => flag(false),
    GetReplayBufferStatus: () => flag(false),
    GetOutputList: () => ({ outputs: [] }),
    GetMonitorList: () => ({ monitors: [] }),
  };
  /** Never fails. */
  const run = async (type, data) => {
    if (!Object.hasOwn(all, type)) return { requestStatus: { result: false, code: CODE.unknown, comment: `OneClick has no "${type}"` } };
    try {
      const responseData = await all[type](data && typeof data === 'object' ? data : {});
      return { requestStatus: { result: true, code: CODE.good }, ...(responseData && { responseData }) };
    } catch (e) {
      return { requestStatus: { result: false, code: e instanceof Refused ? e.code : CODE.failed, comment: e instanceof Refused ? e.message : 'It did not work' } };
    }
  };
  /** What changed between two states, as events: [group, name, data]. */
  const events = (state, before) => {
    if (!state || !before) return [];
    const out = [];
    const nameOf = (id, from = state) => { const x = from.scenes.find((y) => y.id === id); return { sceneName: x?.name ?? '', sceneUuid: id }; };
    const list = (st) => JSON.stringify(st.scenes.map((x) => [x.id, x.name]));
    if (list(state) !== list(before)) {
      for (const x of state.scenes) { const old = before.scenes.find((y) => y.id === x.id); if (!old) out.push([GROUP.scenes, 'SceneCreated', { ...nameOf(x.id), isGroup: false }]); else if (old.name !== x.name) out.push([GROUP.scenes, 'SceneNameChanged', { sceneUuid: x.id, oldSceneName: old.name, sceneName: x.name }]); }
      for (const x of before.scenes) if (!state.scenes.some((y) => y.id === x.id)) out.push([GROUP.scenes, 'SceneRemoved', { ...nameOf(x.id, before), isGroup: false }]);
      out.push([GROUP.scenes, 'SceneListChanged', { scenes: [...state.scenes].reverse().map((x, n) => ({ sceneIndex: n, sceneName: x.name, sceneUuid: x.id })) }]);
    }
    if (state.studioMode !== before.studioMode) out.push([GROUP.ui, 'StudioModeStateChanged', { studioModeEnabled: state.studioMode }]);
    if (state.scene !== before.scene) {
      const name = { transitionName: state.moves.find((m) => m.id === state.move.kind)?.name ?? state.move.kind, transitionUuid: state.move.kind };
      out.push([GROUP.transitions, 'SceneTransitionStarted', name], [GROUP.scenes, 'CurrentProgramSceneChanged', nameOf(state.scene)], [GROUP.transitions, 'SceneTransitionEnded', name]);
    }
    if (state.studioMode && (state.next ?? state.scene) !== (before.next ?? before.scene)) out.push([GROUP.scenes, 'CurrentPreviewSceneChanged', nameOf(state.next ?? state.scene)]);
    if (state.move.kind !== before.move.kind) out.push([GROUP.transitions, 'CurrentSceneTransitionChanged', { transitionName: state.moves.find((m) => m.id === state.move.kind)?.name ?? state.move.kind, transitionUuid: state.move.kind }]);
    if (state.move.ms !== before.move.ms) out.push([GROUP.transitions, 'CurrentSceneTransitionDurationChanged', { transitionDuration: state.move.ms }]);
    for (const i of state.inputs) {
      const old = before.inputs.find((x) => x.id === i.id);
      const who = { inputName: i.name, inputUuid: i.id };
      if (!old) { out.push([GROUP.inputs, 'InputCreated', { ...who, inputKind: kindOf(i), unversionedInputKind: kindOf(i), inputSettings: {}, defaultInputSettings: {} }]); continue; }
      if (!i.sound) continue;
      if (old.muted !== i.muted) out.push([GROUP.inputs, 'InputMuteStateChanged', { ...who, inputMuted: i.muted }]);
      if (old.volume !== i.volume) out.push([GROUP.inputs, 'InputVolumeChanged', { ...who, inputVolumeMul: i.volume, inputVolumeDb: db(i.volume) }]);
    }
    for (const i of before.inputs) if (!state.inputs.some((x) => x.id === i.id)) out.push([GROUP.inputs, 'InputRemoved', { inputName: i.name, inputUuid: i.id }]);
    for (const x of state.scenes) for (const i of x.items) {
      const old = before.scenes.find((y) => y.id === x.id)?.items.find((y) => y.id === i.id);
      if (old && old.on !== i.on) out.push([GROUP.items, 'SceneItemEnableStateChanged', { ...nameOf(x.id), sceneItemId: numberOf(i.id), sceneItemEnabled: i.on }]);
    }
    const [l, was] = [state.live.phase, before.live.phase];
    if (l !== was) out.push([GROUP.outputs, 'StreamStateChanged', { outputActive: l === 'live', outputState: `OBS_WEBSOCKET_OUTPUT_${{ off: 'STOPPED', starting: 'STARTING', live: 'STARTED', ending: 'STOPPING' }[l]}` }]);
    const [r, had] = [state.record, before.record];
    const turned = (active, name) => out.push([GROUP.outputs, 'RecordStateChanged', { outputActive: active, outputState: `OBS_WEBSOCKET_OUTPUT_${name}`, outputPath: '' }]);
    if (r.on !== had.on) turned(r.on, r.on ? 'STARTED' : 'STOPPED');
    else if (r.paused !== had.paused) turned(true, r.paused ? 'PAUSED' : 'RESUMED');
    return out;
  };
  return { run, events, names: Object.keys(all) };
}

/** The server. `password` is always needed. */
async function createRemote({ studio, port = PORT, password, network = false, version, stats, onCount = () => {} }) {
  const requests = createRequests({ studio, version, stats });
  const known = new Map(); // clients that gave the password, with the events that they want
  let wrong = 0;
  let closedUntil = 0;
  const count = () => onCount(known.size);
  const server = await listen({
    port, hosts: network ? ['0.0.0.0'] : ['127.0.0.1', '::1'], protocols: [JSON_WAY, PACK_WAY],
    onClient(client) {
      const send = (op, d) => client.send(client.protocol === PACK_WAY ? pack({ op, d }) : JSON.stringify({ op, d }));
      client.tell = send;
      if (Date.now() < closedUntil) return client.close(4009, 'Too many wrong passwords. Wait a little');
      const [salt, challenge] = [0, 1].map(() => crypto.randomBytes(32).toString('base64'));
      const late = setTimeout(() => { if (!known.has(client)) client.close(4007, 'No password was given'); }, LATE);
      client.onClose = () => { clearTimeout(late); if (known.delete(client)) count(); };
      const wants = (d) => (Number.isInteger(d.eventSubscriptions) ? d.eventSubscriptions : NORMAL_EVENTS);
      send(0, { obsWebSocketVersion: AS_SOCKET, rpcVersion: 1, authentication: { challenge, salt } });
      let work = Promise.resolve();
      const take = async (m) => {
        const { op, d } = m;
        if (!d || typeof d !== 'object') return client.close(4003, 'The field "d" is missing');
        if (!known.has(client)) {
          if (op !== 1) return client.close(4007, 'Give the password first');
          const given = Buffer.from(String(d.authentication ?? ''));
          const right = Buffer.from(answerFor(password, salt, challenge));
          if (given.length !== right.length || !crypto.timingSafeEqual(given, right)) {
            if (++wrong >= TRIES) { wrong = 0; closedUntil = Date.now() + WAIT; }
            return client.close(4009, 'The password is wrong');
          }
          if (d.rpcVersion !== 1) return client.close(4010, 'Only version 1 is known');
          wrong = 0;
          known.set(client, wants(d));
          count();
          return send(2, { negotiatedRpcVersion: 1 });
        }
        if (op === 1) return client.close(4008, 'The password was given already');
        if (op === 3) { known.set(client, wants(d)); return send(2, { negotiatedRpcVersion: 1 }); }
        if (op === 6) return send(7, { requestType: d.requestType, requestId: d.requestId, ...(await requests.run(String(d.requestType), d.requestData)) });
        if (op === 8) {
          const results = [];
          for (const r of (Array.isArray(d.requests) ? d.requests : []).slice(0, 200)) {
            const answer = r?.requestType === 'Sleep' ? (await new Promise((done) => setTimeout(done, Math.min(50000, Math.max(0, r.requestData?.sleepMillis || 0)))), { requestStatus: { result: true, code: CODE.good } }) : await requests.run(String(r?.requestType), r?.requestData);
            results.push({ requestType: r?.requestType, ...(r?.requestId !== undefined && { requestId: r.requestId }), ...answer });
            if (d.haltOnFailure && !answer.requestStatus.result) break;
          }
          return send(9, { requestId: d.requestId, results });
        }
        return client.close(4006, 'Unknown op');
      };
      client.onMessage = (data) => {
        let m;
        try { m = typeof data === 'string' ? JSON.parse(data) : unpack(data); if (!m || typeof m !== 'object') throw new Error(); } catch { return client.close(4002, 'This message cannot be read'); }
        work = work.then(() => take(m)).catch(() => {}); // one after the other, as they came
      };
    },
  });
  const stopWatching = studio.watch((state, before) => {
    if (!known.size) return;
    for (const [group, eventType, eventData] of requests.events(state, before)) for (const [client, wants] of known) if (wants & group) client.tell(5, { eventType, eventIntent: group, eventData });
  });
  return { port: server.port, close() { stopWatching(); server.close(); }, count: () => known.size };
}

/* ---------- In the app ---------- */

const newPassword = () => crypto.randomBytes(12).toString('base64url');
function setUpRemote({ getWin, studio }) {
  const { app, ipcMain } = require('electron');
  const file = () => path.join(app.getPath('userData'), 'remote.json');
  let kept = null;
  let running = null;
  let why = '';
  let work = Promise.resolve();
  const turn = (fn) => { const now = work.catch(() => {}).then(fn); work = now; return now; };
  const shown = () => ({ on: kept.on, port: kept.port, password: kept.password, network: kept.network, running: !!running, count: running?.count() ?? 0, why, hosts: kept.network ? require('./link.cjs').addresses() : ['localhost'] });
  const tell = () => { const w = getWin(); if (w && !w.isDestroyed()) w.webContents.send('remote', shown()); };
  const open = async () => {
    running?.close();
    running = null;
    why = '';
    if (kept.on) {
      try { running = await createRemote({ studio, port: kept.port, password: kept.password, network: kept.network, version: app.getVersion(), onCount: tell }); } catch (e) {
        why = e.code === 'EADDRINUSE' ? `The port ${kept.port} is in use, maybe by OBS. Close it or choose another port` : 'It could not be started';
      }
    }
    tell();
  };
  const load = () => turn(async () => {
    if (kept) return;
    let raw = {};
    try { raw = JSON.parse(await fs.promises.readFile(file(), 'utf8')) ?? {}; } catch { /* the first time */ }
    const port = Number.isInteger(raw.port) && raw.port >= 1024 && raw.port <= 65535 ? raw.port : PORT;
    kept = { on: raw.on === true, port, password: typeof raw.password === 'string' && raw.password.length >= 6 ? raw.password : newPassword(), network: raw.network === true };
    await open();
  });
  ipcMain.handle('remote-state', async () => { await load(); return shown(); });
  /** `password: true` makes a new one. */
  ipcMain.handle('remote-set', async (_e, next) => {
    await load();
    return turn(async () => {
      const n = next && typeof next === 'object' ? next : {};
      if (n.on !== undefined) kept.on = n.on === true;
      if (n.network !== undefined) kept.network = n.network === true;
      if (Number.isInteger(n.port) && n.port >= 1024 && n.port <= 65535) kept.port = n.port;
      if (n.password === true) kept.password = newPassword();
      await fs.promises.writeFile(file(), JSON.stringify(kept), { mode: 0o600 });
      await open();
      return shown();
    });
  });
  void app.whenReady().then(load);
  return { close() { running?.close(); } };
}
module.exports = { setUpRemote, createRemote, createRequests, answerFor, PORT };
