import { useEffect, useState } from 'react';
import useLocalStorage from './useLocalStorage';

export type Theme = 'light' | 'dark';
export type ThemeChoice = 'auto' | Theme;

const DARK_QUERY = '(prefers-color-scheme: dark)';

// The user's choice, and the theme to show now: 'auto' follows the device,
// also while the app is open. index.html and public/legal.js read the same
// saved choice before the first paint.
export const useTheme = () => {
    const [themeChoice, setThemeChoice] = useLocalStorage<ThemeChoice>('theme', 'auto');
    const [deviceIsDark, setDeviceIsDark] = useState(() => window.matchMedia(DARK_QUERY).matches);

    useEffect(() => {
        const query = window.matchMedia(DARK_QUERY);
        const update = () => setDeviceIsDark(query.matches);
        update();
        query.addEventListener('change', update);
        return () => query.removeEventListener('change', update);
    }, []);

    const theme: Theme = themeChoice === 'light' || themeChoice === 'dark'
        ? themeChoice
        : deviceIsDark ? 'dark' : 'light';
    return { theme, themeChoice, setThemeChoice };
};
