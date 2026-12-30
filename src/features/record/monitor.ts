// Hearing a source on this computer while recording or streaming, as the people who watch hear it. Best with headphones, else the speakers come back into the microphone.

let ears: AudioContext | null = null;
const heard = new Map<string, { stream: MediaStream; node: MediaStreamAudioSourceNode; gain: GainNode }>();

/** Plays the sound of a device, or stops it when `stream` is missing. `volume`: 0 to 2. */
function hear(device: string, stream: MediaStream | undefined, volume = 1) {
  const old = heard.get(device);
  if (old && old.stream === stream) { old.gain.gain.setTargetAtTime(volume, old.gain.context.currentTime, 0.02); return; }
  if (old) { old.node.disconnect(); old.gain.disconnect(); heard.delete(device); }
  if (!stream?.getAudioTracks().length) { if (!heard.size) void ears?.suspend(); return; }
  ears ??= new AudioContext({ latencyHint: 'interactive' });
  void ears.resume();
  const node = ears.createMediaStreamSource(new MediaStream(stream.getAudioTracks()));
  const gain = new GainNode(ears, { gain: volume });
  node.connect(gain).connect(ears.destination);
  heard.set(device, { stream, node, gain });
}
/** Plays these, and stops the rest. */
export function hearOnly(list: { device: string; stream?: MediaStream; volume: number }[]) {
  for (const id of [...heard.keys()]) if (!list.some((x) => x.device === id && x.stream)) hear(id, undefined);
  for (const x of list) if (x.stream) hear(x.device, x.stream, x.volume);
}
/** Stops everything that is heard. */
export const hearNothing = () => hearOnly([]);
