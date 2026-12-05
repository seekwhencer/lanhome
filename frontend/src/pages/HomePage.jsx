import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLinksStream } from '../hooks/useLinksStream.js';
import { useSortableList } from '../hooks/useSortableList.js';
import { getMe } from '../api/me.js';
import { getSettings } from '../api/settings.js';
import { createChild, createLink, deleteLink, reorderLinks, updateLink } from '../api/links.js';
import { applyUserTheme } from '../services/theme.js';
import { getSelection } from '../services/selection.js';
import {
  addChildNode,
  findNode,
  reorderByIds,
  removeNode,
  updateNode,
} from '../utils/tree.js';
import HomeLink from '../components/HomeLink.jsx';
import LinkFormModal from '../components/LinkFormModal.jsx';
import DeleteConfirmModal from '../components/DeleteConfirmModal.jsx';
import Toast from '../components/Toast.jsx';

const DEFAULT_MAX_DEPTH = 4;

export default function HomePage({ editMode = false }) {
  const { t } = useTranslation();
  const [selection] = useState(() => getSelection());
  const userId = selection?.id ?? null;
  const [hydrated, setHydrated] = useState(null);
  const [error, setError] = useState(null);
  const [maxDepth, setMaxDepth] = useState(DEFAULT_MAX_DEPTH);
  const { items, settings, health, status } = useLinksStream(userId);

  const [optimisticLinks, setOptimisticLinks] = useState(null);
  const [modal, setModal] = useState(null);
  const [toast, setToast] = useState(null);
  const inFlightRef = useRef(false);
  const toastSeq = useRef(0);

  useEffect(() => {
    if (!userId) return undefined;
    let cancelled = false;
    getMe(userId)
      .then((me) => {
        if (cancelled) return;
        setHydrated(me);
        if (me?.settings) applyUserTheme(me.settings);
      })
      .catch((err) => {
        if (!cancelled) setError(err?.message || t('errors.loadMe'));
      });
    return () => { cancelled = true; };
  }, [userId, t]);

  useEffect(() => {
    const effective = settings ?? hydrated?.settings;
    if (effective) applyUserTheme(effective);
  }, [settings, hydrated]);

  useEffect(() => {
    let cancelled = false;
    getSettings()
      .then((s) => {
        if (cancelled) return;
        const depth = Number(s?.limits?.maxDepth);
        if (Number.isFinite(depth) && depth > 0) setMaxDepth(depth);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  // Authoritative WS data replaces the optimistic state after every frame.
  useEffect(() => {
    setOptimisticLinks(null);
  }, [items]);

  const wsTree = useMemo(() => (items.length > 0 ? items : (hydrated?.links ?? [])), [items, hydrated]);
  const tree = useMemo(() => optimisticLinks ?? wsTree, [optimisticLinks, wsTree]);

  const showToast = (message) => {
    const id = ++toastSeq.current;
    setToast({ id, message });
  };

  const dismissToast = (id) => setToast((current) => (current?.id === id ? null : current));

  const patchModal = (patch) => setModal((current) => (current ? { ...current, ...patch } : current));

  const closeModal = () => setModal(null);

  const openEditModal = (node) => setModal({ type: 'edit', node, submitting: false, error: null });
  const openAddModal = (parentNode) => setModal({ type: 'add', parentNode, submitting: false, error: null });
  const openDeleteModal = (node) => setModal({ type: 'delete', node, submitting: false, error: null });

  const beginRequest = () => {
    if (inFlightRef.current) {
      showToast(t('home.busy'));
      return false;
    }
    inFlightRef.current = true;
    return true;
  };

  const handleSubmitEdit = async (payload) => {
    if (!modal?.node || modal.submitting) return;
    if (!beginRequest()) return;
    patchModal({ submitting: true, error: null });
    const target = modal.node;
    const next = updateNode(tree, target.id, payload);
    setOptimisticLinks(next);
    try {
      await updateLink(userId, target.id, payload);
      closeModal();
    } catch (err) {
      setOptimisticLinks(null);
      patchModal({ submitting: false, error: err?.message || t('errors.unknown') });
    } finally {
      inFlightRef.current = false;
    }
  };

  const handleSubmitAdd = async (payload) => {
    if (!modal || modal.type !== 'add' || modal.submitting) return;
    if (!beginRequest()) return;
    patchModal({ submitting: true, error: null });
    const parentNode = modal.parentNode ?? null;
    const parentId = parentNode?.id ?? null;
    try {
      const created = parentId
        ? await createChild(userId, parentId, payload)
        : await createLink(userId, payload);
      if (created) {
        setOptimisticLinks((current) => addChildNode(current ?? tree, parentId, created));
      }
      closeModal();
    } catch (err) {
      patchModal({ submitting: false, error: err?.message || t('errors.unknown') });
      showToast(err?.message || t('errors.unknown'));
    } finally {
      inFlightRef.current = false;
    }
  };

  const handleConfirmDelete = async () => {
    if (!modal?.node || modal.submitting) return;
    if (!beginRequest()) return;
    patchModal({ submitting: true, error: null });
    const target = modal.node;
    const next = removeNode(tree, target.id);
    setOptimisticLinks(next);
    try {
      await deleteLink(userId, target.id);
      closeModal();
    } catch (err) {
      setOptimisticLinks(null);
      patchModal({ submitting: false, error: err?.message || t('errors.unknown') });
      showToast(err?.message || t('errors.unknown'));
    } finally {
      inFlightRef.current = false;
    }
  };

  const handleReorder = (parentId, orderedIds) => {
    if (!Array.isArray(orderedIds) || orderedIds.length === 0) return;
    const current = tree;
    const listNodes = parentId === null || parentId === undefined
      ? current
      : (findNode(current, parentId)?.children ?? []);
    const currentIds = listNodes.map((node) => node.id);
    const changed = currentIds.length !== orderedIds.length
      || currentIds.some((id, index) => id !== orderedIds[index]);
    if (!changed) return;
    if (!beginRequest()) return;
    const next = reorderByIds(current, parentId ?? null, orderedIds);
    setOptimisticLinks(next);
    reorderLinks(userId, next)
      .catch((err) => {
        setOptimisticLinks(null);
        showToast(err?.message || t('errors.unknown'));
      })
      .finally(() => {
        inFlightRef.current = false;
      });
  };

  const rootListRef = useSortableList({
    parentId: null,
    nodes: tree,
    enabled: editMode,
    onReorder: handleReorder,
  });

  const connected = status === 'open';

  return (
    <main className="home">
      <div className="home__header">
        <div className="home__header-actions">
          {editMode && (
            <button
              type="button"
              className="btn btn--primary btn--sm home__add-btn"
              onClick={() => openAddModal(null)}
            >
              + {t('home.addLink')}
            </button>
          )}
          <span className={`home__conn home__conn--${connected ? 'open' : status}`}>
            {connected ? '●' : '○'}
            {connected ? t('home.live') : status === 'connecting' ? t('home.loading') : t('home.offline')}
          </span>
        </div>
      </div>

      {error && <p className="home__error" role="alert">{error}</p>}

      <section className="home__tree link-list link-list--root" aria-label={t('home.title')} ref={rootListRef}>
        {tree.length === 0 ? (
          <div className="home__empty">
            <p>{t('home.noLinks')}</p>
            {editMode && (
              <button type="button" className="btn btn--primary" onClick={() => openAddModal(null)}>
                + {t('home.addLink')}
              </button>
            )}
          </div>
        ) : (
          tree.map((node) => (
            <HomeLink
              key={node.id}
              node={node}
              health={health}
              depth={0}
              editMode={editMode}
              maxDepth={maxDepth}
              onEdit={openEditModal}
              onDelete={openDeleteModal}
              onAddChild={openAddModal}
              onReorder={handleReorder}
            />
          ))
        )}
      </section>

      {modal?.type === 'edit' && (
        <LinkFormModal
          mode="edit"
          node={modal.node}
          submitting={modal.submitting}
          submitError={modal.error}
          onSubmit={handleSubmitEdit}
          onCancel={() => !modal.submitting && closeModal()}
        />
      )}
      {modal?.type === 'add' && (
        <LinkFormModal
          mode="add"
          parentNode={modal.parentNode}
          submitting={modal.submitting}
          submitError={modal.error}
          onSubmit={handleSubmitAdd}
          onCancel={() => !modal.submitting && closeModal()}
        />
      )}
      {modal?.type === 'delete' && (
        <DeleteConfirmModal
          node={modal.node}
          submitting={modal.submitting}
          submitError={modal.error}
          onConfirm={handleConfirmDelete}
          onCancel={() => !modal.submitting && closeModal()}
        />
      )}

      <Toast toast={toast} onDismiss={dismissToast} />
    </main>
  );
}
