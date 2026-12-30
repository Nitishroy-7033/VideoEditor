// The line between this page and the Windows program around it (build/setup/host).
// In a browser there is no such program. During development a pretended one answers, so the page can be seen and tested:
// http://localhost:5173/setup.html?mode=update&running=1&fail=1&full=1&seconds=20
import type { Ask, Hello, Mode, Told } from './state';

export interface Bridge { ask(a: Ask): void; listen(told: (t: Told) => void): () => void }

interface WebView { postMessage(text: string): void; addEventListener(type: 'message', f: (e: MessageEvent<string>) => void): void; removeEventListener(type: 'message', f: (e: MessageEvent<string>) => void): void }

function real(view: WebView): Bridge {
  return {
    ask: (a) => view.postMessage(JSON.stringify(a)),
    listen(told) {
      const get = (e: MessageEvent<string>) => told(JSON.parse(e.data) as Told);
      view.addEventListener('message', get);
      return () => view.removeEventListener('message', get);
    },
  };
}

function pretended(): Bridge {
  const wish = new URLSearchParams(location.search);
  const mode = (wish.get('mode') ?? 'install') as Mode;
  const seconds = Number(wish.get('seconds') ?? 20);
  const asked: Ask[] = ((window as unknown as { asked?: Ask[] }).asked = []);
  const hello: Hello = {
    mode, auto: wish.has('auto'), version: '0.3.0', from: mode === 'install' ? '' : '0.2.0', folder: 'C:\\Users\\You\\AppData\\Local\\Programs\\OneClick', fixed: mode !== 'install',
    free: wish.has('full') ? 3e8 : 84e9, need: 1e9, desktop: true, running: wish.has('running'), admin: wish.has('admin'),
  };
  let tell: (t: Told) => void = () => {};
  const work = () => {
    const from = performance.now();
    const timer = window.setInterval(() => {
      const percent = ((performance.now() - from) / 10 / seconds);
      if (wish.has('fail') && percent > 40) { clearInterval(timer); tell({ type: 'failed', problem: 'Windows could not write a file. Close other programs and try again.' }); return; }
      if (percent >= 100) { clearInterval(timer); tell({ type: 'done' }); return; }
      tell({ type: 'progress', percent, step: mode === 'remove' ? (percent < 10 ? 0 : percent < 90 ? 1 : 2) : percent < 8 ? 0 : percent < 55 ? 1 : percent < 94 ? 2 : 3 });
    }, 200);
  };
  return {
    ask(a) {
      asked.push(a);
      if (a.do === 'ready') window.setTimeout(() => tell({ type: 'hello', ...hello }), 50);
      if (a.do === 'browse') tell({ type: 'folder', folder: 'D:\\Programs\\OneClick', free: 412e9, problem: '' });
      if (a.do === 'start') work();
    },
    listen(told) { tell = told; return () => { tell = () => {}; }; },
  };
}

const view = (window as unknown as { chrome?: { webview?: WebView } }).chrome?.webview;
export const bridge: Bridge = view ? real(view) : import.meta.env.DEV ? pretended() : { ask() {}, listen: () => () => {} };
