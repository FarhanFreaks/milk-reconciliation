import Icon from './Icon.jsx';
export function ErrorNotice({ error }) {
  return error ? <div className="notice error" role="alert"><Icon name="alert" />
    <span>{error.message || 'Unable to reach the server.'}</span></div> : null;
}
export function Loading({ label = 'Loading…' }) {
  return <section className="surface loading" role="status" aria-busy="true">
    <span>{label}</span><div className="skeleton" /><div className="skeleton" /><div className="skeleton" />
  </section>;
}
export function LoadError({ error, retry }) {
  return <section className="surface empty-state"><h2>Unable to load data</h2>
    <ErrorNotice error={error} /><button className="primary" onClick={retry}>Retry</button></section>;
}
export function EmptyState({ title, children }) {
  return <section className="surface empty-state"><h2>{title}</h2>{children}</section>;
}
