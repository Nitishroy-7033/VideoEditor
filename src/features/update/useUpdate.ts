import { useEffect, useState } from 'react';
import type { UpdateState } from '../../platform/desktop';

/** How far a newer version is. Always `none` in a browser and on a phone. */
export function useUpdate(): UpdateState {
  const [up, setUp] = useState<UpdateState>({ state: 'none' });
  useEffect(() => window.desktop?.onUpdate?.(setUp), []);
  return up;
}
