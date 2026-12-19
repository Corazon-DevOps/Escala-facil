// Experiência "você está desconectado" (v25).
//
// Antes, ficar sem internet mostrava erro técnico na tela ("Failed to
// fetch", "eh_admin → HTTP erro de rede") — print do Geovane em
// 19/12/2026 no painel admin. Agora:
// - evento `offline` do navegador ou falha de fetch abrem um overlay
//   animado e amigável, sem jargão;
// - evento `online` fecha sozinho, avisa "a conexão voltou" e recarrega
//   os dados da tela atual pelo callback registrado;
// - quem está online não vê nada: o overlay só nasce desconectado.

export const VERSAO_OFFLINE = 'offline-v25-desconectado';

type AoReconectar = () => void;

let iniciado = false;
let overlay: HTMLElement | null = null;
let aoReconectarGlobal: AoReconectar | null = null;
let aoReconectarPontual: AoReconectar | null = null;
let focoAnterior: HTMLElement | null = null;

/** O erro é de rede/conexão (e não do banco respondendo)? */
export function ehErroDeRede(erro: unknown): boolean {
  if (!erro) return false;
  const e = erro as { message?: string; timeout?: boolean; code?: string };
  if (e.timeout) return true;
  const m = (typeof erro === 'string' ? erro : e.message ?? '').toLowerCase();
  return (
    m.includes('failed to fetch') ||
    m.includes('load failed') ||
    m.includes('networkerror') ||
    m.includes('network request failed') ||
    m.includes('falha de conexão') ||
    m.includes('tempo limite excedido') ||
    m.includes('fetch failed') ||
    e.code === 'proxy_rede'
  );
}

/** Mensagem amigável para qualquer erro técnico que iria para a tela. */
export function mensagemAmigavel(erro: unknown, reserva = 'Não consegui concluir agora. Tente de novo em instantes.'): string {
  if (ehErroDeRede(erro) || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    return 'Você está desconectado. Confira a internet e tente de novo.';
  }
  const m = typeof erro === 'string' ? erro : (erro as { message?: string })?.message ?? '';
  // Mensagens já escritas em pt-BR para o usuário passam; o resto
  // (inglês técnico, código de banco) vira a frase reserva.
  if (/[áàâãéêíóôõúç]/i.test(m) && !/failed|error|http|supabase|rpc|sql/i.test(m)) return m;
  return reserva;
}

function cenaSVG(): string {
  // Sol esperando atrás da nuvem, ondas de sinal cortadas e pontinhos
  // de espera — tudo em SVG/CSS, leve e nítido em qualquer tela.
  return `
  <svg class="offline-cena" viewBox="0 0 260 190" role="img"
    aria-label="Sol esperando atrás de uma nuvem, sem sinal de internet">
    <circle class="offline-sol" cx="78" cy="58" r="26" />
    <g class="offline-raios" stroke-linecap="round">
      <path d="M78 16v10M40 58h10M52 30l7 7M104 30l-7 7" />
    </g>
    <g class="offline-nuvem">
      <ellipse cx="118" cy="92" rx="62" ry="34" />
      <ellipse cx="82" cy="80" rx="38" ry="28" />
      <ellipse cx="152" cy="78" rx="42" ry="30" />
      <rect x="58" y="88" width="122" height="34" rx="17" />
    </g>
    <g class="offline-ondas" fill="none" stroke-linecap="round">
      <path class="onda onda-1" d="M196 66a34 34 0 0 1 24 24" />
      <path class="onda onda-2" d="M196 48a52 52 0 0 1 37 37" />
      <path class="onda onda-3" d="M196 30a70 70 0 0 1 50 50" />
    </g>
    <circle class="offline-ponto-sinal" cx="196" cy="98" r="5" />
    <path class="offline-corte" d="M186 38 L242 108" stroke-linecap="round" />
    <g class="offline-chao">
      <ellipse cx="130" cy="162" rx="92" ry="10" />
    </g>
    <g class="offline-espera">
      <circle cx="112" cy="148" r="4" />
      <circle cx="130" cy="148" r="4" />
      <circle cx="148" cy="148" r="4" />
    </g>
  </svg>`;
}

function montarOverlay(): HTMLElement {
  const el = document.createElement('div');
  el.className = 'offline-fundo';
  el.dataset.versao = VERSAO_OFFLINE;
  el.setAttribute('role', 'alertdialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-labelledby', 'offline-titulo');
  el.setAttribute('aria-describedby', 'offline-texto');
  el.innerHTML = `
    <section class="offline-cartao">
      ${cenaSVG()}
      <p class="kicker">Sem internet por aqui</p>
      <h2 id="offline-titulo">Você está <em>desconectado</em></h2>
      <p class="offline-texto" id="offline-texto">
        A conexão caiu e o Escala Fácil está esperando ela voltar.
        Sua escala e seus dados estão guardados — nada se perdeu.
      </p>
      <p class="offline-status" data-offline-status aria-live="polite">
        <span class="offline-pulso" aria-hidden="true"></span>
        Esperando a internet voltar…
      </p>
      <button type="button" class="btn btn-dark largo" data-offline-tentar>
        Tentar de novo
      </button>
      <p class="offline-dica">Quando a conexão voltar, a gente recarrega tudo sozinho. 🌴</p>
    </section>`;
  el.querySelector('[data-offline-tentar]')?.addEventListener('click', () => {
    void tentarReconectar();
  });
  return el;
}

async function tentarReconectar(): Promise<void> {
  const status = overlay?.querySelector('[data-offline-status]');
  const btn = overlay?.querySelector<HTMLButtonElement>('[data-offline-tentar]');
  if (btn) { btn.disabled = true; btn.textContent = 'Procurando a conexão…'; }
  // Um ping leve na própria origem: se responder, há rede de verdade
  // (navigator.onLine sozinho às vezes diz "online" sem internet).
  let temRede = navigator.onLine;
  try {
    const controle = new AbortController();
    const relogio = setTimeout(() => controle.abort(), 4_000);
    await fetch(`${location.pathname}?ping=${Date.now()}`, {
      method: 'HEAD', cache: 'no-store', signal: controle.signal,
    });
    clearTimeout(relogio);
    temRede = true;
  } catch {
    temRede = false;
  }
  if (temRede) {
    fecharOverlay(true);
    return;
  }
  if (status) status.innerHTML = '<span class="offline-pulso" aria-hidden="true"></span> Ainda sem internet. Confira o Wi-Fi ou os dados móveis.';
  if (btn) { btn.disabled = false; btn.textContent = 'Tentar de novo'; }
  overlay?.classList.remove('offline-treme');
  // Reinicia a animação de "ainda não" sem forçar reflow visível.
  requestAnimationFrame(() => overlay?.classList.add('offline-treme'));
}

function toastConexaoVoltou() {
  document.querySelector('.offline-toast')?.remove();
  const toast = document.createElement('div');
  toast.className = 'offline-toast';
  toast.setAttribute('role', 'status');
  toast.innerHTML = '<span aria-hidden="true">☀️</span><span><b>A conexão voltou!</b><small>Recarregando seus dados…</small></span>';
  document.body.appendChild(toast);
  requestAnimationFrame(() => toast.classList.add('mostra'));
  setTimeout(() => {
    toast.classList.remove('mostra');
    setTimeout(() => toast.remove(), 450);
  }, 3_400);
}

function fecharOverlay(reconectou: boolean) {
  if (!overlay) return;
  const el = overlay;
  overlay = null;
  el.classList.remove('aberta');
  document.body.classList.remove('offline-travado');
  setTimeout(() => el.remove(), 350);
  focoAnterior?.focus?.({ preventScroll: true });
  focoAnterior = null;
  if (reconectou) {
    toastConexaoVoltou();
    const pontual = aoReconectarPontual;
    aoReconectarPontual = null;
    // Recarrega os dados da tela: callback pontual (ex.: painel admin)
    // ou o global registrado no boot (sessão/escala).
    (pontual ?? aoReconectarGlobal)?.();
  }
}

/**
 * Mostra a experiência de desconectado. `aoReconectar` (opcional) roda
 * quando a internet volta — use para recarregar a tela que falhou.
 */
export function mostrarDesconectado(aoReconectar?: AoReconectar): void {
  if (aoReconectar) aoReconectarPontual = aoReconectar;
  if (overlay) return;
  focoAnterior = document.activeElement as HTMLElement | null;
  overlay = montarOverlay();
  document.body.appendChild(overlay);
  document.body.classList.add('offline-travado');
  requestAnimationFrame(() => overlay?.classList.add('aberta'));
  overlay.querySelector<HTMLButtonElement>('[data-offline-tentar]')?.focus({ preventScroll: true });
}

/**
 * Liga a detecção global: evento offline abre o overlay, evento online
 * fecha e recarrega. Se o app já abrir sem internet, mostra na hora.
 */
export function iniciarOffline(aoReconectar?: AoReconectar): void {
  if (aoReconectar) aoReconectarGlobal = aoReconectar;
  if (iniciado) return;
  iniciado = true;
  window.addEventListener('offline', () => mostrarDesconectado());
  window.addEventListener('online', () => fecharOverlay(true));
  if (!navigator.onLine) mostrarDesconectado();
  console.info('[escala]', VERSAO_OFFLINE);
}
