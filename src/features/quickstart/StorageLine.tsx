// How much space the files of all projects take.
import { useEffect, useState } from 'react';
import { Button } from '../../editor/ui';
import { fileSizes } from '../../model/db';

const size = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`);

export function StorageLine({ again, onManage }: { again: unknown; onManage(): void }) {
  const [used, setUsed] = useState(0);
  useEffect(() => {
    let there = true;
    void fileSizes().then((s) => { if (there) setUsed(Object.values(s).reduce((a, b) => a + b, 0)); }).catch(() => {});
    return () => { there = false; };
  }, [again]);
  if (!used) return null;
  return (
    <p className="hint home__storage">
      Your files take {size(used)} on this device.
      <Button onClick={onManage}>Settings</Button>
    </p>
  );
}
