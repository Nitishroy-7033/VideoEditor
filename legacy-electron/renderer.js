// Renderer: preview, timeline, in/out points. Heavy work goes to main via window.api.
const $ = (id) => document.getElementById(id);
const video = $('video');
let filePath = null;
let inPt = 0, outPt = 0;

window.api.ffmpegVersion().then((v) => {
  $('ff').textContent = v ? v.replace(/ Copyright.*/, '') : 'FFmpeg NOT found on PATH';
});

$('open').onclick = async () => {
  const p = await window.api.openVideo();
  if (!p) return;
  filePath = p;
  $('file').textContent = p;
  video.src = 'file:///' + p.replace(/\\/g, '/');
};

video.onloadedmetadata = () => {
  inPt = 0;
  outPt = video.duration;
  ['setIn', 'setOut', 'preview', 'export'].forEach((id) => ($(id).disabled = false));
  draw();
};

video.ontimeupdate = () => {
  // Stop at the out point while previewing the selection.
  if (previewing && video.currentTime >= outPt) { video.pause(); previewing = false; }
  draw();
};

function draw() {
  const d = video.duration || 1;
  $('range').style.left = (inPt / d) * 100 + '%';
  $('range').style.width = ((outPt - inPt) / d) * 100 + '%';
  $('playhead').style.left = (video.currentTime / d) * 100 + '%';
  $('times').textContent =
    `In ${inPt.toFixed(2)}s · Out ${outPt.toFixed(2)}s · Length ${(outPt - inPt).toFixed(2)}s`;
}

$('timeline').onclick = (e) => {
  const r = e.currentTarget.getBoundingClientRect();
  video.currentTime = ((e.clientX - r.left) / r.width) * (video.duration || 0);
};

const setIn = () => { inPt = Math.min(video.currentTime, outPt); draw(); };
const setOut = () => { outPt = Math.max(video.currentTime, inPt); draw(); };
$('setIn').onclick = setIn;
$('setOut').onclick = setOut;
document.onkeydown = (e) => {
  if (!filePath) return;
  if (e.key === 'i') setIn();
  if (e.key === 'o') setOut();
};

let previewing = false;
$('preview').onclick = () => { video.currentTime = inPt; previewing = true; video.play(); };

window.api.onProgress((v) => ($('barFill').style.width = v * 100 + '%'));

$('export').onclick = async () => {
  $('export').disabled = true;
  $('barFill').style.width = '0';
  $('msg').textContent = 'Exporting…';
  const r = await window.api.exportTrim({ input: filePath, start: inPt, end: outPt });
  if (r.ok) $('barFill').style.width = '100%';
  $('msg').textContent = r.message;
  $('export').disabled = false;
};
