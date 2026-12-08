(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const MODE = { auto: 'Automático', track: 'Trocar faixa', seek: 'Pular segundos', disabled: 'Ignorar' };
  const FIELDS = ['enabled', 'nextPrevMode', 'seekSeconds', 'toggleMode', 'osd', 'syncState'];

  function readField(id) {
    const el = $(id);
    if (el.type === 'checkbox') return el.checked;
    if (el.type === 'number') return Math.min(600, Math.max(1, parseInt(el.value, 10) || 10));
    return el.value;
  }

  async function render() {
    const data = await BTMK.load();
    for (const f of FIELDS) {
      const el = $(f);
      if (el.type === 'checkbox') el.checked = !!data.global[f];
      else el.value = data.global[f];
    }

    const tbody = $('sites');
    tbody.textContent = '';
    const keys = Object.keys(data.sites).sort();
    if (!keys.length) {
      const tr = tbody.insertRow();
      const td = tr.insertCell();
      td.colSpan = 5;
      td.className = 'note';
      td.textContent = 'Nenhuma regra. Os sites usam o padrão global + perfil embutido.';
    }
    for (const k of keys) {
      const r = data.sites[k];
      const tr = tbody.insertRow();
      const code = document.createElement('code');
      code.textContent = k;
      tr.insertCell().appendChild(code);
      tr.insertCell().textContent = r.enabled === false ? 'não' : 'sim';
      const mode = r.nextPrevMode || data.global.nextPrevMode;
      tr.insertCell().textContent = MODE[mode] + (mode === 'seek' ? ` (${r.seekSeconds || data.global.seekSeconds}s)` : '');
      tr.insertCell().textContent = Object.keys(r.selectors || {}).join(', ') || '—';
      const del = document.createElement('button');
      del.className = 'danger';
      del.textContent = 'Remover';
      del.addEventListener('click', async () => {
        const { sites = {} } = await browser.storage.local.get('sites');
        delete sites[k];
        await browser.storage.local.set({ sites });
        render();
      });
      tr.insertCell().appendChild(del);
    }
  }

  $('saveGlobal').addEventListener('click', async () => {
    const global = {};
    for (const f of FIELDS) global[f] = readField(f);
    await browser.storage.local.set({ global });
    $('globalStatus').textContent = 'Salvo.';
    setTimeout(() => { $('globalStatus').textContent = ''; }, 1500);
    render();
  });

  $('addHost').addEventListener('click', async () => {
    const key = BTMK.normHost($('newHost').value);
    if (!key || !key.includes('.')) return;
    const { sites = {} } = await browser.storage.local.get('sites');
    if (!sites[key]) sites[key] = { selectors: {} };
    await browser.storage.local.set({ sites });
    $('newHost').value = '';
    render();
  });

  $('export').addEventListener('click', async () => {
    const data = await BTMK.load();
    $('json').value = JSON.stringify(data, null, 2);
    $('jsonStatus').textContent = '';
  });

  $('import').addEventListener('click', async () => {
    try {
      const d = JSON.parse($('json').value);
      if (typeof d !== 'object' || !d) throw new Error('formato');
      const global = { ...BTMK.DEFAULTS, ...(d.global || {}) };
      const sites = d.sites && typeof d.sites === 'object' ? d.sites : {};
      await browser.storage.local.set({ global, sites });
      $('jsonStatus').textContent = 'Importado.';
      render();
    } catch (e) {
      $('jsonStatus').textContent = 'JSON inválido: ' + e.message;
    }
  });

  render();
})();
