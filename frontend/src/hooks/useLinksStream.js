import { useEffect, useRef, useState } from 'react';

const RECONNECT_MS = 2000;

export function useLinksStream(userId) {
  const [items, setItems] = useState([]);
  const [settings, setSettings] = useState(null);
  const [health, setHealth] = useState({});
  const [status, setStatus] = useState('connecting');
  const wsRef = useRef(null);

  useEffect(() => {
    if (!userId) return undefined;
    let closed = false;
    let timer = null;
    let ws = null;

    function connect() {
      const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
      ws = new WebSocket(`${proto}://${window.location.host}/links?user=${encodeURIComponent(userId)}`);
      wsRef.current = ws;
      setStatus('connecting');

      ws.onopen = () => setStatus('open');

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'snapshot' || msg.type === 'links') {
            setSettings(msg.data.settings ?? null);
            setItems(Array.isArray(msg.data.links) ? msg.data.links : []);
            setHealth(msg.data.health ?? {});
          } else if (msg.type === 'settings') {
            setSettings(msg.data.settings ?? null);
            setItems(Array.isArray(msg.data.links) ? msg.data.links : []);
          } else if (msg.type === 'health') {
            setHealth((prev) => ({ ...prev, ...(msg.data.health ?? {}) }));
          }
        } catch {
          // malformed frame → ignore
        }
      };

      ws.onclose = (event) => {
        setStatus('closed');
        // permanent close (e.g. invalid user, user deleted) → never reconnect
        if (closed) return;
        if (event.code === 4004 || event.code === 1000) return;
        timer = setTimeout(connect, RECONNECT_MS);
      };

      ws.onerror = () => setStatus('connecting');
    }

    connect();

    return () => {
      closed = true;
      clearTimeout(timer);
      const target = ws;
      ws = null;
      if (!target) return;
      target.onmessage = null;
      target.onerror = null;
      target.onclose = null;
      if (target.readyState === WebSocket.OPEN) {
        try { target.close(); } catch { /* ignore */ }
      } else if (target.readyState === WebSocket.CONNECTING) {
        // Socket noch im Handshake (z. B. React StrictMode-Doppel-Mount):
        // nicht sofort schließen (würde eine Console-Warnung auslösen) —
        // abschließen, sobald der Handshake fertig ist.
        target.onopen = () => {
          target.onmessage = null;
          target.onerror = null;
          target.onclose = null;
          try { target.close(); } catch { /* ignore */ }
        };
      }
    };
  }, [userId]);

  return { items, settings, health, status };
}
