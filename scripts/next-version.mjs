// Prints the version of the next release. .github/workflows/release.yml uses it. Run: node scripts/next-version.mjs
// It is one patch above the newest version tag. A higher version in package.json wins, so a larger step is set there by hand.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const parts = (v) => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(v)?.slice(1).map(Number);
const compare = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
const newest = (tags) => tags.map((t) => parts(t.trim())).filter(Boolean).sort(compare).at(-1);

/** `tag`: the pushed tag, if the run started from one. `here`: the tags of this commit. `all`: every tag. */
export function nextVersion({ own, tag = '', here = [], all = [] }) {
  if (tag) {
    if (!parts(tag)) throw new Error(`${tag} is not a version tag, as v1.2.3`);
    return parts(tag).join('.');
  }
  // This commit has a version already, for example when a run is started again.
  const mine = newest(here);
  if (mine) return mine.join('.');
  const now = parts(own);
  if (!now) throw new Error(`${own} in package.json is not a version, as 1.2.3`);
  const last = newest(all);
  if (!last || compare(now, last) > 0) return now.join('.');
  return `${last[0]}.${last[1]}.${last[2] + 1}`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const tags = (...args) => execFileSync('git', ['tag', ...args], { encoding: 'utf8' }).split('\n');
  const own = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
  console.log(nextVersion({ own, tag: process.env.GITHUB_REF_TYPE === 'tag' ? process.env.GITHUB_REF_NAME : '', here: tags('--points-at', 'HEAD'), all: tags() }));
}
