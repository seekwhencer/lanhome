import { useEffect, useRef } from 'react';
import Sortable from 'sortablejs';

/**
 * Attaches a sortablejs instance to a list container.
 * The container manages a flat list of `.link-node` elements; drag is initiated
 * from any `.sortable-handle` inside them.
 * Pure helper behavior: this hook only reads the DOM order on drop and reports it.
 */
export function useSortableList({ parentId, nodes, enabled, onReorder }) {
  const ref = useRef(null);
  const onReorderRef = useRef(onReorder);
  onReorderRef.current = onReorder;

  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return undefined;
    const sortable = new Sortable(el, {
      handle: '.sortable-handle',
      animation: 150,
      draggable: '.link-node',
      ghostClass: 'link-node--ghost',
      chosenClass: 'link-node--chosen',
      dragClass: 'link-node--drag',
      group: { name: 'links', pull: false, put: false },
      onEnd: () => {
        const ids = Array.from(el.children)
          .map((child) => child?.dataset?.linkId)
          .filter((id) => typeof id === 'string' && id !== '');
        onReorderRef.current?.(parentId, ids);
      },
    });
    return () => sortable.destroy();
  }, [parentId, enabled, nodes]);

  return ref;
}
