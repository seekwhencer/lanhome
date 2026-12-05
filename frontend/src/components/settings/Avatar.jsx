import { useDicebearDataUri } from '../../hooks/useDicebearDataUri.js';
import { parseDicebearAvatar } from '../../services/dicebear.js';

export function AvatarPreview({ avatar, name, size = 40, className = '' }) {
  const dicebear = parseDicebearAvatar(avatar);
  const uri = useDicebearDataUri(dicebear?.style, dicebear?.seed, size * 2);
  const cls = `settings-avatar ${className}`.trim();
  if (dicebear && uri) {
    return (
      <span className={cls} style={{ width: size, height: size }}>
        <img src={uri} alt={name || ''} />
      </span>
    );
  }
  return (
    <span className={cls} style={{ width: size, height: size }} aria-hidden="true" />
  );
}

export default AvatarPreview;