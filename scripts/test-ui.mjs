// Tests in the real app: starts it on its own port, makes the test files, then runs tests/ui at the same time.
// Run: npm run test:ui, or only some: npm run test:ui -- audio color. It needs Chrome and ffmpeg on this computer.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const FILES = join(tmpdir(), 'video-editor-tests');
mkdirSync(FILES, { recursive: true });
// The files of earlier runs start with their time. Those of the last hour may belong to a run that still goes on.
for (const name of readdirSync(FILES)) if (/^\d{13}-/.test(name) && Number(name.slice(0, 13)) < Date.now() - 36e5) rmSync(join(FILES, name), { force: true });

/** Test files that are made once. Their content is known, so a test can check the result. */
const MAKE = {
  // Two scenes with a cut at 3 s, a moving picture, and a tone.
  'scenes.mp4': ['-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=3', '-f', 'lavfi', '-i', 'mandelbrot=s=640x360:r=30', '-f', 'lavfi', '-i', 'sine=440:r=48000:d=6',
    '-filter_complex', '[1:v]trim=0:3,setpts=PTS-STARTPTS[b];[0:v][b]concat=n=2:v=1[v]', '-map', '[v]', '-map', '2:a', '-t', '6', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-g', '30', '-c:a', 'aac'],
  // Something red on green, for the green screen.
  'green.mp4': ['-f', 'lavfi', '-i', 'color=0x00B140:s=640x360:r=30:d=3', '-vf', 'drawbox=x=220:y=80:w=200:h=200:color=red:t=fill', '-c:v', 'libx264', '-pix_fmt', 'yuv420p'],
  // The same with a darker part on the green at the right, like a shadow.
  'shadow.png': ['-f', 'lavfi', '-i', 'color=0x00B140:s=640x360', '-vf', 'format=gbrp,drawbox=x=420:y=80:w=100:h=200:color=0x006324:t=fill,drawbox=x=220:y=80:w=200:h=200:color=red:t=fill', '-frames:v', '1'],
  // A colorful square of 90 pixels that moves over grey from 80, 120 to 380, 180 in 3 seconds.
  'mover.mp4': ['-f', 'lavfi', '-i', 'color=0x606060:s=640x360:r=30:d=3', '-f', 'lavfi', '-i', 'testsrc2=s=90x90:r=1:d=1', '-filter_complex', '[1:v]trim=end_frame=1,loop=-1:1,setpts=N/30/TB[s];[0:v][s]overlay=x=80+100*t:y=120+20*t:shortest=0:eof_action=repeat', '-t', '3', '-c:v', 'libx264', '-pix_fmt', 'yuv420p'],
  // One second of tone, one of silence, three times.
  'pauses.wav': ['-f', 'lavfi', '-i', 'sine=300:r=48000:d=6', '-af', "volume='if(lt(mod(t,2),1),0.5,0)':eval=frame", '-ac', '2'],
  // A picture that shakes and turns a little, on top of a slow pan. The magenta square tells how much.
  'shaky.mp4': ['-f', 'lavfi', '-i', 'mandelbrot=s=960x600:r=30:start_scale=0.6', '-vf',
    "trim=end_frame=1,loop=120:1,setpts=N/30/TB,format=gbrp,drawbox=x=500:y=280:w=24:h=24:color=0xFF00FF:t=fill,rotate=a='0.012*sin(n*1.3)':bilinear=1,crop=640:360:x='130+n*0.4+10*sin(n*1.7)+5*sin(n*0.6)':y='120+8*sin(n*2.2+1)+4*sin(n*0.5)',format=yuv420p",
    '-frames:v', '120', '-c:v', 'libx264', '-crf', '14'],
  'photo.png': ['-f', 'lavfi', '-i', 'testsrc=s=800x600:d=1', '-frames:v', '1'],
};
for (const [name, args] of Object.entries(MAKE)) {
  const file = join(FILES, name);
  if (existsSync(file)) continue;
  const made = spawnSync('ffmpeg', ['-v', 'error', '-y', ...args, file], { stdio: 'inherit' });
  if (made.status !== 0) { console.error(`ffmpeg could not make ${name}`); process.exit(1); }
}

// A voice to listen to. Only Windows can speak without another program; elsewhere that test is skipped.
const voice = join(FILES, 'voice.wav');
if (process.platform === 'win32' && !existsSync(voice)) {
  spawnSync('powershell', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.SetOutputToWaveFile('${voice}'); $s.Speak('The quick brown fox jumps over the lazy dog. This is a small test of the video editor.'); $s.Dispose()`], { stdio: 'inherit' });
}

const only = process.argv.slice(2);
const tests = readdirSync(join(ROOT, 'tests/ui')).filter((f) => f.endsWith('.test.mjs') && (!only.length || only.some((o) => f.startsWith(o)))).map((f) => `tests/ui/${f}`);
if (!tests.length) { console.error('No tests with this name in tests/ui'); process.exit(1); }

// No hot reload: a file that is saved during the tests must not restart the page.
const server = await createServer({ root: ROOT, server: { port: 0, hmr: false, watch: { ignored: ['**'] }, fs: { strict: false } }, logLevel: 'error' });
await server.listen();
const url = `http://localhost:${server.httpServer.address().port}/`;
const run = spawn(process.execPath, ['--test', '--test-concurrency=4', '--test-reporter=spec', ...tests], { cwd: ROOT, stdio: 'inherit', env: { ...process.env, UI_URL: url, UI_FILES: FILES } });
run.on('exit', async (code) => { await server.close(); process.exit(code ?? 1); });
