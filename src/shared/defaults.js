/* Configuração compartilhada entre bridge (content script), popup e opções. */
var BTMK = (() => {
  const DEFAULTS = {
    enabled: true,          // extensão ativa no site
    nextPrevMode: 'auto',   // auto | track | seek | disabled
    seekSeconds: 10,        // segundos ao pular quando modo = seek
    toggleMode: true,       // play/pause decide pelo estado real da mídia
    osd: true,              // aviso na tela
    syncState: true,        // mantém navigator.mediaSession.playbackState correto
  };

  const SELECTOR_KEYS = ['playpause', 'play', 'pause', 'next', 'prev'];

  const normHost = (h) =>
    String(h || '').trim().toLowerCase().replace(/^\*\./, '').replace(/^www\./, '').replace(/\/.*$/, '');

  /** Procura regra para o host e domínios pais (a.b.com -> b.com). */
  function findRule(sites, host) {
    let h = normHost(host);
    while (h) {
      if (sites && sites[h]) return [h, sites[h]];
      const i = h.indexOf('.');
      if (i < 0) break;
      h = h.slice(i + 1);
      if (!h.includes('.')) break;
    }
    return [null, null];
  }

  async function load() {
    const d = await browser.storage.local.get(['global', 'sites']);
    return { global: { ...DEFAULTS, ...(d.global || {}) }, sites: d.sites || {} };
  }

  function resolve(data, host) {
    const [key, rule] = findRule(data.sites, host);
    return {
      ...data.global,
      ...(rule || {}),
      selectors: { ...((rule && rule.selectors) || {}) },
      ruleKey: key,
    };
  }

  return { DEFAULTS, SELECTOR_KEYS, normHost, findRule, load, resolve };
})();
