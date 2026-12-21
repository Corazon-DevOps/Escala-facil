// Abertura natalina temporária (v30): vídeo enviado por Geovane —
// Papai Noel colocando a estrela na árvore, com neve — em tela cheia,
// sem som, 1 vez por dia por aparelho, só até 01/01/2027 inclusive.
// Some ao terminar o vídeo ou ao tocar em Entrar/Pular. Se o vídeo
// não carregar/tocar, ou com prefers-reduced-motion/economia de
// dados, fica só o poster com a mensagem por ~3,5s.
// É só uma camada visual: não mexe em login, escala, dados nem
// notificações, e some do caminho sozinha depois do Ano Novo.

export const VERSAO_NATAL = 'natal-v30-video';

const CHAVE_ULTIMO_DIA = 'escala-facil:abertura-natal-video:ultimo-dia';
const PRIMEIRO_DIA = '2026-12-20';
const ULTIMO_DIA = '2027-01-01';
const DURACAO_FALLBACK_MS = 3_500;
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
  abertura.setAttribute('aria-label', 'Boas festas');
  abertura.innerHTML = `
    <img class="natal-fundo" src="${POSTER}" alt="" aria-hidden="true" />
    ${tocarVideo ? `
    <video class="natal-video" autoplay muted playsinline preload="auto"
      poster="${POSTER}" aria-label="Animação de Natal: Papai Noel colocando a estrela na árvore, com neve caindo">
      <source src="${VIDEO}" type="video/mp4" />
    </video>` : `
    <img class="natal-video" src="${POSTER}"
      alt="Papai Noel colocando a estrela na árvore de Natal, com neve caindo" />`}
    <div class="natal-veu" aria-hidden="true"></div>
    <button type="button" class="natal-pular">Pular</button>
    <div class="natal-miolo">
      <h2>Boas festas! ✨</h2>
      <p>Que seu Natal e Ano Novo sejam de descanso, família e folga bem aproveitada. 💚</p>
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
  const agendarFechamento = (ms: number) => {
    window.clearTimeout(relogio);
    relogio = window.setTimeout(fechar, ms);
  };

  // Sem vídeo (reduced-motion/economia) ou enquanto ele não começa:
  // poster + mensagem por ~3,5s. Se começar a tocar, quem manda é o
  // fim do vídeo — com teto de segurança pelo tempo restante.
  agendarFechamento(DURACAO_FALLBACK_MS);

  if (video) {
    video.muted = true;
    video.defaultMuted = true;
    video.addEventListener('playing', () => {
      const restante = Number.isFinite(video.duration)
        ? Math.max(0, (video.duration - video.currentTime) * 1000)
        : 6_500;
      agendarFechamento(restante + 900);
    });
    video.addEventListener('ended', fechar);
    const falharParaPoster = () => {
      if (fechada) return;
      video.remove(); // o poster de fundo continua na tela
      agendarFechamento(DURACAO_FALLBACK_MS);
    };
    video.addEventListener('error', falharParaPoster, true);
    video.play().catch(falharParaPoster);
  }

  abertura.querySelector('.natal-entrar')?.addEventListener('click', fechar);
  abertura.querySelector('.natal-pular')?.addEventListener('click', fechar);
  document.addEventListener('keydown', aoTeclar);
  abertura.querySelector<HTMLButtonElement>('.natal-entrar')?.focus({ preventScroll: true });
  console.info('[escala]', VERSAO_NATAL);
}
