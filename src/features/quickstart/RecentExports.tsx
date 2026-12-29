// The finished videos of the computer, to find them again. The list is kept by electron/recentExports.cjs.
import { useEffect, useState } from 'react';
import { IconButton } from '../../editor/ui';

export function RecentExports() {
  const [list, setList] = useState<{ name: string; at: number }[]>([]);
  useEffect(() => {
    let there = true;
    void window.desktop?.recentList?.().then((l) => { if (there) setList(l); }).catch(() => {});
    return () => { there = false; };
  }, []);
  if (!list.length) return null;
  return (
    <section className="home__section" aria-labelledby="home-exports">
      <h3 id="home-exports" className="caption">Recent exports</h3>
      <ul className="home__exports">
        {list.map((e) => (
          <li key={e.at}>
            <span title={e.name}>{e.name}</span>
            <small>{new Date(e.at).toLocaleDateString([], { day: 'numeric', month: 'short' })}</small>
            <IconButton icon="folder" label={`Show ${e.name} in folder`} size={14} onClick={() => window.desktop?.recentShow?.(e.at)} />
          </li>
        ))}
      </ul>
    </section>
  );
}
