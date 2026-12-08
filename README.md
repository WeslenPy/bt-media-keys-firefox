# BT Media Keys (Firefox)

Extensão que captura os botões do fone Bluetooth (play/pause, avançar, retroceder) e aplica a ação certa em cada site.

## Como funciona

```
fone BT (AVRCP) -> Windows (teclas de mídia / SMTC) -> Firefox -> Media Session da aba que está tocando
```

- `src/page/core.js` roda no contexto da página (`world: MAIN`). Ele intercepta `navigator.mediaSession.setActionHandler`, guarda os handlers que o site registra e registra os da extensão no lugar. Também escuta teclas de mídia via `keydown` quando a página está focada, e descarta comandos duplicados.
- Cada comando passa por esta ordem: **seletor CSS personalizado → perfil do site (`sites.js`) → handler do próprio site → genérico (`<video>`/`<audio>`)**.
- O play/pause usa o estado real da mídia. Às vezes o fone manda "play" com o vídeo já tocando, porque o sistema ficou com o estado errado. Nesse caso a extensão pausa. Ela também atualiza `mediaSession.playbackState` para o Windows saber o estado certo.

### Perfis embutidos

| Site | Avançar/Retroceder (auto) | Observação |
|---|---|---|
| YouTube | próximo / anterior vídeo | usa a API do `#movie_player`; Shorts = rolar; anterior volta ao início se > 5s |
| YouTube Music, Spotify, SoundCloud, Deezer | próxima / anterior faixa | clica nos botões do player |
| Apple Music, TIDAL, Qobuz, Pandora, Bandcamp, Amazon Music | faixa | usa o handler nativo do site |
| Netflix | ±N segundos | usa a API interna (mudar `currentTime` direto quebra o player) |
| AnimeFire | ±N segundos (avançar clica em "Pular abertura" se aparecer) | qualquer play/pause com "Pular abertura" na tela pula a abertura; modo "trocar faixa" = próximo episódio; bloqueia pop-ups/novas abas por padrão |
| Prime Video, Disney+, Max, Globoplay, Crunchyroll, Paramount+, Vimeo, Twitch, Kick | ±N segundos | |
| Qualquer outro | handler do site, se existir; senão ±N segundos | |

Para mudar o comportamento de um site, abra o site, clique no ícone da extensão, ajuste e clique em **Salvar para este site**. A regra vale também para os subdomínios. O popup mostra os comandos que chegaram e quem tratou cada um, o que ajuda a descobrir o que o fone envia. Os botões ⏮ ⏯ ⏭ do popup servem para testar.

**Bloquear pop-ups / novas abas** (opção por site no popup): bloqueia `window.open`, links `target=_blank` externos clicados por script e links-armadilha invisíveis ou que cobrem a tela. Links normais clicados pelo usuário continuam abrindo. Anúncios que rodam dentro de iframes de outro domínio não são cobertos.

Para adicionar um perfil novo, inclua um objeto em `window.__btmkSites` no arquivo `src/page/sites.js`.

## Instalar (teste)

1. Abra `about:debugging#/runtime/this-firefox`.
2. Clique em **Carregar extensão temporária…** e escolha o `manifest.json`.
3. Recarregue as abas que já estavam abertas.

A extensão temporária some quando o Firefox fecha. Para instalar de forma permanente:
- assine pelo AMO como "unlisted" (`npx web-ext sign --channel=unlisted ...`), ou
- use o Firefox Developer Edition/Nightly com `xpinstall.signatures.required = false` e instale o `.zip`/`.xpi` (`npx web-ext build`).

## Requisitos e limitações

- Firefox 128 ou mais novo (precisa de `world: "MAIN"` em content scripts com MV3).
- `media.hardwaremediakeys.enabled` deve estar `true` em `about:config` (é o padrão).
- O Firefox só manda o comando para uma aba que tocou som. Se nada tocou ainda na aba, o fone não chega até ela.
- Os seletores dos sites (Spotify, Deezer etc.) podem quebrar quando o site muda o layout. Nesse caso, use os seletores personalizados no popup.
- Os botões de teste do popup e o log de comandos usam só o frame principal da aba. Os comandos do fone continuam funcionando dentro de iframes (ex.: o player da Crunchyroll).
