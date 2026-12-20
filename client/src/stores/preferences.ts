import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type Theme = 'system' | 'light' | 'dark';

interface Preferences {
  theme: Theme;
  notifications: boolean;
}

/** Settings of this browser. `public/theme.js` reads the same entry before the page is drawn. */
export const usePreferences = create<Preferences>()(
  persist((): Preferences => ({ theme: 'system', notifications: true }), { name: 'preferences' }),
);

const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');

function applyTheme(): void {
  const { theme } = usePreferences.getState();
  const dark = theme === 'dark' || (theme === 'system' && darkQuery.matches);
  document.documentElement.classList.toggle('dark', dark);
}

export function watchTheme(): void {
  applyTheme();
  usePreferences.subscribe(applyTheme);
  darkQuery.addEventListener('change', applyTheme);
}
