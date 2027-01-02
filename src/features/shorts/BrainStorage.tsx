// Settings > Storage: the AI of "Make Shorts", with its space and a way to remove it.
import { useEffect, useState } from 'react';
import { Button, Note } from '../../editor/ui';
import { brainState, canThink, deleteBrain } from './brain';

export const gb = (bytes: number) => `${(bytes / 1e9).toFixed(1)} GB`;

export function BrainStorage() {
  const [state, setState] = useState({ can: false, ready: false, left: 0, size: 0 });
  const [error, setError] = useState('');
  const look = () => void brainState().then(setState, () => {});
  useEffect(look, []);
  if (!canThink() || !state.can) return null;
  const remove = () => { setError(''); deleteBrain().catch((e) => setError((e as Error).message.replace(/^.*Error: /, ''))).finally(look); };
  return (
    <>
      <ul className="modellist">
        <li>
          <span><b>Gemma 4</b><small>Understands a long video for Make Shorts, Apache 2.0. {state.size ? `${gb(state.size)} on this device${state.ready ? '' : ', not complete'}` : `${gb(state.left)}, downloaded on the first use`}</small></span>
          <Button icon="trash" disabled={!state.size} onClick={remove}>Remove</Button>
        </li>
      </ul>
      {error && <Note bad>{error}</Note>}
    </>
  );
}
