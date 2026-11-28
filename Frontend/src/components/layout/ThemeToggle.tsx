import { useSyncExternalStore } from 'react';
import { Moon, Sun } from 'lucide-react';

type Theme = 'light' | 'dark';

const STORAGE_KEY = 'caygame-theme';
const subscribers = new Set<() => void>();

const getTheme = (): Theme =>
  document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';

const subscribe = (callback: () => void) => {
  subscribers.add(callback);
  const handleStorage = (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY) return;
    document.documentElement.dataset.theme = event.newValue === 'light' ? 'light' : 'dark';
    document.documentElement.classList.toggle('dark', event.newValue !== 'light');
    callback();
  };
  window.addEventListener('storage', handleStorage);

  return () => {
    subscribers.delete(callback);
    window.removeEventListener('storage', handleStorage);
  };
};

const setTheme = (theme: Theme) => {
  localStorage.setItem(STORAGE_KEY, theme);
  document.documentElement.dataset.theme = theme;
  document.documentElement.classList.toggle('dark', theme === 'dark');
  subscribers.forEach((callback) => callback());
};

type ThemeToggleProps = {
  className?: string;
};

const ThemeToggle = ({ className = '' }: ThemeToggleProps) => {
  const theme = useSyncExternalStore(subscribe, getTheme, () => 'dark');
  const isDark = theme === 'dark';
  const Icon = isDark ? Sun : Moon;
  const label = isDark ? 'Chế độ sáng' : 'Chế độ tối';

  return (
    <button
      type="button"
      onClick={() => setTheme(isDark ? 'light' : 'dark')}
      aria-label={`Chuyển sang ${label.toLowerCase()}`}
      aria-pressed={isDark}
      title={`Chuyển sang ${label.toLowerCase()}`}
      className={`inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-500 dark:border-gaming-border dark:bg-gaming-card dark:text-slate-200 dark:hover:bg-slate-800 ${className}`}
    >
      <Icon className="h-4 w-4 text-orange-600" aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
};

export default ThemeToggle;
