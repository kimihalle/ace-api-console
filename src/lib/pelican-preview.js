export const pelicanPreviewPolicy = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; frame-src 'none'; worker-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";

// This document is only for the opaque sandbox in PelicanPreview, never the DOM.
export function pelicanPreviewDocument(source, format = 'html') {
  if (typeof source !== 'string' || source.length > 1048576) throw new Error('Invalid sample document');
  const document = format === 'svg' ? `<html><head><style>html,body{margin:0;width:100%;height:100%;overflow:hidden}body>svg{display:block;width:100%;height:100%}</style></head><body>${source}</body></html>` : source;
  return `<!doctype html><meta http-equiv="Content-Security-Policy" content="${pelicanPreviewPolicy}"><meta name="referrer" content="no-referrer">${document}`;
}

export function mergePelicanHistory(previous, incoming) {
  return [...new Map([...previous, ...incoming].map((sample) => [sample.id, sample])).values()];
}

export function successfulPelicanRecords(records = []) {
  return records.filter((sample) => sample.status === 'success');
}

export const pelicanTargetKey = (target) => JSON.stringify([target.group, target.model]);

export const pelicanWorkKey = (target) => JSON.stringify([target.group, target.model, target.latest?.id]);

export function pelicanGalleryView(targets, selection) {
  const groups = new Map();
  for (const target of targets) {
    if (!groups.has(target.group)) groups.set(target.group, []);
    groups.get(target.group).push(target);
  }
  const names = [...groups.keys()];
  // A single group has no distinct "all" view. Null is reserved for the overview.
  const tabs = names.length > 1 ? [null, ...names] : names;
  const active = tabs.includes(selection) ? selection : tabs[0] ?? null;
  const shelves = active === null ? [...groups] : [[active, groups.get(active)]];
  return { tabs, active, shelves };
}

export function pelicanGalleryRecords(targets, histories) {
  return targets.flatMap((target) => {
    const history = histories[pelicanTargetKey(target)];
    const records = history?.loaded ? history.records : target.latest ? [target.latest] : [];
    return successfulPelicanRecords(mergePelicanHistory([], records)).map((sample) => ({ group: target.group, model: target.model, latest: sample }));
  }).sort((a, b) => b.latest.hour - a.latest.hour || b.latest.checked_at - a.latest.checked_at || b.latest.id - a.latest.id);
}
