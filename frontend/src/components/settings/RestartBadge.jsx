export default function RestartBadge({ title, label }) {
  if (!label) return null;
  return (
    <span className="badge badge--restart" title={title}>
      {label}
    </span>
  );
}
