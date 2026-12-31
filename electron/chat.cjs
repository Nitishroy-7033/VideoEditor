// The chat of a platform in a panel of the app. Twitch and YouTube send their chat pages with a rule that they may not be shown inside another page,
// so that rule is taken away, only for these chat pages and only when they are shown in a frame.
const { app, session } = require('electron');

const CHATS = ['https://www.twitch.tv/popout/*', 'https://www.twitch.tv/embed/*', 'https://www.youtube.com/live_chat*', 'https://kick.com/popout/*'];
const isChat = (url) => /^https:\/\/www\.twitch\.tv\/(popout|embed)\/[^/]+\/chat/.test(url) || /^https:\/\/www\.youtube\.com\/live_chat\b/.test(url) || /^https:\/\/kick\.com\/popout\/[\w-]+\/chat\b/.test(url);

function setUpChat() {
  void app.whenReady().then(() => {
    session.defaultSession.webRequest.onHeadersReceived({ urls: CHATS }, (details, answer) => {
      if (details.resourceType !== 'subFrame' || !isChat(details.url)) return answer({});
      const headers = Object.fromEntries(Object.entries(details.responseHeaders ?? {}).filter(([name]) => name.toLowerCase() !== 'x-frame-options').map(([name, values]) => [name,
        name.toLowerCase() === 'content-security-policy' ? values.map((v) => v.split(';').filter((rule) => !/^\s*frame-ancestors\b/i.test(rule)).join(';')) : values]));
      answer({ responseHeaders: headers });
    });
  });
}
module.exports = { setUpChat, isChat };
