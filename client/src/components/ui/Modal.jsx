import { useEffect, useRef } from 'react';

import { SessionGuardBanner } from '../../features/auth/AuthContext.jsx';

// Native dialog supplies modal focus containment and keyboard handling.
export default function Modal({ title, children, onClose, forced = false, sheet = false }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => { if (dialog.open) dialog.close(); };
  }, []);
  return <dialog ref={ref} className={`modal ${sheet ? 'sheet' : ''}`} aria-label={title}
    onCancel={event => { event.preventDefault(); if (!forced) onClose?.(); }}>
    <div className="section-heading"><h2>{title}</h2>
      {!forced && <button className="icon-button" aria-label="Close dialog" onClick={onClose}>×</button>}
    </div><SessionGuardBanner inDialog />{children}
  </dialog>;
}
