// Tells where the built-in screen is, as x,y. For test windows that are not made by Electron. Empty without a built-in screen.
const { app, screen } = require('electron');
app.whenReady().then(() => {
  const own = screen.getAllDisplays().find((d) => d.internal);
  // In real pixels, as other programs count them.
  if (own) { const p = screen.dipToScreenPoint({ x: own.bounds.x + 40, y: own.bounds.y + 40 }); console.log(`place ${p.x},${p.y}`); }
  app.exit();
});
