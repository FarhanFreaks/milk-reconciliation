import { useEffect, useState } from 'react';
import Icon from './Icon.jsx';
export default function ThemeControl() {
  const [preference, setPreference] = useState(document.documentElement.dataset.themePref || 'system');
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)');
    function apply() {
      const dark = preference === 'dark' || (preference === 'system' && media.matches);
      document.documentElement.classList.toggle('dark', dark);
      document.documentElement.dataset.themePref = preference;
    }
    apply();
    try { localStorage.setItem('dairytrack_theme', preference); } catch {}
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [preference]);
  return <label className="theme-control" title="Appearance">
    <Icon name={preference === 'dark' ? 'moon' : 'sun'} />
    <select aria-label="Appearance" value={preference} onChange={event => setPreference(event.target.value)}>
      <option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option>
    </select>
  </label>;
}
