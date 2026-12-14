// Local SVG icons: no external icon fonts or CDN requests.
const paths = {
  drop: 'M12 3S5 11 5 15a7 7 0 0 0 14 0c0-4-7-12-7-12z M8 15a4 4 0 0 0 4 4',
  sun: 'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2M19 5l-2 2M7 17l-2 2 M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  moon: 'M20 15A8.5 8.5 0 0 1 9 4a8.5 8.5 0 1 0 11 11Z',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  eyeOff: 'M3 3l18 18 M10 5a11 11 0 0 1 12 7 15 15 0 0 1-3 4M6 6a15 15 0 0 0-4 6s3.5 7 10 7a11 11 0 0 0 5-1',
  lock: 'M5 11h14v10H5z M8 11V7a4 4 0 0 1 8 0v4',
  grid: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  check: 'M5 3h14v18H5z M8 12l3 3 5-6',
  report: 'M5 3h14v18H5z M8 8h8m-8 4h8m-8 4h5',
  more: 'M4 6h16M4 12h16M4 18h16',
  arrow: 'M4 12h15m-6-6 6 6-6 6',
  chevron: 'm6 9 6 6 6-6',
  refresh: 'M20 11A8 8 0 1 0 19 17M20 4v7h-7',
  alert: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 7v6m0 4h.01',
  filter: 'M4 7h16M7 12h10m-7 5h4',
  settings: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2',
};
export default function Icon({ name, size = 20 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
    aria-hidden="true"><path d={paths[name] || paths.alert} /></svg>;
}
