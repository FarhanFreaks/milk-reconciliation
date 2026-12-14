import { useEffect, useState } from 'react';
import { actorHeaders, api } from './api.js';
import { useAuth } from '../features/auth/AuthContext.jsx';

// Each URL has its own state. Abort old reads when the selected scope changes.
export function useResource(url, revision = 0) {
  const { handleApiError } = useAuth();
  const [result, setResult] = useState({ url: null, revision: -1, data: null, error: null });
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    api(url, { headers: actorHeaders(), signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setResult({ url, revision, data, error: null });
    }).catch(error => {
      if (controller.signal.aborted) return;
      handleApiError(error);
      setResult({ url, revision, data: null, error });
    });
    return () => controller.abort();
  }, [url, revision, handleApiError]);
  const current = result.url === url && result.revision === revision;
  return { data: current ? result.data : null, error: current ? result.error : null,
    loading: Boolean(url) && !current };
}
