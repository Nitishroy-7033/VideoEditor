// What happens when a setting of the picture or the sound is changed, in plain words. One text for the recording, the stream and the export, so they never say different things.

export const EFFECTS = {
  bits: 'Higher: small text and movement stay sharp, but files are larger. Lower: smaller files, but text gets soft and movement gets blocks.',
  liveBits: 'Higher: small text is sharper, but the stream stops when your internet is too slow. Lower: safer on slow internet, but softer.',
  steady: 'Always the same: a still screen with text keeps its full sharpness, but files are larger. As needed: a quiet picture takes less space.',
  whole: 'Shorter: jumping and cutting in the video is faster. Longer: a little sharper for the same megabits, but jumping is slower.',
  liveWhole: 'Shorter: viewers who join see the picture sooner. Longer: a little sharper. Most platforms ask for 2 seconds.',
  size: 'Larger: text stays sharp when you zoom in, but files are larger and the computer works more. Larger than your screen or clip adds no detail.',
  liveSize: 'Larger: more detail, but it needs faster internet and a faster computer. Larger than your screen adds no detail.',
  fps: '60: smooth movement for games, but larger files and more work. 30: right for lessons and talking. 24: looks like a film.',
  liveFps: '60: smooth movement for games, but each picture is less sharp unless you send more megabits. 30: better for text.',
  encoder: 'Graphics card: fast, and other programs stay quick. Processor: often a little sharper, but slow, and it can make the computer lag.',
  speed: 'Less delay: viewers see you sooner. Better picture: a little sharper for the same megabits, with more delay and more work.',
  codec: 'H.264 plays everywhere. The newer ones make smaller files for the same picture, but old players may not open them.',
  sound: 'Higher: music sounds cleaner, and files grow a little. Lower: enough for a voice, but music sounds dull.',
  camera: 'Higher: a sharper face when the camera is shown large. It does not help when the camera itself cannot do it.',
  quality: 'Best: the sharpest text, and the largest file. Small file: quick to send, but small text gets soft.',
} as const;

/** How much space a recording of an hour needs, as "7.2 GB". `mbit`: megabits a second. */
export const spaceForHour = (mbit: number) => { const gb = (mbit * 3600) / 8 / 1000; return `${gb < 10 ? gb.toFixed(1) : Math.round(gb)} GB`; };
