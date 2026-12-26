// Picks the right adapter at runtime. The rest of the app never checks the platform itself.
import { Capacitor } from '@capacitor/core';
import type { PlatformAdapter } from './types';
import { desktopAdapter } from './desktop';
import { androidAdapter } from './android';
import { webAdapter } from './web';

export function getPlatform(): PlatformAdapter {
  if (window.desktop) return desktopAdapter(window.desktop);
  if (Capacitor.getPlatform() === 'android') return androidAdapter;
  return webAdapter;
}

export type { PlatformAdapter, SaveFile } from './types';
