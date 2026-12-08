(async () => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const MODE_LABEL = { track: 'trocar faixa', seek: 'pular segundos' };
  const ACTION_LABEL = {
    play: 'play', pause: 'pause', playpause: 'play/pause', stop: 'stop',
    popup: 'nova aba', nexttrack: 'próxima', previoustrack: 'anterior', seekforward: 'avançar', seekbackward: 'voltar',
  };

  $('openOptions').addEventListener('click', (e) => {
    e.preventDefault();
    browser.runtime.openOptionsPage();
    window.close();
  });

  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });

  async function getState() {
    try {
      return await browser.tabs.sendMessage(tab.id, { type: 'getState' }, { frameId: 0 });
    } catch (_) {
      return null;
    }
  }

  const state = await getState();
  if (!state) {
    const granted = await browser.permissions.contains({ origins: ['<all_urls>'] });
    if (!granted) {
      $('perm').hidden = false;
      $('grant').addEventListener('click', async () => {
        const ok = await browser.permissions.request({ origins: ['<all_urls>'] });
        if (ok) browser.tabs.reload(tab.id);
        window.close();
      });
    } else {
      $('unsupported').hidden = false;
    }
    return;
  }

  const host = BTMK.normHost(state.host);
  $('host').textContent = host;
  $('profile').hidden = false;
  $('profile').textContent = state.site
    ? `Perfil: ${state.site}${state.nextPrevDefault ? ' · auto = ' + MODE_LABEL[state.nextPrevDefault] : ''}`
    : 'Perfil genérico · auto = handler do site ou pular segundos';
  $('main').hidden = false;

  // ---------- formulário
  const eff = state.effective || { ...BTMK.DEFAULTS, selectors: {} };
  $('ruleKey').value = eff.ruleKey || host;
  $('enabled').checked = !!eff.enabled;
  $('nextPrevMode').value = eff.nextPrevMode;
  $('seekSeconds').value = eff.seekSeconds;
  $('toggleMode').checked = !!eff.toggleMode;
  $('osd').checked = !!eff.osd;
  $('blockPopups').checked = typeof eff.blockPopups === 'boolean' ? eff.blockPopups : !!state.blockPopupsDefault;
  let anySel = false;
  for (const k of BTMK.SELECTOR_KEYS) {
    $('sel-' + k).value = (eff.selectors && eff.selectors[k]) || '';
    if ($('sel-' + k).value) anySel = true;
  }
  $('selectors').open = anySel;
  $('reset').hidden = !eff.ruleKey;

  const status = (msg, err = false) => {
    $('status').textContent = msg;
    $('status').className = err ? 'err' : '';
  };

  $('save').addEventListener('click', async () => {
    const key = BTMK.normHost($('ruleKey').value);
    if (!key || !key.includes('.')) return status('Domínio inválido.', true);
    const selectors = {};
    for (const k of BTMK.SELECTOR_KEYS) {
      const v = $('sel-' + k).value.trim();
      if (!v) continue;
      try { document.querySelector(v); } catch (_) { return status(`Seletor inválido em "${k}".`, true); }
      selectors[k] = v;
    }
    const rule = {
      enabled: $('enabled').checked,
      nextPrevMode: $('nextPrevMode').value,
      seekSeconds: Math.min(600, Math.max(1, parseInt($('seekSeconds').value, 10) || 10)),
      toggleMode: $('toggleMode').checked,
      osd: $('osd').checked,
      blockPopups: $('blockPopups').checked,
      selectors,
    };
    const { sites = {} } = await browser.storage.local.get('sites');
    if (eff.ruleKey && eff.ruleKey !== key) delete sites[eff.ruleKey];
    sites[key] = rule;
    await browser.storage.local.set({ sites });
    eff.ruleKey = key;
    $('reset').hidden = false;
    status(`Salvo para ${key}.`);
  });

  $('reset').addEventListener('click', async () => {
    const { sites = {} } = await browser.storage.local.get('sites');
    delete sites[eff.ruleKey];
    await browser.storage.local.set({ sites });
    status('Regra removida. Usando padrão global.');
    setTimeout(() => location.reload(), 600);
  });

  // ---------- testes
  document.querySelectorAll('[data-act]').forEach((b) => {
    b.addEventListener('click', () => {
      browser.tabs.sendMessage(tab.id, { type: 'invoke', action: b.dataset.act }, { frameId: 0 }).catch(() => {});
      setTimeout(renderHits, 300);
    });
  });

  // ---------- log de comandos (útil p/ ver o que o fone envia)
  async function renderHits() {
    const s = await getState();
    const list = $('hits');
    list.textContent = '';
    const hits = (s && s.hits) || [];
    if (!hits.length) {
      const li = document.createElement('li');
      li.className = 'empty';
      li.textContent = 'Nada ainda. Aperte um botão do fone com mídia tocando nesta aba.';
      list.appendChild(li);
      return;
    }
    for (const h of hits) {
      const li = document.createElement('li');
      const time = new Date(h.t).toLocaleTimeString();
      const got = ACTION_LABEL[h.action] || h.action;
      const did = ACTION_LABEL[h.resolved] || h.resolved;
      li.textContent = `${time}  ${h.source}: ${got}${did !== got ? ' → ' + did : ''}  [${h.by}]${h.frame ? ' (' + h.frame + ')' : ''}`;
      list.appendChild(li);
    }
  }
  renderHits();
  setInterval(renderHits, 1000);
})();
