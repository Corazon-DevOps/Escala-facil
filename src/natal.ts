// Abertura de Ano Novo temporária (v45, substitui o Papai Noel da
// v31 a pedido de Geovane em 30/12/2026): vídeo enviado por ele —
// salto do penhasco 2026 para 2027, fogos e "FELIZ ANO NOVO" — em
// tela cheia, sem som, 1 vez por dia por aparelho, de 30/12/2026
// até 02/01/2027 inclusive. Fica visível pelos 10 segundos
// completos do vídeo (o desfecho com os fogos é no fim): se o
// vídeo terminar antes, o último frame/poster segura até
// completar; só Entrar/Pular/Esc fecha antes. Se o vídeo não
// carregar/tocar, ou com prefers-reduced-motion/economia de
// dados, poster + mensagem também seguram os 10s.
// É só uma camada visual: não mexe em login, escala, dados nem
// notificações, e some do caminho sozinha depois do Ano Novo.

export const VERSAO_NATAL = 'ano-novo-v46-video-inteiro';

// Chave v46: quem viu a versão cortada hoje vê a inteira uma vez.
const CHAVE_ULTIMO_DIA = 'escala-facil:abertura-ano-novo-video-v46:ultimo-dia';
const PRIMEIRO_DIA = '2026-12-30';
const ULTIMO_DIA = '2027-01-02';
// v46 (Geovane, 30/12: "a entrada do video esta cortando
// rapidamente"): o relógio NÃO conta da abertura da tela — se o
// download demorava 3s, o vídeo só tocava 7s e cortava antes
// dos fogos. Agora conta do primeiro frame tocando: duração
// inteira do vídeo (~10s) + uma segurada no frame final.
const DURACAO_POSTER_MS = 10_000; // sem vídeo: poster+mensagem
const SEGURADA_FINAL_MS = 1_400; // respiro no "FELIZ ANO NOVO"
const ESPERA_MAXIMA_VIDEO_MS = 6_000; // vídeo não começou: poster assume
const POSTER = '/media/natal-abertura-poster.jpg';
const VIDEO = '/media/natal-abertura.mp4';

let jaMostrouNestaAbertura = false;

function diaLocal(data: Date): string {
  const ano = data.getFullYear();
  const mes = String(data.getMonth() + 1).padStart(2, '0');
  const dia = String(data.getDate()).padStart(2, '0');
  return `${ano}-${mes}-${dia}`;
}

function jaViuHoje(hoje: string): boolean {
  try {
    return localStorage.getItem(CHAVE_ULTIMO_DIA) === hoje;
  } catch {
    try {
      return sessionStorage.getItem(CHAVE_ULTIMO_DIA) === hoje;
    } catch {
      return false; // sem storage: vale a guarda em memória desta abertura
    }
  }
}

function marcarVistoHoje(hoje: string) {
  try {
    localStorage.setItem(CHAVE_ULTIMO_DIA, hoje);
  } catch {
    try {
      sessionStorage.setItem(CHAVE_ULTIMO_DIA, hoje);
    } catch {
      /* sem storage: a guarda em memória segura esta abertura */
    }
  }
}

export function iniciarAberturaNatalina(agora = new Date()) {
  const hoje = diaLocal(agora);
  if (hoje < PRIMEIRO_DIA || hoje > ULTIMO_DIA) return;
  if (jaMostrouNestaAbertura || jaViuHoje(hoje)) return;
  // Link de recuperação de senha e diagnóstico não são "abrir o app"
  // para passear: nada de festa na frente de quem precisa agir.
  if (location.hash === '#diagnostico') return;
  if (location.hash.includes('type=recovery') || location.hash.includes('access_token')) return;
  if (document.querySelector('.natal-abertura')) return;

  jaMostrouNestaAbertura = true;
  marcarVistoHoje(hoje);

  const reduzirMovimento = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const conexao = (navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string };
  }).connection;
  const economizarDados = Boolean(
    conexao?.saveData || conexao?.effectiveType === 'slow-2g' || conexao?.effectiveType === '2g',
  );
  const tocarVideo = !reduzirMovimento && !economizarDados;

  const abertura = document.createElement('div');
  abertura.className = 'natal-abertura';
  abertura.dataset.versao = VERSAO_NATAL;
  abertura.setAttribute('role', 'dialog');
  abertura.setAttribute('aria-modal', 'true');
  abertura.setAttribute('aria-label', 'Feliz Ano Novo');
  abertura.innerHTML = `
    <img class="natal-fundo" src="${POSTER}" alt="" aria-hidden="true" />
    ${tocarVideo ? `
    <video class="natal-video" autoplay muted playsinline preload="auto"
      poster="${POSTER}" aria-label="Animação de Ano Novo: salto do penhasco de 2026 para 2027, com fogos de artifício">
      <source src="${VIDEO}" type="video/mp4" />
    </video>` : `
    <img class="natal-video" src="${POSTER}"
      alt="Salto do penhasco de 2026 para 2027, com fogos de artifício e a mensagem Feliz Ano Novo" />`}
    <div class="natal-veu" aria-hidden="true"></div>
    <button type="button" class="natal-pular">Pular</button>
    <div class="natal-miolo">
      <h2>Feliz Ano Novo! 🎆</h2>
      <p>Que 2027 traga saúde, descanso e folgas bem aproveitadas ao lado de quem você ama. Se for comemorar, cuide-se: bebeu, não dirija. 💚</p>
      <button type="button" class="natal-entrar">Entrar →</button>
    </div>`;
  document.body.appendChild(abertura);

  // Se nem o poster carregar, o degradê de fundo + mensagem seguram a tela.
  abertura.querySelectorAll('img').forEach((img) => {
    img.addEventListener('error', () => img.remove(), { once: true });
  });

  const rolagemAnterior = document.body.style.overflow;
  document.body.style.overflow = 'hidden';

  let fechada = false;
  let relogio = 0;
  const video = abertura.querySelector<HTMLVideoElement>('video.natal-video');

  const fechar = () => {
    if (fechada) return;
    fechada = true;
    window.clearTimeout(relogio);
    document.removeEventListener('keydown', aoTeclar);
    if (video) {
      video.pause();
      video.removeAttribute('src');
      video.querySelector('source')?.remove();
      video.load(); // interrompe download/decodificação ao sair
    }
    abertura.classList.add('saindo');
    window.setTimeout(() => {
      abertura.remove();
      document.body.style.overflow = rolagemAnterior;
    }, reduzirMovimento ? 0 : 600);
  };
  const aoTeclar = (e: KeyboardEvent) => {
    if (e.key === 'Escape' || e.key === 'Enter') fechar();
  };
  // Fechamento automático só depois do vídeo INTEIRO tocar
  // (contado do primeiro frame) + segurada no frame final.
  // Sem vídeo (poster), segura DURACAO_POSTER_MS. Fechar na mão
  // (Entrar/Pular/Esc) continua imediato.
  const inicio = performance.now();
  const agendarFechamento = (ms: number) => {
    window.clearTimeout(relogio);
    relogio = window.setTimeout(fechar, Math.max(ms, 0));
  };

  if (!video) {
    agendarFechamento(DURACAO_POSTER_MS);
  } else {
    // Se o vídeo não começar a tocar a tempo (rede lenta), o
    // poster segura a tela e fecha no tempo do poster — nunca
    // prende a pessoa esperando download.
    agendarFechamento(ESPERA_MAXIMA_VIDEO_MS + DURACAO_POSTER_MS);
    video.muted = true;
    video.defaultMuted = true;
    video.playbackRate = 1; // velocidade normal, sem acelerar
    let comecou = false;
    video.addEventListener('playing', () => {
      video.playbackRate = 1;
      // Retomada de buffering recalcula pelo que falta tocar:
      // travar no meio nunca faz o relógio cortar o final.
      comecou = true;
      const duracao = Number.isFinite(video.duration) && video.duration > 0
        ? video.duration : 10;
      const restanteMs = Math.max(duracao - video.currentTime, 0) * 1000;
      agendarFechamento(restanteMs + SEGURADA_FINAL_MS);
    });
    video.addEventListener('waiting', () => window.clearTimeout(relogio));
    // Vídeo acabou: segura o último frame ("FELIZ ANO NOVO").
    video.addEventListener('ended', () => agendarFechamento(SEGURADA_FINAL_MS));
    const falharParaPoster = () => {
      if (fechada || comecou) return;
      video.remove(); // o poster de fundo continua na tela
      const decorrido = performance.now() - inicio;
      agendarFechamento(Math.max(DURACAO_POSTER_MS - decorrido, 0));
    };
    video.addEventListener('error', falharParaPoster, true);
    // Começa do frame zero: nada de entrar no meio do salto.
    video.addEventListener('loadedmetadata', () => {
      try { video.currentTime = 0; } catch { /* já está no início */ }
    }, { once: true });
    video.play().catch(falharParaPoster);
  }

  abertura.querySelector('.natal-entrar')?.addEventListener('click', fechar);
  abertura.querySelector('.natal-pular')?.addEventListener('click', fechar);
  document.addEventListener('keydown', aoTeclar);
  abertura.querySelector<HTMLButtonElement>('.natal-entrar')?.focus({ preventScroll: true });
  console.info('[escala]', VERSAO_NATAL);
}
