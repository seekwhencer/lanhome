const LABELS = { env: 'ENV', config: 'CONFIG', default: 'DEFAULT' };

export default function SourceBadge({ source }) {
  const key = typeof source === 'string' ? source : 'default';
  const label = LABELS[key] ?? LABELS.default;
  return (
    <span className={`badge badge--source badge--source-${key}`} title={`Source: ${key}`}>
      {label}
    </span>
  );
}
