// Builds the Linux app into release: an AppImage, that runs on every Linux, and a deb for Ubuntu and Debian.
// Run: npm run dist:linux. On Linux it builds here. Elsewhere it builds in Docker, because the packages need the tools and files of Linux.
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const run = (program, args, more) => {
  const { status, error } = spawnSync(program, args, { cwd: ROOT, stdio: 'inherit', ...more });
  if (error) console.error(`${program} cannot be started: ${error.message}`);
  if (status !== 0) process.exit(status ?? 1);
};

if (process.platform === 'linux') {
  run('npm', ['run', 'build']);
  run('npx', ['electron-builder', '--linux', '--publish', 'never']);
} else {
  mkdirSync(join(ROOT, 'release'), { recursive: true });
  // The sources are copied, so the packages of Linux never mix with those of this computer. The two volumes keep what was downloaded for the next time.
  const work = 'mkdir /work && cd /from && tar -cf - --exclude=./node_modules --exclude=./release --exclude=./dist --exclude=./dist-setup --exclude=./dist-site --exclude=./android --exclude=./website --exclude=./.git --exclude=./.claude --exclude=./test-results . | tar -xf - -C /work'
    + ' && cd /work && npm ci --no-audit --no-fund && npm run build && npx electron-builder --linux --publish never && cp release/*.AppImage release/*.deb release/latest-linux.yml /to/';
  run('docker', ['run', '--rm', '-v', `${ROOT}:/from:ro`, '-v', `${join(ROOT, 'release')}:/to`, '-v', 'oneclick-npm:/root/.npm', '-v', 'oneclick-cache:/root/.cache', 'node:24-bookworm', 'bash', '-c', work]);
}
console.log('The Linux app is in release');
