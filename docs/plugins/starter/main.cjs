// The program of the plugin. It runs beside the app with Node.js: it can read files, use the network and start other programs.
module.exports = (oneclick) => {
  oneclick.on('state', (now, before) => {
    if (now?.live.phase === 'live' && before?.live.phase !== 'live') oneclick.say('Starter: you are live');
  });
};
