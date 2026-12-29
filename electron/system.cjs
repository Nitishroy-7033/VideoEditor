// What this computer is, for the settings that the record view recommends (src/features/record/recommend.ts).
const { ipcMain, powerMonitor, screen } = require('electron');
const os = require('node:os');
const { cardSpeed } = require('./capture.cjs');

const WATCH = 1000; // ms in which it is measured how busy the computer is
const times = () => os.cpus().reduce((all, { times: t }) => ({ idle: all.idle + t.idle, sum: all.sum + t.user + t.nice + t.sys + t.idle + t.irq }), { idle: 0, sum: 0 });

function setUpSystem() {
  ipcMain.handle('system-facts', async () => {
    const before = times();
    await new Promise((done) => setTimeout(done, WATCH));
    const after = times();
    return {
      processor: (os.cpus()[0]?.model ?? '').trim(),
      cores: os.cpus().length,
      memory: os.totalmem(),
      busy: Math.min(1, Math.max(0, 1 - (after.idle - before.idle) / Math.max(1, after.sum - before.sum))),
      card: await cardSpeed(), // after the look at how busy it is, so the test does not count as another program
      battery: powerMonitor.isOnBatteryPower(),
      screens: screen.getAllDisplays().map((d) => ({ width: Math.round(d.size.width * d.scaleFactor), height: Math.round(d.size.height * d.scaleFactor) })),
    };
  });
}
module.exports = { setUpSystem };
