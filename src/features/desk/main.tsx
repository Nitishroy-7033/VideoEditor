// The page of the phone desk, that the computer gives to a phone (electron/desk.cjs). `npm run build` puts it into dist as desk.html.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { DeskPage } from './DeskPage';
import { begin } from './link';

begin();
createRoot(document.getElementById('root')!).render(<StrictMode><DeskPage /></StrictMode>);
