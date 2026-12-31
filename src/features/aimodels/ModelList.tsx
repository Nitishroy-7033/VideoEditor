// Settings > Storage: the AI models on this device, with their space and a way to remove them.
import { useEffect, useState } from 'react';
import { Button } from '../../editor/ui';
import { MODELS, type ModelId } from './models';
import { deleteModel, modelSize } from './store';

const mb = (n: number) => `${Math.round(n / 1e6)} MB`;

export function ModelList() {
  const [sizes, setSizes] = useState<Partial<Record<ModelId, number>>>({});
  const [again, setAgain] = useState(0);
  useEffect(() => {
    let there = true;
    void Promise.all(MODELS.map(async (m) => [m.id, await modelSize(m.id).catch(() => 0)] as const)).then((all) => { if (there) setSizes(Object.fromEntries(all)); });
    return () => { there = false; };
  }, [again]);
  return (
    <ul className="modellist">
      {MODELS.map((m) => {
        const size = sizes[m.id] ?? 0;
        return (
          <li key={m.id}>
            <span><b>{m.name}</b><small>{m.use}, {m.license}. {size ? `${mb(size)} on this device` : `${m.mb} MB, downloaded on the first use`}</small></span>
            <Button icon="trash" disabled={!size} onClick={() => void deleteModel(m.id).then(() => setAgain((n) => n + 1))}>Remove</Button>
          </li>
        );
      })}
    </ul>
  );
}
