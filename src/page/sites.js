/*
 * Perfis por site (mundo MAIN). Cada perfil pode definir:
 *   name        nome exibido
 *   match(host) host já sem "www."
 *   nextPrev    'track' (trocar faixa/vídeo) | 'seek' (pular segundos) — usado no modo "auto"
 *   isPlaying(ctx)   -> true | false | null (null = desconhecido)
 *   play/pause/next/prev(ctx) -> true se tratou; false cai no próximo fallback
 *   seek(ctx, deltaSegundos)  -> true se tratou
 * Ordem de execução no core: seletor personalizado -> perfil -> handler do próprio site -> genérico.
 */
(() => {
  const dot = (h, base) => h === base || h.endsWith('.' + base);

  // ---------- YouTube ----------
  const ytPlayer = () => document.getElementById('movie_player');
  const ytShorts = () => location.pathname.startsWith('/shorts');

  const youtube = {
    name: 'YouTube',
    match: (h) => (dot(h, 'youtube.com') && h !== 'music.youtube.com') || dot(h, 'youtube-nocookie.com'),
    nextPrev: 'track',
    isPlaying() {
      if (ytShorts()) return null;
      const p = ytPlayer();
      if (p && typeof p.getPlayerState === 'function') {
        const s = p.getPlayerState();
        return s === 1 || s === 3; // tocando ou carregando
      }
      return null;
    },
    play() {
      const p = ytPlayer();
      if (ytShorts() || !p || typeof p.playVideo !== 'function') return false;
      p.playVideo();
      return true;
    },
    pause() {
      const p = ytPlayer();
      if (ytShorts() || !p || typeof p.pauseVideo !== 'function') return false;
      p.pauseVideo();
      return true;
    },
    next(c) {
      if (ytShorts()) return c.click('#navigation-button-down button') || c.key('ArrowDown');
      if (c.click('.ytp-next-button:not([aria-disabled="true"])')) return true;
      const p = ytPlayer();
      if (p && typeof p.nextVideo === 'function') { p.nextVideo(); return true; }
      return false;
    },
    prev(c) {
      if (ytShorts()) return c.click('#navigation-button-up button') || c.key('ArrowUp');
      const p = ytPlayer();
      const m = c.media();
      // Igual a players de música: se já passou de 5s, volta ao início.
      if (m && m.currentTime > 5) {
        if (p && typeof p.seekTo === 'function') p.seekTo(0, true);
        else m.currentTime = 0;
        return true;
      }
      if (c.click('.ytp-prev-button:not([aria-disabled="true"])')) return true;
      if (p && typeof p.getPlaylistIndex === 'function' && p.getPlaylistIndex() > 0) {
        p.previousVideo();
        return true;
      }
      history.back();
      return true;
    },
    seek(_c, d) {
      const p = ytPlayer();
      if (ytShorts() || !p || typeof p.seekTo !== 'function') return false;
      p.seekTo(Math.max(0, p.getCurrentTime() + d), true);
      return true;
    },
  };

  // ---------- YouTube Music ----------
  const ytmusic = {
    name: 'YouTube Music',
    match: (h) => h === 'music.youtube.com',
    nextPrev: 'track',
    play: (c) => c.playing() === true || c.click('ytmusic-player-bar #play-pause-button'),
    pause: (c) => c.playing() === false || c.click('ytmusic-player-bar #play-pause-button'),
    next: (c) => c.click('ytmusic-player-bar .next-button'),
    prev: (c) => c.click('ytmusic-player-bar .previous-button'),
  };

  // ---------- Spotify ----------
  const SP_PP = '[data-testid="control-button-playpause"]';
  const spotify = {
    name: 'Spotify',
    match: (h) => h === 'open.spotify.com',
    nextPrev: 'track',
    isPlaying(c) {
      const b = c.find(SP_PP);
      if (!b) return null;
      const l = (b.getAttribute('aria-label') || '').toLowerCase();
      if (/paus/.test(l)) return true;
      if (/play|reproduz|tocar|reproduc/.test(l)) return false;
      return null;
    },
    play(c) { return this.isPlaying(c) === true || c.click(SP_PP); },
    pause(c) { return this.isPlaying(c) === false || c.click(SP_PP); },
    next: (c) => c.click('[data-testid="control-button-skip-forward"]'),
    prev: (c) => c.click('[data-testid="control-button-skip-back"]'),
  };

  // ---------- SoundCloud ----------
  const soundcloud = {
    name: 'SoundCloud',
    match: (h) => dot(h, 'soundcloud.com'),
    nextPrev: 'track',
    isPlaying(c) {
      const b = c.find('.playControls__play');
      return b ? b.classList.contains('playing') : null;
    },
    play(c) { return this.isPlaying(c) === true || c.click('.playControls__play'); },
    pause(c) { return this.isPlaying(c) === false || c.click('.playControls__play'); },
    next: (c) => c.click('.playControls__next, .skipControl__next'),
    prev: (c) => c.click('.playControls__prev, .skipControl__previous'),
  };

  // ---------- Deezer ----------
  const deezer = {
    name: 'Deezer',
    match: (h) => dot(h, 'deezer.com'),
    nextPrev: 'track',
    play: (c) => !!c.find('[data-testid="play_button_pause"]') || c.click('[data-testid="play_button_play"]'),
    pause: (c) => !!c.find('[data-testid="play_button_play"]') || c.click('[data-testid="play_button_pause"]'),
    next: (c) => c.click('[data-testid="next_track_button"]'),
    prev: (c) => c.click('[data-testid="previous_track_button"]'),
  };

  // ---------- Netflix (seek direto no <video> quebra o player, usa API interna) ----------
  const netflix = {
    name: 'Netflix',
    match: (h) => dot(h, 'netflix.com'),
    nextPrev: 'seek',
    _p() {
      try {
        const vp = window.netflix.appContext.state.playerApp.getAPI().videoPlayer;
        const ids = vp.getAllPlayerSessionIds();
        const id = ids.find((i) => i.startsWith('watch')) || ids[0];
        return id ? vp.getVideoPlayerBySessionId(id) : null;
      } catch (_) {
        return null;
      }
    },
    isPlaying() { const p = this._p(); return p ? !p.isPaused() : null; },
    play() { const p = this._p(); if (!p) return false; p.play(); return true; },
    pause() { const p = this._p(); if (!p) return false; p.pause(); return true; },
    seek(_c, d) {
      const p = this._p();
      if (!p) return false;
      p.seek(Math.max(0, p.getCurrentTime() + d * 1000));
      return true;
    },
    next: (c) => c.click(['[data-uia="control-next"]', '[data-uia="next-episode-seamless-button"]']),
  };

  // ---------- Amazon Music / Prime Video ----------
  const amazonMusic = {
    name: 'Amazon Music',
    match: (h) => /^music\.amazon\./.test(h),
    nextPrev: 'track',
  };
  const prime = {
    name: 'Prime Video',
    match: (h) => dot(h, 'primevideo.com') || /(^|\.)amazon\.[a-z.]+$/.test(h),
    nextPrev: 'seek',
    next: (c) => c.click('.atvwebplayersdk-nexttitle-button'),
  };

  // ---------- Twitch ----------
  const twitch = {
    name: 'Twitch',
    match: (h) => dot(h, 'twitch.tv'),
    nextPrev: 'seek',
    play: (c) => c.playing() === true || c.click('[data-a-target="player-play-pause-button"]'),
    pause: (c) => c.playing() === false || c.click('[data-a-target="player-play-pause-button"]'),
  };

  // ---------- AnimeFire (Angular + player Vidstack com <video> nativo) ----------
  // Avançar no modo "pular segundos": se o botão "Pular abertura/encerramento" estiver na tela,
  // clica nele; senão pula N segundos. No modo "trocar faixa": próximo episódio.
  // Pausar com o botão "Pular abertura" na tela: pula a abertura e continua tocando.
  const AF_NEXT_EP = ['app-player-next-episode button', 'app-player-next-episode-card button'];
  // Ex.: <button appplayerbutton variant="primary" class="absolute right-7 bottom-7 ..."> Pular abertura </button>
  // O mesmo seletor também pega "Próximo episódio", o seletor de áudio e "Pular resumo/créditos",
  // então filtra pelo texto. O site só renderiza o botão enquanto a abertura está passando.
  const AF_SKIP_SEL = '[appplayerbutton][variant="primary"]';
  const afSkipOpening = () =>
    [...document.querySelectorAll(AF_SKIP_SEL)].find((b) => /abertura/i.test(b.textContent || '')) || null;
  const animefire = {
    name: 'AnimeFire',
    match: (h) => /^animefire\.[a-z.]+$/.test(h),
    nextPrev: 'seek',
    blockPopups: true, // anúncios abrem nova aba a cada clique no player
    // Qualquer comando play/pause/stop com "Pular abertura" na tela: pula e garante que continua tocando.
    // Vale em todos os modos (toggle ligado/desligado, play ou pause vindo do fone, teclado ou teste).
    interceptPlayPause(c) {
      const skip = afSkipOpening();
      if (!skip) return false; // sem abertura na tela: segue o fluxo normal
      skip.click();
      const m = c.media();
      if (m && m.paused) {
        const p = m.play();
        if (p && p.catch) p.catch(() => {});
      }
      c.setLabel('⏭ Pular abertura');
      return true;
    },
    seek(c, d) {
      if (d > 0 && c.click('app-player-chapters button')) return true;
      return c.generic.seek(d);
    },
    next: (c) => c.click(AF_NEXT_EP),
    prev(c) {
      // não há botão de episódio anterior: volta ao início, ou ao episódio anterior no histórico
      const m = c.media();
      if (m && m.currentTime > 5) { m.currentTime = 0; return true; }
      history.back();
      return true;
    },
  };

  // ---------- Sites que usam o handler nativo de mídia do próprio site ----------
  const nativeMusic = (name, test) => ({ name, match: test, nextPrev: 'track' });
  const videoSeek = (name, test) => ({ name, match: test, nextPrev: 'seek' });

  window.__btmkSites = [
    ytmusic,
    youtube,
    spotify,
    soundcloud,
    deezer,
    netflix,
    amazonMusic,
    prime,
    twitch,
    animefire,
    nativeMusic('Apple Music', (h) => h === 'music.apple.com'),
    nativeMusic('TIDAL', (h) => dot(h, 'tidal.com')),
    nativeMusic('Qobuz', (h) => dot(h, 'qobuz.com')),
    nativeMusic('Pandora', (h) => dot(h, 'pandora.com')),
    nativeMusic('Bandcamp', (h) => dot(h, 'bandcamp.com')),
    videoSeek('Disney+', (h) => dot(h, 'disneyplus.com')),
    videoSeek('Max', (h) => dot(h, 'max.com') || dot(h, 'hbomax.com')),
    videoSeek('Globoplay', (h) => dot(h, 'globoplay.globo.com') || dot(h, 'globo.com')),
    videoSeek('Crunchyroll', (h) => dot(h, 'crunchyroll.com')),
    videoSeek('Paramount+', (h) => dot(h, 'paramountplus.com')),
    videoSeek('Vimeo', (h) => dot(h, 'vimeo.com')),
    videoSeek('Kick', (h) => dot(h, 'kick.com')),
  ];
})();
