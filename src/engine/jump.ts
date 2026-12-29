// Moves a <video> to a time and waits until its picture is really there.

const PATIENCE = 300;

/**
 * "seeked" alone is not enough: on Android it comes before the picture can be drawn, so a copy made then is empty.
 * Where the browser tells when a picture is shown, this waits for that too, but not for long: it stays silent in a hidden window.
 */
export async function jump(el: HTMLVideoElement, to: number, ms = 15000): Promise<void> {
  const shown = 'requestVideoFrameCallback' in el && !document.hidden ? new Promise<void>((go) => {
    const look = () => el.requestVideoFrameCallback((_, { mediaTime }) => { if (!el.seeking && Math.abs(mediaTime - to) < 0.25) go(); else look(); });
    look();
  }) : null;
  await new Promise<void>((resolve, reject) => {
    const done = (error?: Error) => {
      clearTimeout(timer);
      el.removeEventListener('seeked', ok);
      el.removeEventListener('error', bad);
      if (error) reject(error); else resolve();
    };
    const ok = () => done();
    const bad = () => done(new Error('The video cannot be read'));
    const timer = setTimeout(() => done(new Error('The video takes too long to answer')), ms);
    el.addEventListener('seeked', ok);
    el.addEventListener('error', bad);
    el.currentTime = to;
  });
  if (shown) await Promise.race([shown, new Promise((go) => setTimeout(go, PATIENCE))]);
}
