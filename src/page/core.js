/*
 * Núcleo (mundo MAIN da página).
 *
 * Como os botões do fone chegam ao site no Firefox:
 *   fone BT (AVRCP) -> Windows/SO (teclas de mídia / SMTC) -> Firefox -> Media Session API da aba
 *   que está tocando -> navigator.mediaSession action handlers ('play', 'pause', 'nexttrack', ...).
 *
 * Este script:
 *  1. Intercepta navigator.mediaSession.setActionHandler: guarda os handlers que o site registra
 *     e registra os nossos no lugar.
 *  2. Quando um comando chega, executa a ação com o perfil do site (sites.js), o handler original do
 *     site ou uma implementação genérica sobre <video>/<audio>.
 *  3. Também escuta teclas de mídia via keydown (quando a página está focada), com deduplicação.
 */
(() => {
  'use strict';
  const FLAG = Symbol.for('btmk.core');
  if (window[FLAG]) return;
  window[FLAG] = true;

  const ADAPTERS = window.__btmkSites || [];
  try { delete window.__btmkSites; } catch (_) {}

  const host = location.hostname.toLowerCase().replace(/^www\./, '');
  const adapter = ADAPTERS.find((a) => { try { return a.match(host); } catch (_) { return false; } }) || null;

  const MANAGED = ['play', 'pause', 'stop', 'nexttrack', 'previoustrack', 'seekforward', 'seekbackward'];

  let cfg = {
    enabled: true, nextPrevMode: 'auto', seekSeconds: 10,
    toggleMode: true, osd: true, syncState: true, selectors: {},
  };

  // ------------------------------------------------------------------ mídia
  let lastMedia = null;
  const mproto = HTMLMediaElement.prototype;
  mproto.play = new Proxy(mproto.play, {
    apply(target, self, args) {
      if (self instanceof HTMLMediaElement) lastMedia = self; // pega também new Audio() fora do DOM
      return Reflect.apply(target, self, args);
    },
  });

  // ------------------------------------------------------------------ bloqueio de pop-ups / novas abas
  // Instalado já no document_start (antes dos scripts de anúncio guardarem window.open);
  // a decisão de bloquear é tomada na hora, pela config do site (cfg.blockPopups) ou padrão do perfil.
  const popupsBlocked = () =>
    (typeof cfg.blockPopups === 'boolean' ? cfg.blockPopups : !!(adapter && adapter.blockPopups));

  function blockedPopup(kind, url) {
    console.info('[BT Media Keys] nova aba bloqueada:', kind, url);
    report({ action: 'popup', resolved: 'bloqueado', by: String(url || '').slice(0, 90), source: kind, t: Date.now() });
  }

  const opensNewTab = (a) => {
    const t = (a.getAttribute('target') || '').toLowerCase();
    return t !== '' && t !== '_self' && t !== '_top' && t !== '_parent';
  };
  const isExternal = (a) => {
    try { return new URL(a.href, location.href).origin !== location.origin; } catch (_) { return false; }
  };
  const isAdLink = (a) => a instanceof HTMLAnchorElement && opensNewTab(a) && isExternal(a);

  function patchOpen(win) {
    if (!win || win.__btmkOpen) return;
    const orig = win.open;
    win.open = new Proxy(orig, {
      apply(target, self, args) {
        if (popupsBlocked()) { blockedPopup('window.open', args[0]); return null; }
        return Reflect.apply(target, self, args);
      },
    });
    try { Object.defineProperty(win, '__btmkOpen', { value: true }); } catch (_) {}
  }
  patchOpen(window);

  // Scripts que pegam um window.open "limpo" de um iframe about:blank.
  const cwDesc = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentWindow');
  if (cwDesc && cwDesc.get) {
    Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', {
      ...cwDesc,
      get: new Proxy(cwDesc.get, {
        apply(target, self, args) {
          const w = Reflect.apply(target, self, args);
          try { if (w && popupsBlocked()) patchOpen(w); } catch (_) {} // cross-origin: ignora
          return w;
        },
      }),
    });
  }

  // Links criados por script e "clicados" via .click() ou dispatchEvent(click).
  const aproto = HTMLAnchorElement.prototype;
  aproto.click = new Proxy(aproto.click, {
    apply(target, self, args) {
      if (popupsBlocked() && isAdLink(self)) { blockedPopup('link', self.href); return undefined; }
      return Reflect.apply(target, self, args);
    },
  });
  const etproto = EventTarget.prototype;
  etproto.dispatchEvent = new Proxy(etproto.dispatchEvent, {
    apply(target, self, args) {
      const ev = args[0];
      if (ev && ev.type === 'click' && popupsBlocked() && isAdLink(self)) { blockedPopup('link', self.href); return false; }
      return Reflect.apply(target, self, args);
    },
  });

  // Clique real do usuário em link-armadilha (transparente / cobrindo a tela) que abre nova aba.
  function isTrapLink(a) {
    const r = a.getBoundingClientRect();
    const big = r.width * r.height > window.innerWidth * window.innerHeight * 0.3;
    const st = getComputedStyle(a);
    const invisible = parseFloat(st.opacity) < 0.1 || st.visibility === 'hidden';
    const empty = !a.textContent.trim() && !a.querySelector('img, svg, video, picture');
    return big || invisible || empty;
  }
  const onTrapClick = (e) => {
    if (!e.isTrusted || !popupsBlocked()) return;
    const a = e.composedPath().find((n) => n instanceof HTMLAnchorElement);
    if (!a || !isAdLink(a) || !isTrapLink(a)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    a.remove();
    blockedPopup('link-armadilha', a.href);
  };
  window.addEventListener('click', onTrapClick, true);
  window.addEventListener('auxclick', onTrapClick, true);

  function deepAll(sel, root = document, out = []) {
    root.querySelectorAll(sel).forEach((el) => out.push(el));
    for (const el of root.querySelectorAll('*')) if (el.shadowRoot) deepAll(sel, el.shadowRoot, out);
    return out;
  }

  function allMedia() {
    let list = [...document.querySelectorAll('video, audio')];
    if (!list.length) { try { list = deepAll('video, audio'); } catch (_) {} }
    if (lastMedia && !list.includes(lastMedia)) list.push(lastMedia);
    return list;
  }

  function score(m) {
    let s = 0;
    if (!m.paused && !m.ended) s += 1000;
    if (m === lastMedia) s += 500;
    if (m.readyState > 0) s += 50;
    if (!m.muted && m.volume > 0) s += 20;
    if (m.isConnected && m instanceof HTMLVideoElement) {
      const r = m.getBoundingClientRect();
      s += Math.min(100, (r.width * r.height) / 10000);
    }
    if (!m.isConnected && m !== lastMedia) s -= 1000;
    return s;
  }

  function media() {
    const list = allMedia();
    if (!list.length) return null;
    return list.reduce((a, b) => (score(b) > score(a) ? b : a));
  }

  /** true/false pelo estado real dos elementos de mídia; null se não há mídia. */
  function genericPlaying() {
    const list = allMedia();
    if (!list.length) return null;
    // ignora vídeos mudos de prévia/autoplay que não foram o último a tocar
    return list.some((m) => !m.paused && !m.ended && (!m.muted || m === lastMedia));
  }

  // ------------------------------------------------------------------ DOM helpers
  function usable(el) {
    if (!el || !el.isConnected) return false;
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
  }

  function find(selectors) {
    const list = Array.isArray(selectors) ? selectors : [selectors];
    for (const s of list) {
      if (!s) continue;
      let el = null;
      try { el = [...document.querySelectorAll(s)].find(usable); } catch (_) { continue; }
      if (!el) { try { el = deepAll(s).find(usable); } catch (_) {} }
      if (el) return el;
    }
    return null;
  }

  function click(selectors) {
    const el = find(selectors);
    if (!el) return false;
    el.click();
    return true;
  }

  function key(k) {
    const t = (document.activeElement && document.activeElement !== document.body)
      ? document.activeElement : (document.body || document.documentElement);
    const init = { key: k, code: k, bubbles: true, cancelable: true, composed: true };
    t.dispatchEvent(new KeyboardEvent('keydown', init));
    t.dispatchEvent(new KeyboardEvent('keyup', init));
    return true;
  }

  // Heurística de botões (só no modo "Trocar faixa" em site sem perfil).
  const btn = (attr, words) =>
    words.flatMap((w) => [`button[${attr}*="${w}" i]`, `[role="button"][${attr}*="${w}" i]`]).join(', ');
  const HEUR = {
    next: [btn('aria-label', ['next', 'próxim', 'proxim', 'skip forward', 'avançar faixa']),
      btn('title', ['next', 'próxim', 'proxim']), btn('data-testid', ['next', 'skip-forward'])],
    prev: [btn('aria-label', ['previous', 'anterior', 'skip back']),
      btn('title', ['previous', 'anterior']), btn('data-testid', ['previous', 'prev', 'skip-back'])],
  };

  const generic = {
    play() {
      const m = media();
      if (!m) return false;
      const p = m.play();
      if (p && p.catch) p.catch(() => {});
      return true;
    },
    pause() {
      const list = allMedia().filter((m) => !m.paused);
      if (!list.length) return false;
      list.forEach((m) => m.pause());
      return true;
    },
    seek(d) {
      const m = media();
      if (!m) return false;
      let t = Math.max(0, m.currentTime + d);
      if (Number.isFinite(m.duration)) t = Math.min(t, Math.max(0, m.duration - 0.25));
      m.currentTime = t;
      return true;
    },
  };

  // Perfis podem trocar o texto do aviso na tela (ex.: "Pular abertura" em vez de "Pausar").
  let labelOverride = null;

  const ctx = {
    get cfg() { return cfg; },
    media, allMedia, find, click, key, deepAll, generic, playing: genericPlaying,
    setLabel(text) { labelOverride = text; },
  };

  function isPlaying() {
    if (adapter && adapter.isPlaying) {
      try {
        const v = adapter.isPlaying(ctx);
        if (typeof v === 'boolean') return v;
      } catch (_) {}
    }
    const g = genericPlaying();
    if (g !== null) return g;
    if (ms) {
      if (ms.playbackState === 'playing') return true;
      if (ms.playbackState === 'paused') return false;
    }
    return null;
  }

  // ------------------------------------------------------------------ Media Session
  const ms = navigator.mediaSession || null;
  const siteHandlers = Object.create(null);
  let origSet = null;
  const ours = Object.create(null);
  MANAGED.forEach((a) => { ours[a] = (details) => onAction(a, 'fone/mídia', details || {}); });

  if (ms) {
    const proto = Object.getPrototypeOf(ms);
    origSet = proto.setActionHandler;
    proto.setActionHandler = new Proxy(origSet, {
      apply(target, self, args) {
        const [action, handler] = args;
        if (self === ms && MANAGED.includes(action)) {
          siteHandlers[action] = typeof handler === 'function' ? handler : null;
          if (cfg.enabled) return undefined; // nosso handler continua registrado
        }
        return Reflect.apply(target, self, args);
      },
    });
  }

  function installHandlers() {
    if (!ms) return;
    for (const a of MANAGED) {
      try { origSet.call(ms, a, cfg.enabled ? ours[a] : (siteHandlers[a] || null)); } catch (_) {}
    }
  }

  function callSite(action, details = {}) {
    const h = siteHandlers[action];
    if (!h) return false;
    try { h.call(ms, { action, ...details }); } catch (e) { console.warn('[BT Media Keys] handler do site falhou', e); }
    return true;
  }

  function tryAdapter(fn, ...args) {
    if (!adapter || typeof adapter[fn] !== 'function') return false;
    try { return !!adapter[fn](ctx, ...args); } catch (e) {
      console.warn(`[BT Media Keys] perfil ${adapter.name}.${fn} falhou`, e);
      return false;
    }
  }

  const sel = (name) => {
    const s = cfg.selectors && cfg.selectors[name];
    return s && String(s).trim() ? String(s).trim() : null;
  };

  // ------------------------------------------------------------------ ações
  function doPlayPause(want) {
    if (sel(want) && click(sel(want))) return 'seletor';
    if (sel('playpause') && click(sel('playpause'))) return 'seletor';
    if (tryAdapter(want)) return adapter.name;
    if (callSite(want)) return 'handler do site';
    if (generic[want]()) return 'genérico';
    return null;
  }

  function doSeek(delta) {
    if (tryAdapter('seek', delta)) return adapter.name;
    if (callSite(delta > 0 ? 'seekforward' : 'seekbackward', { seekOffset: Math.abs(delta) })) return 'handler do site';
    if (generic.seek(delta)) return 'genérico';
    return null;
  }

  const fmtSeek = (d) => (d > 0 ? `⏩ +${d}s` : `⏪ −${Math.abs(d)}s`);

  function doTrack(dir) {
    const msAction = dir === 'next' ? 'nexttrack' : 'previoustrack';
    const delta = (dir === 'next' ? 1 : -1) * (Number(cfg.seekSeconds) || 10);
    let mode = cfg.nextPrevMode;
    if (mode === 'auto') mode = (adapter && adapter.nextPrev) || 'auto';

    if (mode === 'disabled') return { by: 'ignorado', label: null };
    if (mode === 'seek') return { by: doSeek(delta), label: fmtSeek(delta) };

    const label = dir === 'next' ? '⏭ Próxima' : '⏮ Anterior';
    if (sel(dir) && click(sel(dir))) return { by: 'seletor', label };
    if (tryAdapter(dir)) return { by: adapter.name, label };
    if (callSite(msAction)) return { by: 'handler do site', label };
    if (mode === 'track') {
      if (click(HEUR[dir])) return { by: 'botão detectado', label };
      return { by: null, label };
    }
    // auto em site sem perfil e sem handler próprio: pula segundos
    return { by: doSeek(delta), label: fmtSeek(delta) };
  }

  // Deduplicação: o mesmo aperto pode chegar via Media Session e via keydown.
  let last = { fam: '', src: '', at: 0 };

  function onAction(action, source, details = {}) {
    const now = performance.now();
    const norm = action === 'stop' ? 'pause' : action;
    const fam = ['play', 'pause', 'playpause'].includes(norm) ? 'pp' : norm;
    const gap = now - last.at;
    if (fam === last.fam && ((source !== last.src && gap < 350) || gap < 120)) return;
    last = { fam, src: source, at: now };

    let result = { by: null, label: null };
    let resolved = norm;
    labelOverride = null;

    // Gancho do perfil: roda antes de qualquer lógica para todo comando play/pause/stop,
    // independente de toggleMode, estado da mídia ou seletores personalizados.
    if (fam === 'pp' && tryAdapter('interceptPlayPause', norm)) {
      result = { by: adapter.name, label: null };
      resolved = 'interceptado';
    } else if (fam === 'pp') {
      let want = norm;
      if (norm === 'playpause' || cfg.toggleMode) {
        const p = isPlaying();
        want = p === null ? (norm === 'playpause' ? 'play' : norm) : (p ? 'pause' : 'play');
      }
      resolved = want;
      result = { by: doPlayPause(want), label: want === 'play' ? '▶ Reproduzir' : '⏸ Pausar' };
    } else if (norm === 'nexttrack') {
      result = doTrack('next');
    } else if (norm === 'previoustrack') {
      result = doTrack('prev');
    } else if (norm === 'seekforward' || norm === 'seekbackward') {
      const off = Number(details.seekOffset) || Number(cfg.seekSeconds) || 10;
      const d = norm === 'seekforward' ? off : -off;
      result = { by: doSeek(d), label: fmtSeek(d) };
    }

    if (labelOverride) result.label = labelOverride;
    if (result.label && result.by) osd(result.label);
    scheduleSync();
    report({ action, resolved, by: result.by || 'nada encontrado', source, t: Date.now() });
  }

  function report(hit) {
    try { document.dispatchEvent(new CustomEvent('btmk:hit', { detail: JSON.stringify(hit) })); } catch (_) {}
  }

  // ------------------------------------------------------------------ estado p/ o SO
  // Mantém playbackState correto: o Windows decide entre "play" e "pause" com base nele.
  let syncTimer = 0;
  function scheduleSync() {
    if (!ms || !cfg.enabled || !cfg.syncState) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      const p = isPlaying();
      if (p !== null) { try { ms.playbackState = p ? 'playing' : 'paused'; } catch (_) {} }
    }, 150);
  }

  const onMediaEvt = (e) => {
    if (!(e.target instanceof HTMLMediaElement)) return;
    if (e.type === 'play' || e.type === 'playing') lastMedia = e.target;
    scheduleSync();
  };
  ['play', 'playing', 'pause', 'ended'].forEach((t) => window.addEventListener(t, onMediaEvt, true));

  // ------------------------------------------------------------------ teclado
  const KEYMAP = {
    MediaPlayPause: 'playpause', MediaPlay: 'play', MediaPause: 'pause', MediaStop: 'stop',
    MediaTrackNext: 'nexttrack', MediaTrackPrevious: 'previoustrack',
    MediaFastForward: 'seekforward', MediaRewind: 'seekbackward',
  };
  window.addEventListener('keydown', (e) => {
    const a = KEYMAP[e.key];
    if (!a || !cfg.enabled || !e.isTrusted) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    onAction(a, 'teclado');
  }, true);

  // ------------------------------------------------------------------ aviso na tela
  let osdHost = null, osdBox = null, osdTimer = 0;
  function osd(text) {
    if (!cfg.osd) return;
    try {
      if (!osdHost) {
        osdHost = document.createElement('btmk-osd');
        const root = osdHost.attachShadow({ mode: 'closed' });
        osdBox = document.createElement('div');
        Object.assign(osdBox.style, {
          position: 'fixed', top: '24px', right: '24px', zIndex: '2147483647',
          padding: '10px 16px', borderRadius: '10px', background: 'rgba(20,20,20,.85)',
          color: '#fff', font: '600 16px/1.2 system-ui, sans-serif', pointerEvents: 'none',
          opacity: '0', transition: 'opacity .15s', boxShadow: '0 4px 16px rgba(0,0,0,.35)',
        });
        root.appendChild(osdBox);
      }
      let parent = document.fullscreenElement || document.documentElement;
      if (parent instanceof HTMLMediaElement) parent = document.documentElement;
      if (osdHost.parentNode !== parent) parent.appendChild(osdHost);
      osdBox.textContent = text;
      osdBox.style.opacity = '1';
      clearTimeout(osdTimer);
      osdTimer = setTimeout(() => { osdBox.style.opacity = '0'; }, 1100);
    } catch (_) {}
  }

  // ------------------------------------------------------------------ ponte com a extensão
  document.addEventListener('btmk:config', (e) => {
    try {
      const c = JSON.parse(e.detail);
      cfg = { ...cfg, ...c, selectors: c.selectors || {} };
      installHandlers();
      scheduleSync();
    } catch (_) {}
  });

  document.addEventListener('btmk:invoke', (e) => {
    const a = String(e.detail);
    if (MANAGED.includes(a) || a === 'playpause') onAction(a, 'teste (popup)');
  });

  const announce = () => document.dispatchEvent(new CustomEvent('btmk:ready', {
    detail: JSON.stringify({
      site: adapter ? adapter.name : null,
      nextPrev: adapter ? adapter.nextPrev || null : null,
      blockPopups: !!(adapter && adapter.blockPopups),
    }),
  }));
  document.addEventListener('btmk:hello', announce);

  installHandlers();
  announce();
})();
