import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronUp, GripVertical, Heart, Pencil, Plus, Trash2 } from 'lucide-react';
import Icon from './Icon.jsx';
import Tooltip from './Tooltip.jsx';
import { useSortableList } from '../hooks/useSortableList.js';

function healthDot(status) {
  if (status === 'up') return 'up';
  if (status === 'down') return 'down';
  return 'unknown';
}

export default function HomeLink({
  node,
  health = {},
  depth = 0,
  editMode = false,
  maxDepth = 4,
  onEdit,
  onDelete,
  onAddChild,
  onReorder,
}) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const children = Array.isArray(node?.children) ? node.children : [];
  const hasChildren = children.length > 0;
  const hasUrl = typeof node?.url === 'string' && node.url.trim() !== '';
  const entry = health?.[node?.id];

  const atMaxDepth = depth + 1 >= maxDepth;

  const containerRef = useSortableList({
    parentId: node.id,
    nodes: children,
    enabled: editMode && expanded && hasChildren,
    onReorder,
  });

  const headContent = (
    <>
      <Icon name={node?.icon || 'link'} size={18} className="home-link__icon" />
      {hasUrl ? (
        <Tooltip label={node.url} placement="top">
          <span className="home-link__label">{node?.label || ''}</span>
        </Tooltip>
      ) : (
        <span className="home-link__label">{node?.label || ''}</span>
      )}
      {hasUrl && (
        <span
          className={`home-link__status home-link__status--${healthDot(entry?.status)}`}
          title={`${t('home.checkedAt')}: ${entry?.checkedAt ? new Date(entry.checkedAt).toLocaleString() : '—'} (${entry?.status || 'unknown'})`}
          aria-label={t(`home.status${entry?.status === 'up' ? 'Up' : entry?.status === 'down' ? 'Down' : 'Unknown'}`)}
        >
          <Heart
            size={14}
            fill={entry?.status === 'up' || entry?.status === 'down' ? 'currentColor' : 'none'}
            aria-hidden="true"
          />
        </span>
      )}
      {hasChildren && (
        <span className="home-link__chevron" aria-hidden="true">
          {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </span>
      )}
    </>
  );

  const headClassName = 'home-link__head';

  return (
    <div
      className={`home-link link-node${hasChildren ? ' home-link--has-children' : ''}`}
      data-link-id={node?.id}
      style={{ '--depth': depth }}
    >
      {editMode && (
        <button type="button" className="sortable-handle" title={t('home.drag')} aria-label={t('home.drag')}>
          <GripVertical size={16} aria-hidden="true" />
        </button>
      )}
      {hasChildren ? (
        <button type="button" className={headClassName} onClick={() => setExpanded((v) => !v)}>
          {headContent}
        </button>
      ) : hasUrl ? (
        <a className={headClassName} href={node.url} target="_blank" rel="noopener noreferrer">
          {headContent}
        </a>
      ) : (
        <div className={headClassName}>{headContent}</div>
      )}
      {editMode && (
        <span className="home-link__actions">
          <button
            type="button"
            className="home-link__action"
            title={t('home.editLink')}
            aria-label={t('home.editLink')}
            onClick={() => onEdit?.(node)}
          >
            <Pencil size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="home-link__action home-link__action--danger"
            title={t('home.deleteLink')}
            aria-label={t('home.deleteLink')}
            onClick={() => onDelete?.(node)}
          >
            <Trash2 size={16} aria-hidden="true" />
          </button>
          <span className="home-link__action-wrap">
            <button
              type="button"
              className="home-link__action"
              title={atMaxDepth ? t('home.maxDepthHint') : t('home.addChild')}
              aria-label={t('home.addChild')}
              aria-disabled={atMaxDepth}
              disabled={atMaxDepth}
              onClick={() => !atMaxDepth && onAddChild?.(node)}
            >
              <Plus size={16} aria-hidden="true" />
            </button>
            {atMaxDepth && <span className="home-link__max-hint" aria-hidden="true" title={t('home.maxDepthHint')}>max</span>}
          </span>
        </span>
      )}
      {hasChildren && expanded && (
        <div className="home-link__children" data-link-parent={node.id} ref={containerRef}>
          {children.map((child) => (
            <HomeLink
              key={child.id}
              node={child}
              health={health}
              depth={depth + 1}
              editMode={editMode}
              maxDepth={maxDepth}
              onEdit={onEdit}
              onDelete={onDelete}
              onAddChild={onAddChild}
              onReorder={onReorder}
            />
          ))}
        </div>
      )}
    </div>
  );
}