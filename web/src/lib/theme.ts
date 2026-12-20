import { useCallback, useEffect, useState } from 'react';

/**
 * The theme preference. Only this preference is kept in local storage (never tokens). The console
 * is dark first: without a stored choice it is dark.
 */
export type ThemePref = 'light' | 'dark' | 'system';

const KEY = 'yuki-web-theme';

function readPref(): ThemePref {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'system' ? v : 'dark';
  } catch {
    return 'dark';
  }
}

function systemDark(): boolean {
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

/** Sets the `dark` class on <html> for a preference. */
export function applyTheme(pref: ThemePref = readPref()): void {
  const dark = pref === 'dark' || (pref === 'system' && systemDark());
  document.documentElement.classList.toggle('dark', dark);
}

/** The theme preference with a setter that persists and applies it. */
export function useTheme(): { pref: ThemePref; setPref: (p: ThemePref) => void } {
  const [pref, setPrefState] = useState<ThemePref>(readPref);
  useEffect(() => {
    applyTheme(pref);
    if (pref !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (): void => {
      applyTheme('system');
    };
    mq.addEventListener('change', onChange);
    return () => {
      mq.removeEventListener('change', onChange);
    };
  }, [pref]);
  const setPref = useCallback((p: ThemePref) => {
    try {
      if (p === 'dark') localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, p);
    } catch {
      // storage unavailable: keep it for this page only
    }
    setPrefState(p);
  }, []);
  return { pref, setPref };
}
