import { Icon } from '../../components/Icon';
import { useUpdate } from './useUpdate';

/** The update in the bar of the editor. It stays there when the card is closed with Later. */
export function UpdateButton() {
  const up = useUpdate();
  const bridge = window.desktop;
  if (!bridge || up.state === 'none') return null;
  const [text, title, act] =
    up.state === 'available' ? [`Update to ${up.version}`, 'A new version is ready to download', () => bridge.updateDo('download')]
    : up.state === 'downloading' ? [`Downloading ${up.percent ?? 0}%`, 'The app keeps working while it downloads', undefined]
    : up.state === 'ready' ? ['Restart to update', `Version ${up.version} is downloaded. The app closes and opens again`, () => bridge.updateDo('install')]
    : ['Update failed. Try again', 'Check the internet connection', () => bridge.updateDo('download')];
  return (
    <button type="button" className={`topbar__btn ${up.state === 'ready' ? 'topbar__btn--main' : 'topbar__btn--line'}`} title={title} disabled={!act} onClick={act}>
      <Icon name="update" size={14} /> <span>{text}</span>
    </button>
  );
}
