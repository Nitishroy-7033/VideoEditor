// Folders that the user chooses once: finished recordings and exports go straight there, without a dialog each time.
// The page never sends a path: it asks to choose, to open or to forget a folder by its kind.
const fs = require('fs');
const path = require('path');

const KINDS = ['recordings', 'exports'];
const TITLES = { recordings: 'Folder for recordings', exports: 'Folder for exports' };

function createFolders(file) {
  let now = null;
  const read = () => {
    if (now) return now;
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
      now = Object.fromEntries(KINDS.filter((k) => typeof raw[k] === 'string' && path.isAbsolute(raw[k])).map((k) => [k, raw[k]]));
    } catch { now = {}; }
    return now;
  };
  const write = () => fs.promises.writeFile(file, JSON.stringify(now, null, 2));
  const kindOf = (kind) => { if (!KINDS.includes(kind)) throw new Error('Bad folder'); return kind; };
  return {
    /** The folder of this kind, when it was chosen and is still there. */
    get(kind) {
      const dir = read()[kindOf(kind)];
      return dir && fs.existsSync(dir) ? dir : null;
    },
    /** What the page may know: the paths are the user's own, to show them. A folder that went away is said. */
    list: () => Object.fromEntries(KINDS.map((k) => [k, read()[k] ? { path: read()[k], there: fs.existsSync(read()[k]) } : null])),
    async choose(kind, ask) {
      const res = await ask({ title: TITLES[kindOf(kind)], defaultPath: read()[kind], properties: ['openDirectory', 'createDirectory'] });
      if (res.canceled || !res.filePaths[0]) return false;
      read()[kind] = res.filePaths[0];
      await write();
      return true;
    },
    async forget(kind) {
      delete read()[kindOf(kind)];
      await write();
    },
  };
}

/** A name that Windows, macOS and Linux all take. */
const cleanFileName = (name) => String(name).replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Recording';

/** Puts a finished recording into the folder under its own name. A file that is there already is never replaced. */
async function keepIn(dir, from, name) {
  const { name: base, ext } = path.parse(cleanFileName(name));
  let to = path.join(dir, `${base}${ext}`);
  for (let n = 2; fs.existsSync(to); n++) to = path.join(dir, `${base} (${n})${ext}`);
  try {
    await fs.promises.rename(from, to);
  } catch {
    await fs.promises.copyFile(from, to, fs.constants.COPYFILE_EXCL); // another disk: copied, the original is removed after
    await fs.promises.rm(from, { force: true });
  }
  return to;
}

module.exports = { createFolders, keepIn, cleanFileName, KINDS };
