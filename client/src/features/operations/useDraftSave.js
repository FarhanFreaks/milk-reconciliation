import { useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api.js';
import { useAuth } from '../auth/AuthContext.jsx';

// Each request replaces one complete section. Coalesce rapid edits while the
// previous save is in flight, and advance only after the latest edit succeeds.
export function useDraftSave(path, round, onSaved, goTo) {
  const { handleApiError } = useAuth();
  const version = useRef(round.rowVersion);
  const revision = useRef(0);
  const pending = useRef(null);
  const queued = useRef(null);
  const mounted = useRef(true);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  function markEdited() {
    revision.current += 1;
    queued.current = null;
    setDirty(true);
  }

  async function saveSection(body, destination) {
    const request = { body, destination, revision: revision.current };
    if (pending.current) {
      if (pending.current.revision === request.revision) {
        if (destination) pending.current.destination = destination;
      } else if (!queued.current || destination) {
        queued.current = request;
      }
      return;
    }
    pending.current = request;
    setBusy(true);
    setError(null);
    try {
      while (pending.current) {
        const current = pending.current;
        const result = await api(`${path}/${round.id}`, {
          method: 'PUT', body: { ...current.body, rowVersion: version.current },
        });
        if (!mounted.current) return;
        version.current = result.round.rowVersion;
        onSaved(result);
        if (revision.current === current.revision) {
          setDirty(false);
          if (current.destination) goTo(current.destination);
        }
        pending.current = queued.current;
        queued.current = null;
      }
    } catch (failure) {
      // Keep the original version on ambiguous failures. A manual retry
      // cannot overwrite a committed response that was lost in transit.
      if (mounted.current) {
        handleApiError(failure);
        setError(failure);
      }
    } finally {
      queued.current = null;
      pending.current = null;
      if (mounted.current) setBusy(false);
    }
  }
  return { dirty, busy, error, markEdited, saveSection };
}
