// The design system as a page of its own: `npm run dev`, then /design.html. It is not in the built app.
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ACCENTS } from '../data/catalog';
import { applyLook } from '../editor/look';
import { Segmented, Select } from '../editor/ui';
import { CHOICES, DEFAULTS } from '../model/settings';
import './index.css';
import { DesignParts } from './gallery';

function DesignPage() {
  const [tone, setTone] = useState(DEFAULTS.tone);
  const [accent, setAccent] = useState(DEFAULTS.accent);
  applyLook({ ...DEFAULTS, tone, accent });
  return (
    <main className="gal gal--page">
      <header className="gal__head">
        <h1>Design system</h1>
        <Segmented label="Background" options={CHOICES.tone} value={tone} onChange={setTone} />
        <Select label="Main color" value={accent} options={ACCENTS} onChange={setAccent} />
      </header>
      <DesignParts key={accent} accent={accent} />
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<StrictMode><DesignPage /></StrictMode>);
