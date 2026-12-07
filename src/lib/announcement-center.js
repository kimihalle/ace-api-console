import { marked } from 'marked';

export const announcementState = { userId: null, selected: null, prompted: [] };

// This state only controls reminders. A visit to the inbox suppresses a repeat
// reminder for the visible batch without writing any read receipts.
export function announcementTransition(state, action) {
  if (action.type === 'close') return { ...state, selected: null };
  if (action.type !== 'sync') return state;
  const { userId, items, read, blocked, inboxActive } = action;
  if (state.userId !== userId) state = { ...announcementState, userId };
  if (!userId) return state;
  if (inboxActive) return { userId, selected: null, prompted: items.map((item) => item.version) };
  if (state.selected) {
    if (items.some((item) => item.version === state.selected) && !read.has(state.selected)) return state;
    state = { ...state, selected: null };
  }
  if (blocked) return state;
  const next = items.find((item) => !read.has(item.version) && !state.prompted.includes(item.version));
  return next ? { userId, selected: next.version, prompted: items.map((item) => item.version) } : state;
}

export function sortAnnouncements(items) {
  const timestamp = (item) => Number.isFinite(Date.parse(item.published)) ? Date.parse(item.published) : -Infinity;
  return [...items].sort((a, b) => timestamp(b) - timestamp(a));
}

// This is plain text for React text nodes, never HTML. Full bodies use DOMPurify separately.
function plainTokens(tokens) {
  return tokens.map((token) => {
    if (token.type === 'html') return token.text.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '').replace(/<\/?(?:p|h[1-6]|div|li|br)\b[^>]*>/gi, '\n').replace(/<[^>]*>/g, '');
    if (token.type === 'space' || token.type === 'br' || token.type === 'hr') return '\n';
    if (token.type === 'list') return token.items.map((item) => plainTokens(item.tokens)).join('\n');
    if (token.type === 'table') return [token.header, ...token.rows].map((row) => row.map((cell) => plainTokens(cell.tokens)).join(' ')).join('\n');
    const value = token.tokens ? plainTokens(token.tokens) : token.text || '';
    return value + (['heading', 'paragraph', 'blockquote', 'code'].includes(token.type) ? '\n' : '');
  }).join('');
}

function plainText(value) {
  return plainTokens(marked.lexer(typeof value === 'string' ? value : '')).replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (match, entity) => {
    if (!entity.startsWith('#')) return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' })[entity.toLowerCase()] || match;
    const code = entity[1].toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
}

const shorten = (value, limit) => {
  const chars = Array.from(value);
  return chars.length > limit ? `${chars.slice(0, limit).join('')}…` : value;
};

export function announcementPreview(item) {
  const lines = plainText(item.content).split(/\r?\n/).map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const explicit = plainText(item.title).replace(/\s+/g, ' ').trim();
  return { title: shorten(explicit || lines[0] || '', 80), summary: shorten((explicit ? lines : lines.slice(1)).join(' '), 160) };
}
