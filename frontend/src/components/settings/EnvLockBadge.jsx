import { Lock } from 'lucide-react';

export default function EnvLockBadge({ env, title, label }) {
  if (!env) return null;
  return (
    <span className="badge badge--locked" title={title}>
      <Lock size={10} className="badge__lock" aria-hidden="true" />
      <span>{label || env}</span>
    </span>
  );
}
