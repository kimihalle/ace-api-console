import { useEffect, useMemo, useReducer, useState } from 'react';
import { announcementReadKey, markAnnouncementsRead, readAnnouncementVersions, siteAnnouncements } from './site-content.js';
import { announcementState, announcementTransition, sortAnnouncements } from './announcement-center.js';

export function useAnnouncements({ userId, status, notice, blocked, inboxActive = false }) {
  const items = useMemo(() => sortAnnouncements(siteAnnouncements(status, notice)), [status, notice]);
  const [state, dispatch] = useReducer(announcementTransition, announcementState);
  const [revision, setRevision] = useState(0);
  const read = useMemo(() => readAnnouncementVersions(userId), [userId, revision]);
  const selected = items.find((item) => item.version === state.selected);
  const open = Boolean(userId && state.userId === userId && !blocked && !inboxActive && selected && !read.has(selected.version));
  useEffect(() => {
    dispatch({ type: 'sync', userId, items, read, blocked, inboxActive });
  }, [userId, items, read, blocked, inboxActive]);
  useEffect(() => {
    const onStorage = (event) => {
      if (event.key === null || event.key === announcementReadKey(userId)) setRevision((value) => value + 1);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [userId]);

  const persistRead = (entries) => {
    if (!userId || !entries.length) return;
    markAnnouncementsRead(userId, entries);
    setRevision((value) => value + 1);
  };
  return {
    items, open, selected: open ? selected : null, read,
    unreadCount: userId ? items.filter((item) => !read.has(item.version)).length : 0,
    markRead: (item) => {
      if (item && !read.has(item.version) && items.some((entry) => entry.version === item.version)) persistRead([item]);
    },
    markAllRead: () => persistRead(items),
    close: () => {
      if (open) persistRead([selected]);
      dispatch({ type: 'close' });
    },
    dismiss: () => dispatch({ type: 'close' }),
  };
}
