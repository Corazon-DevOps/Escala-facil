// Convite de instalação do Escala Fácil como aplicativo (PWA).
//
// Regras de exibição do pop-up:
// - Aparece na home (login/cadastro) ou na tela principal, ~2,5s depois
//   que a tela abre — inclusive na primeira visita — e no máximo uma vez
//   por sessão.
// - Android/Chrome: usa o beforeinstallprompt (botão "Instalar aplicativo").
//   Se o prompt do navegador ainda não chegou, mostra mesmo assim com as
//   instruções genéricas (menu ⋮ → Instalar aplicativo).
// - iOS/Safari: mostra as instruções Compartilhar → Adicionar à Tela de Início.
// - Se a pessoa tocar em "Agora não" (ou fechar), o pop-up só volta depois
//   de 7 dias (timestamp em localStorage).
// - Se o app já estiver instalado/aberto em modo standalone, o pop-up nunca
//   aparece e a opção permanente de instalar some.
// - A opção permanente é uma aba discreta saindo da lateral direita da tela
//   ("Instalar app", vertical, com deslize de entrada), além do botão
//   discreto na tela principal. Tocar abre a instalação ou as instruções.

interface EventoInstalacao extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const CHAVE_DISPENSADO = 'escala-facil:instalar-dispensado-em';
const CHAVE_INSTALADO = 'escala-facil:instalado';
const DIAS_ATE_VOLTAR = 7;
const ATRASO_MS = 2500;

let promptGuardado: EventoInstalacao | null = null;
let agendado = false;
let mostradoNaSessao = false;
let tentativas = 0;
let inicializado = false;

function armazenamento(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function estaStandalone(): boolean {
  const modos = ['standalone', 'fullscreen', 'minimal-ui'];
  if (modos.some((m) => window.matchMedia(`(display-mode: ${m})`).matches)) return true;
  const nav = navigator as Navigator & { standalone?: boolean };
  if (nav.standalone) return true; // iOS instalado na tela de início
  if (document.referrer.startsWith('android-app://')) return true;
  return false;
}

/** Para a sidebar esconder "Instalar app" quando já é aplicativo. */
export function podeInstalarApp(): boolean {
  return !jaInstalado();
}

function jaInstalado(): boolean {
  if (estaStandalone()) return true;
  return armazenamento()?.getItem(CHAVE_INSTALADO) === '1';
}

function ehIOS(): boolean {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  // iPad recente se apresenta como Mac com toque
  return navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
}

function dispensadoRecentemente(): boolean {
  const bruto = armazenamento()?.getItem(CHAVE_DISPENSADO);
  if (!bruto) return false;
  const quando = Number(bruto);
  if (!Number.isFinite(quando)) return false;
  return Date.now() - quando < DIAS_ATE_VOLTAR * 24 * 60 * 60 * 1000;
}

function marcarDispensado() {
  armazenamento()?.setItem(CHAVE_DISPENSADO, String(Date.now()));
}

function marcarInstalado() {
  armazenamento()?.setItem(CHAVE_INSTALADO, '1');
  document.documentElement.classList.add('app-instalado');
  document.querySelector('.aba-instalar')?.remove();
  fecharPopup();
}

function podeMostrarPopup(): boolean {
  return !jaInstalado() && !dispensadoRecentemente() && !mostradoNaSessao;
}

function telaApropriada(): boolean {
  // home (login/cadastro) ou tela principal, sem outro cartão aberto
  if (document.querySelector('.folha-fundo')) return false;
  return Boolean(document.querySelector('.auth-grid, .resultado'));
}

function tentarMostrar() {
  if (!podeMostrarPopup()) return;
  if (!telaApropriada() || document.hidden) {
    // espera a pessoa chegar numa tela boa (home ou tela principal);
    // sem prompt do navegador o pop-up mostra as instruções genéricas
    if (++tentativas <= 40) window.setTimeout(tentarMostrar, 2000);
    return;
  }
  mostrarPopup(false);
}

/** Chamar ao abrir a home ou a tela principal. Agenda o pop-up uma vez. */
export function agendarConviteInstalacao() {
  if (agendado || !podeMostrarPopup()) return;
  agendado = true;
  window.setTimeout(tentarMostrar, ATRASO_MS);
}

const ICONE_COMPARTILHAR = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V4"/><path d="M7.5 8 12 3.5 16.5 8"/><path d="M5 12v7a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19v-7"/></svg>`;

function passosIOS(): string {
  return `<ol class="instalar-passos">
    <li><span class="instalar-passo-num">1</span><span>Toque em <strong>Compartilhar</strong> <span class="instalar-compartilhar">${ICONE_COMPARTILHAR}</span> na barra do Safari</span></li>
    <li><span class="instalar-passo-num">2</span><span>Escolha <strong>Adicionar à Tela de Início</strong></span></li>
    <li><span class="instalar-passo-num">3</span><span>Toque em <strong>Adicionar</strong> — pronto, vira aplicativo</span></li>
  </ol>`;
}

function passosGenericos(): string {
  return `<ol class="instalar-passos">
    <li><span class="instalar-passo-num">1</span><span>Toque no <strong>menu ⋮</strong> do Chrome, no canto da tela</span></li>
    <li><span class="instalar-passo-num">2</span><span>Toque em <strong>Instalar aplicativo</strong> (ou <strong>Adicionar à tela inicial</strong>)</span></li>
    <li><span class="instalar-passo-num">3</span><span>Confirme em <strong>Instalar</strong> — pronto, vira aplicativo</span></li>
  </ol>`;
}

function beneficios(): string {
  return `<ul class="instalar-beneficios">
    <li>☀️ Abre em tela cheia, como aplicativo</li>
    <li>🌴 Seu calendário de folgas a um toque</li>
    <li>📅 Sem procurar o link toda vez</li>
  </ul>`;
}

function fecharPopup() {
  const fundo = document.querySelector('.instalar-fundo');
  if (!fundo) return;
  fundo.classList.remove('aberta');
  window.setTimeout(() => fundo.remove(), 240);
}

async function instalarComPrompt(): Promise<void> {
  const evento = promptGuardado;
  if (!evento) return;
  promptGuardado = null; // o evento só pode ser usado uma vez
  fecharPopup();
  try {
    await evento.prompt();
    const escolha = await evento.userChoice;
    if (escolha.outcome === 'accepted') {
      marcarInstalado();
    } else {
      marcarDispensado();
    }
  } catch {
    // navegador recusou abrir o prompt: a aba lateral continua disponível
  }
}

/**
 * Abre o pop-up de instalação.
 * `manual = true` quando veio do botão permanente: ignora o "agora não"
 * anterior e, sem prompt do navegador, mostra as instruções.
 */
export function mostrarPopup(manual: boolean) {
  if (jaInstalado()) return;
  if (!manual && !podeMostrarPopup()) return;
  if (document.querySelector('.instalar-fundo')) return;
  mostradoNaSessao = true;

  const ios = ehIOS() && !promptGuardado;
  const comPrompt = promptGuardado !== null;

  const fundo = document.createElement('div');
  fundo.className = 'instalar-fundo';
  fundo.innerHTML = `<div class="instalar-cartao" role="dialog" aria-modal="true" aria-labelledby="instalar-titulo">
    <span class="folha-alca" aria-hidden="true"></span>
    <button class="folha-fechar instalar-fechar" aria-label="Fechar">✕</button>
    <div class="instalar-topo">
      <img class="instalar-icone" src="/icons/icon-192.png" alt="" width="72" height="72" />
      <div>
        <p class="kicker instalar-kicker">Escala Fácil no seu celular</p>
        <h2 id="instalar-titulo">Leve sua <em>folga</em> no bolso</h2>
      </div>
    </div>
    <p class="instalar-frase">Se planeje para o que mais importa: <strong>sua folga.</strong></p>
    ${beneficios()}
    ${comPrompt ? '' : ios ? passosIOS() : passosGenericos()}
    <div class="acoes instalar-acoes">
      <button type="button" class="btn btn-ghost" data-instalar-agora-nao>Agora não</button>
      <button type="button" class="btn btn-dark" data-instalar-confirmar>${
        comPrompt ? 'Instalar aplicativo' : 'Entendi'
      }</button>
    </div>
  </div>`;
  document.body.appendChild(fundo);
  requestAnimationFrame(() => fundo.classList.add('aberta'));

  const dispensar = () => {
    if (!manual) marcarDispensado();
    fecharPopup();
  };

  fundo.addEventListener('click', (e) => {
    if (e.target === fundo) dispensar();
  });
  fundo.querySelector('.instalar-fechar')?.addEventListener('click', dispensar);
  fundo.querySelector('[data-instalar-agora-nao]')?.addEventListener('click', dispensar);
  fundo.querySelector('[data-instalar-confirmar]')?.addEventListener('click', () => {
    if (comPrompt) void instalarComPrompt();
    else {
      // leu as instruções: não fica repetindo o pop-up automático
      marcarDispensado();
      fecharPopup();
    }
  });

  const aoTeclar = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      document.removeEventListener('keydown', aoTeclar);
      dispensar();
    }
  };
  document.addEventListener('keydown', aoTeclar);

  fundo.querySelector<HTMLButtonElement>('[data-instalar-confirmar]')?.focus({ preventScroll: true });
}

const SOL_ABA = `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="4.2" fill="currentColor"/><g stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 2.5v2.4M12 19.1v2.4M2.5 12h2.4M19.1 12h2.4M5 5l1.7 1.7M17.3 17.3L19 19M19 5l-1.7 1.7M6.7 17.3L5 19"/></g></svg>`;

/**
 * Opção permanente: aba vertical discreta saindo da lateral direita,
 * com deslize de entrada e leve balanço. Some quando instalado.
 */
function criarAbaLateral() {
  if (jaInstalado() || document.querySelector('.aba-instalar')) return;
  const aba = document.createElement('button');
  aba.type = 'button';
  aba.className = 'aba-instalar';
  aba.dataset.instalarApp = '';
  aba.setAttribute('aria-label', 'Instalar o Escala Fácil como aplicativo');
  aba.innerHTML = `<span class="aba-instalar-sol">${SOL_ABA}</span><span class="aba-instalar-texto">Instalar app</span>`;
  document.body.appendChild(aba);
}

/** Liga os ouvintes globais. Chamar uma vez, no boot. */
export function iniciarConviteInstalacao() {
  if (inicializado) return;
  inicializado = true;

  if (jaInstalado()) document.documentElement.classList.add('app-instalado');
  else criarAbaLateral();

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    promptGuardado = e as EventoInstalacao;
    // se o convite já estava agendado e esperando o prompt, tenta de novo já
    if (agendado && podeMostrarPopup() && tentativas > 0) {
      tentativas = 0;
      window.setTimeout(tentarMostrar, 1500);
    }
  });

  window.addEventListener('appinstalled', () => marcarInstalado());

  // opção permanente (aba lateral / tela principal), via delegação porque
  // as telas são re-renderizadas
  document.addEventListener('click', (e) => {
    const alvo = (e.target as HTMLElement).closest('[data-instalar-app]');
    if (!alvo) return;
    e.preventDefault();
    if (promptGuardado) void instalarComPrompt();
    else mostrarPopup(true);
  });
}
