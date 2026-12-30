// Draws a part of the screen again when plugins come or go.
import { useSyncExternalStore } from 'react';
import { onPlugins, pluginsVersion } from '../model/plugins';

export const usePlugins = () => useSyncExternalStore(onPlugins, pluginsVersion);
