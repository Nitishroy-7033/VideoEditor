// Keeps the screen of the phone on. The easy way of browsers works only on https, and this page comes over http. So a small black video plays behind the page.
import film from './awake.mp4?inline';

let video: HTMLVideoElement | null = null;
export function keepAwake() {
  if (video) { if (video.paused && !document.hidden) void video.play().catch(() => {}); return; }
  video = Object.assign(document.createElement('video'), { src: film, playsInline: true, loop: true, className: 'deskawake' });
  // An iPhone counts only a video with sound. This one has a silent sound track. On Android it is muted, so music on the phone plays on.
  video.muted = !/iPhone|iPad/.test(navigator.userAgent);
  video.setAttribute('aria-hidden', 'true');
  document.body.prepend(video);
  void video.play().catch(() => {});
  document.addEventListener('visibilitychange', keepAwake);
}
