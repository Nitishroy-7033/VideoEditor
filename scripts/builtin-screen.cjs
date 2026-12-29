// Loaded before the app in the tests of the desktop app: every window opens on the built-in screen, so a connected monitor stays free.
// Without a built-in screen the windows open where they always do.
const { app, screen } = require('electron');
app.on('browser-window-created', (_e, win) => {
  const own = screen.getAllDisplays().find((d) => d.internal);
  if (!own) return;
  const put = () => {
    if (win.isDestroyed() || screen.getDisplayMatching(win.getBounds()).id === own.id) return;
    const { x, y, width, height } = own.workArea;
    const [w, h] = win.getSize();
    win.setPosition(Math.round(x + Math.max(0, width - w) / 2), Math.round(y + Math.max(0, height - h) / 2));
  };
  put();
  win.on('show', put);
});
