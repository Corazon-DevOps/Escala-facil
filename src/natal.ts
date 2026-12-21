// Abertura natalina temporária (v29), aprovada na prévia em
// docs/previa-natal/: tela cheia verde com luzes, neve e árvore ao
// abrir o app, 1 vez por dia por aparelho, só até 01/01/2027
// inclusive. Some sozinha em ~3,5s ou ao tocar em Entrar.
// É só uma camada visual: não mexe em login, escala, dados nem
// notificações, e some do caminho sozinha depois do Ano Novo.

export const VERSAO_NATAL = 'natal-v29-abertura';

const CHAVE_ULTIMO_DIA = 'escala-facil:abertura-natal:ultimo-dia';
const PRIMEIRO_DIA = '2026-12-20';
const ULTIMO_DIA = '2027-01-01';
const DURACAO_MS = 3_500;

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

  const luzes = Array.from({ length: 9 }, () => '<i></i>').join('');
  const neve = Array.from({ length: 26 }, (_, i) =>
    `<i style="left:${(i * 37) % 100}%;font-size:${10 + (i % 3) * 6}px;` +
    `animation-duration:${3.5 + (i % 5)}s;animation-delay:${(i % 7) * 0.5}s">❄</i>`,
  ).join('');

  const abertura = document.createElement('div');
  abertura.className = 'natal-abertura';
  abertura.dataset.versao = VERSAO_NATAL;
  abertura.setAttribute('role', 'dialog');
  abertura.setAttribute('aria-modal', 'true');
  abertura.setAttribute('aria-label', 'Boas festas');
  abertura.innerHTML = `
    <div class="natal-luzes" aria-hidden="true">${luzes}</div>
    <div class="natal-neve" aria-hidden="true">${neve}</div>
    <div class="natal-miolo">
      <div class="natal-arvore" aria-hidden="true">🎄</div>
      <h2>Boas festas! ✨</h2>
      <p>Que seu Natal e Ano Novo sejam de descanso, família e folga bem aproveitada. 💚</p>
      <button type="button" class="natal-entrar">Entrar →</button>
    </div>`;
  document.body.appendChild(abertura);

  const rolagemAnterior = document.body.style.overflow;
  document.body.style.overflow = 'hidden';

  let fechada = false;
  const fechar = () => {
    if (fechada) return;
    fechada = true;
    window.clearTimeout(relogio);
    document.removeEventListener('keydown', aoTeclar);
    abertura.classList.add('saindo');
    const reduzir = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.setTimeout(() => {
      abertura.remove();
      document.body.style.overflow = rolagemAnterior;
    }, reduzir ? 0 : 600);
  };
  const aoTeclar = (e: KeyboardEvent) => {
    if (e.key === 'Escape' || e.key === 'Enter') fechar();
  };
  const relogio = window.setTimeout(fechar, DURACAO_MS);

  abertura.querySelector('.natal-entrar')?.addEventListener('click', fechar);
  document.addEventListener('keydown', aoTeclar);
  abertura.querySelector<HTMLButtonElement>('.natal-entrar')?.focus({ preventScroll: true });
  console.info('[escala]', VERSAO_NATAL);
}
