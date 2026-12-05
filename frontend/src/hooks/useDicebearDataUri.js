import { useEffect, useState } from 'react';

export function useDicebearDataUri(style, seed, size = 128) {
  const [uri, setUri] = useState(null);
  useEffect(() => {
    if (!style || !seed) {
      setUri(null);
      return undefined;
    }
    let cancelled = false;
    import('../services/dicebear-render.js')
      .then((mod) => {
        if (!cancelled) setUri(mod.generateDicebearDataUri(style, seed, size));
      })
      .catch(() => {
        if (!cancelled) setUri(null);
      });
    return () => { cancelled = true; };
  }, [style, seed, size]);
  return uri;
}