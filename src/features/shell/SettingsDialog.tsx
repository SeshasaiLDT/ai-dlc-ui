import { useSession } from '../../app/PlatformContext';
import { useTheme, type ThemePreference } from '../../app/theme';
import { Dialog } from '../../components/Dialog';

const CHOICES: [ThemePreference, string, string][] = [
  ['system', 'System', 'Follow this device'],
  ['light', 'Light', 'Always light'],
  ['dark', 'Dark', 'Always dark'],
];

export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const [theme, setTheme] = useTheme();
  const session = useSession();
  return (
    <Dialog title="Settings" onClose={onClose}>
      <fieldset className="modes">
        <legend>Appearance</legend>
        {CHOICES.map(([value, label, hint]) => (
          <label key={value}>
            <input
              type="radio"
              name="theme"
              checked={theme === value}
              onChange={() => setTheme(value)}
            />
            {label}
            <span className="meta"> · {hint}</span>
          </label>
        ))}
      </fieldset>
      <p className="meta">
        Appearance is remembered in this browser. Signed in as{' '}
        <strong>{session.displayName}</strong>.
      </p>
      <div className="actions">
        <button type="button" className="primary" onClick={onClose}>
          Done
        </button>
      </div>
    </Dialog>
  );
}
