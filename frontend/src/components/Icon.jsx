import { resolveIcon } from '../services/icons.js';

export default function Icon({ name, size = 18, className = '', alt = '' }) {
  const LucideIcon = resolveIcon(name);
  return (
    <LucideIcon
      size={size}
      className={`icon${className ? ` ${className}` : ''}`}
      aria-hidden={alt ? undefined : 'true'}
      aria-label={alt || undefined}
      role={alt ? 'img' : undefined}
      focusable="false"
    />
  );
}