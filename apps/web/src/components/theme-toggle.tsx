import { LaptopMinimal, Moon, SunMedium, type LucideIcon } from 'lucide-react';

import { Button } from '@bzk/ui';

import { type Theme, useTheme } from './theme-provider.js';

const OPTIONS: Array<{ value: Theme; label: string; icon: LucideIcon }> = [
  { value: 'light', label: 'Light', icon: SunMedium },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: LaptopMinimal },
];

export function ThemeToggle() {
  const { theme, setTheme } = useTheme();

  return (
    <div className="inline-flex items-center rounded-lg border border-border bg-background p-1 shadow-sm">
      {OPTIONS.map(({ value, label, icon: Icon }) => {
        const active = theme === value;

        return (
          <Button
            key={value}
            type="button"
            size="sm"
            variant={active ? 'secondary' : 'ghost'}
            className="h-8 gap-2 px-3"
            aria-label={label}
            aria-pressed={active}
            onClick={() => setTheme(value)}
          >
            <Icon className="h-4 w-4" />
            <span className="hidden sm:inline">{label}</span>
          </Button>
        );
      })}
    </div>
  );
}
