/*
 * Content script (mundo isolado). Faz a ponte entre:
 *  - storage/popup da extensão
 *  - core.js, que roda no mundo da página (MAIN) e controla a mídia.
 * Comunicação com a página via CustomEvent com detail em JSON (string).
 */
(() => {
  'use strict';
  const host = location.hostname;
  const isTop = window === window.top;
  let effective = null;
  let site = null;
  let nextPrevDefault = null;
  let blockPopupsDefault = false;
  const hits = [];

  const send = () => {
    if (!effective) return;
    document.dispatchEvent(new CustomEvent('btmk:config', { detail: JSON.stringify(effective) }));
  };

  async function refresh() {
    try {
      effective = BTMK.resolve(await BTMK.load(), host);
      send();
    } catch (e) {
      console.warn('[BT Media Keys] falha ao carregar config', e);
    }
  }

  function pushHit(hit) {
    hits.unshift(hit);
    hits.splice(30);
  }

  document.addEventListener('btmk:ready', (e) => {
    try {
      const info = JSON.parse(e.detail);
      site = info.site;
      nextPrevDefault = info.nextPrev;
      blockPopupsDefault = !!info.blockPopups;
    } catch (_) {}
    send();
  });

  document.addEventListener('btmk:hit', (e) => {
    let hit;
    try { hit = JSON.parse(e.detail); } catch (_) { return; }
    if (isTop) pushHit(hit);
    else {
      hit.frame = host;
      try { window.top.postMessage({ __btmkHit: hit }, '*'); } catch (_) {}
    }
  });

  if (isTop) {
    window.addEventListener('message', (e) => {
      const hit = e.data && e.data.__btmkHit;
      if (hit && typeof hit === 'object' && typeof hit.action === 'string') pushHit(hit);
    });
  }

  browser.storage.onChanged.addListener((_ch, area) => {
    if (area === 'local') refresh();
  });

  browser.runtime.onMessage.addListener((msg) => {
    if (!isTop || !msg) return;
    if (msg.type === 'getState') {
      return Promise.resolve({ host, site, nextPrevDefault, blockPopupsDefault, effective, hits });
    }
    if (msg.type === 'invoke') {
      document.dispatchEvent(new CustomEvent('btmk:invoke', { detail: String(msg.action) }));
      return Promise.resolve(true);
    }
  });

  // core.js pode ter rodado antes deste script: pede que ele se anuncie de novo.
  document.dispatchEvent(new CustomEvent('btmk:hello'));
  refresh();
})();
