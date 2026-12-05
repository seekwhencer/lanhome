import { useEffect, useId, useRef, useState } from 'react';

export default function Tooltip({ label, placement = 'top', delay = 120, children }) {
  const [open, setOpen] = useState(false);
  const timerRef = useRef(null);
  const id = useId();

  useEffect(() => () => clearTimeout(timerRef.current), []);

  const show = () => {
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setOpen(true), delay);
  };

  const hide = () => {
    clearTimeout(timerRef.current);
    setOpen(false);
  };

  return (
    <span
      className="tooltip"
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
      aria-describedby={open ? id : undefined}
    >
      {children}
      {open && (
        <span className={`tooltip__bubble tooltip__bubble--${placement}`} role="tooltip" id={id}>
          {label}
        </span>
      )}
    </span>
  );
}