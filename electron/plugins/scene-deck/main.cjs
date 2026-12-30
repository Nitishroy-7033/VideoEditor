// Changes the scenes by itself. This is in the program and not in the panel, so it goes on when the panel is closed.
module.exports = (oneclick) => {
  let timer = null;
  const set = () => {
    clearInterval(timer);
    const { turning, seconds = 10 } = oneclick.settings;
    if (!turning) return;
    timer = setInterval(() => {
      const { state } = oneclick;
      if (!state || state.scenes.length < 2) return;
      const now = state.scenes.findIndex((s) => s.id === state.scene);
      oneclick.do('scene.show', state.scenes[(now + 1) % state.scenes.length].id).catch((e) => oneclick.say(e.message));
    }, Math.max(2, seconds) * 1000);
  };
  oneclick.on('settings', set);
  set();
};
