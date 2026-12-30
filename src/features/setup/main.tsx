// The page inside the installer: `npm run dev`, then /setup.html. `npm run build:setup` puts it into the installer. It is not in the built app.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { SetupApp } from './index';

createRoot(document.getElementById('root')!).render(<StrictMode><SetupApp /></StrictMode>);
