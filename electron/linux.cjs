// What is different on Linux. With Wayland a program cannot see which screens and windows there are: the computer shows its own window to choose one, each time a screen is asked for.
const LINUX = process.platform === 'linux';
/** Does this computer ask by itself which screen it gives? */
const asksItself = (platform, env) => platform === 'linux' && (env.XDG_SESSION_TYPE ? env.XDG_SESSION_TYPE === 'wayland' : !!env.WAYLAND_DISPLAY);
const ASKS = asksItself(process.platform, process.env);
/** Stands in the list for whatever the person then chooses in the window of the computer. */
const ANY = { id: 'screen:any', name: 'Screen or window' };

/** What to give for this choice, when it is not one of the usual list. `page`: gives the web page with this id. `look`: asks the computer. */
async function pickOnLinux(want, frame, page, look) {
  if (!LINUX || !want) return null;
  if (want.sound) return frame; // the picture is thrown away, so the app gives itself and nobody is asked for a screen
  if (!ASKS) return null;
  return want.id === ANY.id ? (await look())[0] ?? null : page(want.id);
}
module.exports = { ANY, ASKS, asksItself, pickOnLinux };
