import { emailEhAdmin } from './admin-check';
// Menu hambúrguer + sidebar profissional do Escala Fácil (v21).
//
// Hambúrguer no topo esquerdo (antes da marca); o Sair migrou para o
// rodapé da sidebar e o topo direito fica só com tema + sininho
// (+ Admin). A sidebar é FLUTUANTE (margem de 12px, cantos de 30px,
// sombra suave, app desfocado atrás), menu leve, cartão do saldo em
// destaque com contador animado e pílula +/−, e fecha tocando fora,
// no ✕, arrastando para a esquerda ou com Esc. Claro e escuro seguem
// o tema do app (variáveis em style.css).
//
// Quem manda nas telas é o main.ts: ele entrega o contexto (quem é a
// pessoa, turma, modelo) e as ações de navegação. Notificações, tema
// e instalação são ligados aqui direto nos módulos deles.

import {
  estadoBanco,
  carregarBanco,
  lancarBanco,
  formatarMinutos,
  formatarMinutosComSinal,
  VERSAO_BANCO,
  lerHoras,
  type MovimentacaoBanco,
} from './banco';
import { abrirNotificacoes, contadorNotificacoes } from './notificacoes';
import { abrirCentralAtualizacoes } from './atualizacoes';
import { toggleTemaHTML, temaAtual } from './tema';
import { podeInstalarApp } from './instalar';

export interface ContextoMenu {
  nome: string;
  email: string;
  turma: string | null;
  modeloNome: string | null;
  souAdmin: boolean;
  temEscala: boolean;
  telaAtual: 'escala' | 'perfil' | 'banco' | 'admin' | 'comunidade' | 'outra';
  acoes: {
    minhaEscala: () => void;
    perfil: () => void;
    banco: () => void;
    exportarFolgas: () => void;
    painelAdmin: () => void;
    /** Chat CLT (silencioso: só admin enxerga por enquanto) */
    comunidade?: () => void;
    sair: () => void;
    /** saldo mudou pelo formulário: a tela aberta pode se redesenhar */
    aoMudarBanco?: () => void;
  };
}

let ctx: ContextoMenu | null = null;
let aberto = false;
let ligado = false;
// Contador do saldo: valor pintado por último e se a próxima pintura
// conta do zero (abertura da sidebar) ou do valor anterior (mudança).
let saldoMostrado: number | null = null;
let contarDoZero = true;
let animacaoSaldo = 0;

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

function iniciais(nome: string): string {
  const partes = nome.trim().split(/\s+/).filter(Boolean);
  if (!partes.length) return '?';
  return ((partes[0][0] ?? '?') + (partes.length > 1 ? partes[partes.length - 1][0] : '')).toUpperCase();
}

const icone = (paths: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

const ICONES = {
  escala: icone('<path d="M4 11.5 12 4l8 7.5"/><path d="M6 10v9h12v-9"/>'),
  perfil: icone('<circle cx="12" cy="8" r="3.6"/><path d="M5 20c1.2-3.4 3.9-5 7-5s5.8 1.6 7 5"/>'),
  banco: icone('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
  sino: icone('<path d="M6 8.5a6 6 0 0 1 12 0c0 6.5 2.7 8.5 2.7 8.5H3.3S6 15 6 8.5"/><path d="M10.3 20.5a1.95 1.95 0 0 0 3.4 0"/>'),
  exportar: icone('<rect x="4" y="5.5" width="16" height="15" rx="2.5"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4M12 13v5M9.8 15.8 12 18l2.2-2.2"/>'),
  instalar: icone('<rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M12 8v6M9.8 11.8 12 14l2.2-2.2M10.5 18h3"/>'),
  ajuda: icone('<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.3 2.4c-.6.25-.9.7-.9 1.4"/><circle cx="12" cy="16.8" r=".4" fill="currentColor"/>'),
  novidades: icone('<path d="M12 3.5 13.8 9 19.5 10.8 13.8 12.6 12 18 10.2 12.6 4.5 10.8 10.2 9Z"/><path d="M18.6 15.8l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8Z"/>'),
  painel: icone('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
  comunidade: icone('<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19.5c.8-2.9 2.9-4.3 5.5-4.3s4.7 1.4 5.5 4.3"/><circle cx="17" cy="9.5" r="2.6"/><path d="M16.2 15.4c2.2.2 3.7 1.5 4.3 4.1"/>'),
  sair: icone('<path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4"/><path d="M10 8l-4 4 4 4M6 12h10"/>'),
  tema: icone('<path d="M20.4 14.2A8.6 8.6 0 0 1 9.8 3.6a.7.7 0 0 0-.9-.9 10.4 10.4 0 1 0 12.4 12.4.7.7 0 0 0-.9-.9Z"/>'),
};

export function hamburguerHTML(): string {
  return `<button type="button" class="hamburguer" id="hamburguer"
    aria-label="Abrir menu" aria-expanded="${aberto}" aria-haspopup="true">
    <span></span><span></span><span></span>
  </button>`;
}

export function definirContextoMenu(novo: ContextoMenu | null) {
  ctx = novo;
  if (!novo) fecharMenu();
  else if (aberto) renderizarSidebar();
}

function rotuloTurma(turma: string | null): string {
  if (!turma) return 'Sem turma definida';
  return turma === 'ADM' ? 'Adm' : `Turma ${turma}`;
}

/** Detalhe do cartão conforme o saldo (mesma regra da prévia v2). */
function detalheSaldo(saldo: number, porDia: number): string {
  if (Math.round(saldo) === 0) {
    return 'Sem saldo ainda · adicione as horas do sistema da empresa';
  }
  const dias = porDia > 0 ? Math.abs(saldo) / porDia : 0;
  const diasTxt = dias.toFixed(1).replace('.', ',').replace(',0', '');
  return saldo < 0
    ? `Saldo negativo · equivale a ${diasTxt} dia(s) a repor`
    : `Equivale a ${diasTxt} dia(s) de banco · 1 dia = ${formatarMinutos(porDia)}`;
}

/** Barra do cartão: cheia por volta de 4,5 dias de banco. */
function pctBarraSaldo(saldo: number, porDia: number): number {
  const dias = porDia > 0 ? Math.abs(saldo) / porDia : 0;
  return Math.min(100, dias * 22);
}

function cartaoSaldoHTML(): string {
  const banco = estadoBanco();
  if (banco.disponivel === false) {
    return `<section class="sidebar-saldo indisponivel" aria-label="Saldo de banco de horas">
      <p class="sidebar-saldo-rotulo">Saldo de banco de horas</p>
      <p class="sidebar-saldo-aviso">O saldo de banco de horas ainda
      está sendo ativado. O resto do app segue normal.</p>
    </section>`;
  }
  if (banco.disponivel === null) {
    return `<section class="sidebar-saldo" aria-label="Saldo de banco de horas" aria-busy="true">
      <p class="sidebar-saldo-rotulo">Saldo de banco de horas</p>
      <p class="sidebar-saldo-numero-linha"><span class="sidebar-saldo-numero carregando">…</span></p>
      <div class="sidebar-saldo-barra"><span style="width:18%"></span></div>
      <p class="sidebar-saldo-detalhe">Carregando seu saldo…</p>
    </section>`;
  }
  const saldo = banco.saldoMinutos;
  const porDia = banco.minutosPorDia;
  // O número nasce no valor de onde a contagem parte (0 na abertura,
  // saldo anterior numa mudança) e o contador anima até o saldo real.
  const inicio = contarDoZero ? 0 : (saldoMostrado ?? saldo);
  return `<section class="sidebar-saldo${inicio < 0 ? ' negativo' : ''}"
      aria-label="Saldo de banco de horas" data-saldo-cartao data-saldo-minutos="${saldo}">
    <button type="button" class="sidebar-saldo-topo" data-menu-acao="banco"
      aria-label="Abrir banco de horas e ver o histórico">
      <span class="sidebar-saldo-rotulo">Saldo de banco de horas</span>
      <span class="sidebar-saldo-numero-linha">
        <span class="sidebar-saldo-numero" data-saldo-numero>${esc(formatarMinutos(inicio))}</span>
        <span class="sidebar-saldo-delta" data-saldo-delta aria-hidden="true"></span>
      </span>
      <span class="sidebar-saldo-barra" aria-hidden="true"><span data-saldo-barra
        style="width:${pctBarraSaldo(inicio, porDia).toFixed(1)}%"></span></span>
      <span class="sidebar-saldo-detalhe" data-saldo-detalhe>${esc(detalheSaldo(inicio, porDia))}</span>
    </button>
    <div class="sidebar-saldo-botoes">
      <button type="button" class="sidebar-saldo-btn principal" data-banco-form="adicionar"
        aria-label="Adicionar horas ao saldo">＋ Adicionar</button>
      <button type="button" class="sidebar-saldo-btn" data-banco-form="atualizar"
        aria-label="Atualizar saldo de banco de horas">↻ Atualizar</button>
    </div>
  </section>`;
}

function itemHTML(
  acao: string,
  iconeSvg: string,
  rotulo: string,
  detalhe = '',
  extra = '',
): string {
  const ativo = ctx?.telaAtual === acao ? ' ativo' : '';
  return `<button type="button" class="sidebar-item${ativo}" data-menu-acao="${acao}" ${extra}>
    <span class="sidebar-item-icone" aria-hidden="true">${iconeSvg}</span>
    <span class="sidebar-item-texto"><strong>${rotulo}</strong>${detalhe ? `<small>${detalhe}</small>` : ''}</span>
    <span class="sidebar-item-seta" aria-hidden="true">›</span>
  </button>`;
}

function sidebarHTML(): string {
  if (!ctx) return '';
  const naoLidas = contadorNotificacoes();
  const subtitulo = [rotuloTurma(ctx.turma), ctx.modeloNome].filter(Boolean).join(' · ');
  return `
  <div class="sidebar-fundo" data-menu-fundo></div>
  <aside class="sidebar" role="dialog" aria-modal="true" aria-label="Menu do Escala Fácil">
    <div class="sidebar-topo">
      <button type="button" class="sidebar-cabeca" data-menu-acao="perfil"
        aria-label="Abrir meu perfil">
        <span class="sidebar-avatar" aria-hidden="true">${esc(iniciais(ctx.nome || ctx.email))}</span>
        <span class="sidebar-id">
          <strong>${esc(ctx.nome || 'Colaborador')}</strong>
          <small>${esc(subtitulo)}</small>
        </span>
        <span class="sidebar-item-seta" aria-hidden="true">›</span>
      </button>
      <button type="button" class="sidebar-fechar" data-menu-fechar aria-label="Fechar menu">✕</button>
    </div>

    ${cartaoSaldoHTML()}

    <p class="sidebar-secao">Menu</p>
    <nav class="sidebar-nav" aria-label="Opções do aplicativo">
      ${itemHTML('escala', ICONES.escala, 'Minha escala', 'Calendário, folgas e marcações')}
      ${itemHTML('perfil', ICONES.perfil, 'Perfil', 'Nome, turma, escala e senha')}
      ${itemHTML('banco', ICONES.banco, 'Banco de horas', 'Saldo e histórico')}
      ${naoLidas === null ? '' : itemHTML('notificacoes', ICONES.sino, 'Notificações',
        naoLidas ? `${naoLidas} não lida${naoLidas > 1 ? 's' : ''}` : 'Banco agendado pela gestão',
        naoLidas ? `data-contador="${naoLidas > 9 ? '9+' : naoLidas}"` : '')}
      ${ctx.temEscala ? itemHTML('exportar', ICONES.exportar, 'Exportar folgas', 'Para o calendário do celular') : ''}
      <div class="sidebar-item sidebar-tema">
        <span class="sidebar-item-icone" aria-hidden="true">${ICONES.tema}</span>
        <span class="sidebar-item-texto"><strong>Tema</strong>
          <small data-tema-rotulo>${temaAtual() === 'escuro' ? 'Modo noturno ligado' : 'Modo claro ligado'}</small></span>
        ${toggleTemaHTML()}
      </div>
      ${podeInstalarApp()
        ? `<button type="button" class="sidebar-item" data-instalar-app>
            <span class="sidebar-item-icone" aria-hidden="true">${ICONES.instalar}</span>
            <span class="sidebar-item-texto"><strong>Instalar app</strong><small>Escala Fácil na tela inicial</small></span>
            <span class="sidebar-item-seta" aria-hidden="true">›</span>
          </button>`
        : ''}
      ${itemHTML('atualizacoes', ICONES.novidades, 'Novidades do app', 'Central de atualizações e histórico')}
      ${itemHTML('ajuda', ICONES.ajuda, 'Ajuda', 'Como funciona o Escala Fácil')}
      ${ctx.souAdmin ? `
        <p class="sidebar-secao">Gestão</p>
        ${itemHTML('admin', ICONES.painel, 'Painel do administrador', 'Turmas, mapa de cobertura e saldos')}
        ${emailEhAdmin(ctx.email) ? itemHTML('comunidade', ICONES.comunidade, 'Chat CLT', 'Prévia privada do administrador') : ''}` : ''}
    </nav>

    <footer class="sidebar-rodape">
      <div class="sidebar-divisor" aria-hidden="true"></div>
      <button type="button" class="sidebar-sair" data-menu-acao="sair">
        <span class="sidebar-item-icone" aria-hidden="true">${ICONES.sair}</span> Sair
      </button>
      <p>Projeto elaborado por Geovane Santos ☕</p>
    </footer>
  </aside>`;
}

function elementoMenu(): HTMLElement {
  let el = document.getElementById('menu-lateral');
  if (!el) {
    el = document.createElement('div');
    el.id = 'menu-lateral';
    el.dataset.versao = VERSAO_BANCO;
    el.className = 'menu-lateral';
    el.hidden = true;
    document.body.appendChild(el);
  }
  return el;
}

/** Fonte por faixa de tamanho + ajuste fino medido: nunca estoura. */
function ajustarNumeroSaldo(numero: HTMLElement) {
  const n = numero.textContent?.length ?? 0;
  numero.dataset.tamanho = n <= 4 ? 'curto' : n <= 8 ? 'medio' : n <= 10 ? 'longo' : 'xl';
  numero.style.fontSize = '';
  let tamanho = parseFloat(getComputedStyle(numero).fontSize);
  while (numero.scrollWidth > numero.clientWidth && tamanho > 24) {
    tamanho -= 1;
    numero.style.fontSize = `${tamanho}px`;
  }
}

/**
 * Contador animado do saldo (prévia v2): ao abrir conta de 0 ao saldo;
 * numa mudança conta do saldo anterior ao novo, com a pílula +/−
 * subindo no canto do cartão. Barra, detalhe e cor acompanham.
 */
function animarSaldo(el: HTMLElement) {
  const cartao = el.querySelector<HTMLElement>('[data-saldo-cartao]');
  const numero = el.querySelector<HTMLElement>('[data-saldo-numero]');
  if (!cartao || !numero) return;
  const alvo = Number(cartao.dataset.saldoMinutos ?? 0);
  const porDia = estadoBanco().minutosPorDia;
  const barra = cartao.querySelector<HTMLElement>('[data-saldo-barra]');
  const detalhe = cartao.querySelector<HTMLElement>('[data-saldo-detalhe]');
  const pilula = cartao.querySelector<HTMLElement>('[data-saldo-delta]');
  const de = contarDoZero ? 0 : (saldoMostrado ?? alvo);
  const delta = contarDoZero ? 0 : alvo - (saldoMostrado ?? alvo);
  contarDoZero = false;
  saldoMostrado = alvo;

  let ultimoTexto = '';
  const pintar = (valor: number) => {
    const texto = formatarMinutos(valor);
    if (texto !== ultimoTexto) {
      ultimoTexto = texto;
      numero.textContent = texto;
      ajustarNumeroSaldo(numero);
    }
    cartao.classList.toggle('negativo', valor < 0);
    if (barra) barra.style.width = `${pctBarraSaldo(valor, porDia).toFixed(1)}%`;
    if (detalhe) detalhe.textContent = detalheSaldo(valor, porDia);
  };

  if (pilula && delta !== 0) {
    pilula.textContent = formatarMinutosComSinal(delta);
    pilula.className = `sidebar-saldo-delta ${delta > 0 ? 'mais' : 'menos'}`;
    void pilula.offsetWidth; // reinicia a animação
    pilula.classList.add('sobe');
  }

  cancelAnimationFrame(animacaoSaldo);
  const reduzir = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduzir || de === alvo) { pintar(alvo); return; }
  const inicio = performance.now();
  const duracao = 950;
  const passo = (agora: number) => {
    const t = Math.min(1, (agora - inicio) / duracao);
    const e = 1 - Math.pow(2, -10 * t); // easeOutExpo: rápido, pousa suave
    pintar(de + (alvo - de) * e);
    if (t < 1) animacaoSaldo = requestAnimationFrame(passo);
    else pintar(alvo);
  };
  pintar(de);
  animacaoSaldo = requestAnimationFrame(passo);
}

function renderizarSidebar() {
  const el = elementoMenu();
  el.innerHTML = sidebarHTML();
  ligarSidebar(el);
  animarSaldo(el);
}

export function abrirMenu() {
  if (!ctx || aberto) return;
  aberto = true;
  contarDoZero = true; // contador parte do zero a cada abertura
  const el = elementoMenu();
  renderizarSidebar();
  el.hidden = false;
  document.body.classList.add('menu-aberto', 'sem-rolagem');
  document.getElementById('hamburguer')?.setAttribute('aria-expanded', 'true');
  document.getElementById('hamburguer')?.setAttribute('aria-label', 'Fechar menu');
  requestAnimationFrame(() => el.classList.add('aberto'));
  el.querySelector<HTMLButtonElement>('.sidebar-fechar')?.focus({ preventScroll: true });
  // Saldo fresco ao abrir (sem travar a animação).
  void carregarBanco().then(() => { if (aberto) renderizarSidebar(); });
}

export function fecharMenu() {
  if (!aberto) return;
  aberto = false;
  cancelAnimationFrame(animacaoSaldo);
  const el = document.getElementById('menu-lateral');
  document.body.classList.remove('menu-aberto', 'sem-rolagem');
  const hamb = document.getElementById('hamburguer');
  hamb?.setAttribute('aria-expanded', 'false');
  hamb?.setAttribute('aria-label', 'Abrir menu');
  if (el) {
    el.classList.remove('aberto');
    window.setTimeout(() => { if (!aberto) el.hidden = true; }, 320);
  }
}

/**
 * Fecha a sidebar e só depois executa (folha/modal/tela nova).
 * Sem isto a folha nascia atrás da sidebar aberta — o menu tem
 * z-index maior que as folhas — e o formulário ficava escondido.
 */
function fecharMenuEDepois(fn: () => void) {
  if (!aberto) { fn(); return; }
  fecharMenu();
  const reduzir = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  window.setTimeout(fn, reduzir ? 0 : 280);
}

function executarAcao(acao: string) {
  if (!ctx) return;
  if (acao === 'ajuda') { abrirAjuda(); return; }
  if (acao === 'atualizacoes') {
    fecharMenuEDepois(() => abrirCentralAtualizacoes());
    return;
  }
  // Espera a sidebar sair antes de trocar a tela (animação limpa).
  fecharMenuEDepois(() => {
    if (!ctx) return;
    switch (acao) {
      case 'escala': ctx.acoes.minhaEscala(); break;
      case 'perfil': ctx.acoes.perfil(); break;
      case 'banco': ctx.acoes.banco(); break;
      case 'exportar': ctx.acoes.exportarFolgas(); break;
      case 'admin': ctx.acoes.painelAdmin(); break;
      case 'comunidade': ctx.acoes.comunidade?.(); break;
      case 'sair': ctx.acoes.sair(); break;
      case 'notificacoes': abrirNotificacoes(); break;
    }
  });
}

function ligarSidebar(el: HTMLElement) {
  el.querySelector('[data-menu-fundo]')?.addEventListener('click', fecharMenu);
  el.querySelector('[data-menu-fechar]')?.addEventListener('click', fecharMenu);
  el.querySelectorAll<HTMLElement>('[data-menu-acao]').forEach((item) =>
    item.addEventListener('click', () => executarAcao(item.dataset.menuAcao ?? '')));
  el.querySelectorAll<HTMLElement>('[data-banco-form]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const modo = btn.dataset.bancoForm === 'atualizar' ? 'atualizar' : 'adicionar';
      abrirFormularioBanco(modo, () => {
        if (aberto) renderizarSidebar();
        ctx?.acoes.aoMudarBanco?.();
      });
    }));
  // Rótulo do tema acompanha a troca sem fechar a sidebar.
  el.querySelector('.sidebar-tema .toggle-tema')?.addEventListener('click', () => {
    window.setTimeout(() => {
      const rotulo = el.querySelector('[data-tema-rotulo]');
      if (rotulo) rotulo.textContent = temaAtual() === 'escuro' ? 'Modo noturno ligado' : 'Modo claro ligado';
    }, 60);
  });
  // Arrastar para a esquerda fecha (gesto padrão de drawer).
  const barra = el.querySelector<HTMLElement>('.sidebar');
  if (barra) {
    let inicioX: number | null = null;
    barra.addEventListener('touchstart', (e) => { inicioX = e.touches[0].clientX; }, { passive: true });
    barra.addEventListener('touchend', (e) => {
      if (inicioX === null) return;
      const delta = e.changedTouches[0].clientX - inicioX;
      inicioX = null;
      if (delta < -64) fecharMenu();
    }, { passive: true });
  }
}

/** Liga o hambúrguer e o Esc uma única vez (delegação: o topo re-renderiza). */
export function iniciarMenu() {
  if (ligado) return;
  ligado = true;
  document.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('#hamburguer')) {
      if (aberto) fecharMenu(); else abrirMenu();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && aberto && !document.querySelector('.folha-fundo')) fecharMenu();
  });
}

// ---------- formulário de horas (adicionar / atualizar) ----------

export function abrirFormularioBanco(
  modo: 'adicionar' | 'atualizar',
  aoSalvar?: () => void,
) {
  // Vindo da sidebar: ela encolhe primeiro, a folha entra depois.
  if (aberto) {
    fecharMenuEDepois(() => abrirFormularioBanco(modo, aoSalvar));
    return;
  }
  document.querySelector('.banco-form-fundo')?.remove();
  const banco = estadoBanco();
  const adicionar = modo === 'adicionar';
  const fundo = document.createElement('div');
  fundo.className = 'folha-fundo banco-form-fundo';
  fundo.innerHTML = `<div class="folha" role="dialog" aria-modal="true"
      aria-label="${adicionar ? 'Adicionar horas ao banco' : 'Atualizar saldo do banco'}">
    <span class="folha-alca" aria-hidden="true"></span>
    <button class="folha-fechar" aria-label="Fechar">✕</button>
    <p class="kicker">Banco de horas</p>
    <h2 class="folha-titulo" style="text-transform:none">${adicionar ? 'Adicionar horas' : 'Atualizar saldo'}</h2>
    <p class="muted">${adicionar
      ? 'Lance as horas do sistema da empresa. Para descontar, use − Descontar ou digite com sinal, tipo -2h30.'
      : 'Digite o saldo certo que o sistema da empresa mostra agora. A diferença entra no histórico como ajuste — nada é apagado.'}</p>
    <p class="banco-form-atual">Saldo atual no app: <strong>${esc(formatarMinutos(banco.saldoMinutos))}</strong>
      · 1 dia de banco = ${esc(formatarMinutos(banco.minutosPorDia))}</p>
    <form class="banco-form" novalidate>
      ${adicionar ? `<div class="banco-segmento" role="group" aria-label="Somar ou descontar">
        <button type="button" data-sinal="1" aria-pressed="true">＋ Adicionar</button>
        <button type="button" class="menos" data-sinal="-1" aria-pressed="false">− Descontar</button>
      </div>` : ''}
      <label><span data-rotulo-horas>${adicionar ? 'Horas para adicionar' : 'Saldo correto'}</span>
        <input type="text" name="horas" inputmode="decimal" autocomplete="off"
          placeholder="Ex.: 40h30" aria-describedby="banco-form-dica" />
      </label>
      <p class="muted banco-form-dica" id="banco-form-dica">Aceita 40, 40h, 40h30, 40:30, 40,5${adicionar ? ' e também -2h30 digitado direto' : ' · saldo negativo: -3h20'}.</p>
      <p class="banco-form-previa" data-previa hidden></p>
      <label>Observação <span class="muted">(opcional)</span>
        <input type="text" name="observacao" maxlength="120" placeholder="Ex.: conferido no sistema da empresa" />
      </label>
      <p class="folha-erro" role="alert" hidden></p>
      <div class="acoes folha-acoes">
        <button type="button" class="btn btn-ghost" data-cancelar>Cancelar</button>
        <button type="submit" class="btn btn-dark" data-salvar>${adicionar ? 'Adicionar ao saldo' : 'Atualizar saldo'}</button>
      </div>
    </form>
  </div>`;
  document.body.appendChild(fundo);
  document.body.classList.add('sem-rolagem');
  requestAnimationFrame(() => fundo.classList.add('aberta'));

  const fechar = () => {
    fundo.classList.remove('aberta');
    document.body.classList.remove('sem-rolagem');
    document.removeEventListener('keydown', aoTeclar);
    window.setTimeout(() => fundo.remove(), 220);
  };
  const aoTeclar = (e: KeyboardEvent) => { if (e.key === 'Escape') fechar(); };
  document.addEventListener('keydown', aoTeclar);
  fundo.addEventListener('click', (e) => { if (e.target === fundo) fechar(); });
  fundo.querySelector('.folha-fechar')?.addEventListener('click', fechar);
  fundo.querySelector('[data-cancelar]')?.addEventListener('click', fechar);

  const form = fundo.querySelector('.banco-form') as HTMLFormElement;
  const campo = form.elements.namedItem('horas') as HTMLInputElement;
  const campoObs = form.elements.namedItem('observacao') as HTMLInputElement;
  const previa = fundo.querySelector('[data-previa]') as HTMLParagraphElement;
  const erroEl = fundo.querySelector('.folha-erro') as HTMLParagraphElement;
  const btnSalvar = fundo.querySelector('[data-salvar]') as HTMLButtonElement;

  const mostrarErro = (msg: string) => { erroEl.textContent = msg; erroEl.hidden = !msg; };
  // Segmento ＋/− (só no adicionar): o sinal vira escolha visual.
  // Digitar -2h30 direto também funciona e sincroniza o segmento.
  let sinal = 1;
  const rotuloHoras = fundo.querySelector('[data-rotulo-horas]');
  const botoesSinal = [...fundo.querySelectorAll<HTMLButtonElement>('[data-sinal]')];
  const aplicarSinal = (novo: number) => {
    sinal = novo;
    botoesSinal.forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.sinal) === sinal)));
    if (rotuloHoras) rotuloHoras.textContent = sinal < 0 ? 'Horas para descontar' : 'Horas para adicionar';
    if (adicionar) btnSalvar.textContent = sinal < 0 ? 'Descontar do saldo' : 'Adicionar ao saldo';
  };
  botoesSinal.forEach((b) => b.addEventListener('click', () => {
    aplicarSinal(Number(b.dataset.sinal));
    atualizarPrevia();
    campo.focus({ preventScroll: true });
  }));
  /** Delta efetivo do adicionar (com sinal) ou null se inválido/zero. */
  const deltaDigitado = (): number | null => {
    const minutos = lerHoras(campo.value);
    if (minutos === null || minutos === 0) return null;
    return minutos < 0 ? minutos : sinal * minutos;
  };
  const atualizarPrevia = () => {
    const minutos = lerHoras(campo.value);
    if (adicionar && minutos !== null && minutos < 0 && sinal > 0) aplicarSinal(-1);
    const delta = adicionar ? deltaDigitado() : null;
    if (adicionar ? delta === null : minutos === null) { previa.hidden = true; return; }
    const novoSaldo = adicionar ? banco.saldoMinutos + (delta ?? 0) : (minutos ?? 0);
    previa.hidden = false;
    previa.innerHTML = `Novo saldo: <strong>${esc(formatarMinutos(novoSaldo))}</strong>${
      novoSaldo < 0 ? ' · <span class="banco-form-negativo">negativo (só aviso, não bloqueia)</span>' : ''}`;
  };
  campo.addEventListener('input', atualizarPrevia);
  window.setTimeout(() => campo.focus({ preventScroll: true }), 320);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const minutos = lerHoras(campo.value);
    if (minutos === null) return mostrarErro('Não entendi as horas. Use algo como 40h30.');
    const delta = adicionar ? deltaDigitado() : null;
    if (adicionar && delta === null) return mostrarErro('Digite um valor diferente de zero.');
    btnSalvar.disabled = true;
    btnSalvar.textContent = 'Salvando…';
    // A RPC "adicionar" só aceita valor positivo; desconto entra pelo
    // "atualizar" com o saldo alvo (sem migração nova) e vira ajuste
    // no extrato, com descrição própria se não houver observação.
    const desconto = adicionar && (delta ?? 0) < 0;
    const erro = desconto
      ? await lancarBanco('atualizar', banco.saldoMinutos + (delta ?? 0),
          campoObs.value.trim() || 'Horas descontadas do saldo')
      : await lancarBanco(modo, adicionar ? (delta ?? 0) : minutos, campoObs.value);
    if (erro) {
      btnSalvar.disabled = false;
      btnSalvar.textContent = adicionar
        ? (sinal < 0 ? 'Descontar do saldo' : 'Adicionar ao saldo')
        : 'Atualizar saldo';
      return mostrarErro(erro);
    }
    fechar();
    aoSalvar?.();
  });
}

// ---------- extrato (reusado na tela Banco de horas) ----------

const ROTULO_TIPO: Record<MovimentacaoBanco['tipo'], { icone: string; nome: string }> = {
  lancamento: { icone: '＋', nome: 'Lançamento' },
  consumo: { icone: '⏱️', nome: 'Banco tirado' },
  ajuste: { icone: '↕', nome: 'Ajuste' },
  estorno: { icone: '↩', nome: 'Estorno' },
};

function dataMovimentacao(m: MovimentacaoBanco): string {
  const ref = m.data_referencia
    ? new Date(`${m.data_referencia}T12:00:00`).toLocaleDateString('pt-BR', {
        weekday: 'short', day: '2-digit', month: 'short',
      }).replace('.', '')
    : '';
  const lancada = new Date(m.criado_em).toLocaleDateString('pt-BR', {
    day: '2-digit', month: '2-digit',
  });
  return ref ? `banco de ${ref} · lançado em ${lancada}` : `lançado em ${lancada}`;
}

export function extratoBancoHTML(): string {
  const banco = estadoBanco();
  if (banco.disponivel === false) {
    return `<p class="alerta">O saldo de banco de horas ainda está
      sendo ativado. Tente de novo mais tarde.</p>`;
  }
  if (banco.disponivel === null) {
    return '<p class="admin-abrindo"><span class="admin-spinner" aria-hidden="true"></span> Carregando o histórico…</p>';
  }
  if (!banco.movimentacoes.length) {
    return `<div class="banco-vazio">
      <p><strong>Nenhuma movimentação ainda</strong></p>
      <p class="muted">Toque em “Adicionar horas” e lance o saldo que o sistema
      da empresa mostra. Depois, cada banco tirado desconta sozinho.</p>
    </div>`;
  }
  // Saldo depois de cada lançamento, andando do mais novo para trás.
  let saldoDepois = banco.saldoMinutos;
  const itens = banco.movimentacoes.map((m) => {
    const depois = saldoDepois;
    saldoDepois -= m.minutos;
    const tipo = ROTULO_TIPO[m.tipo];
    return `<article class="banco-mov ${m.minutos >= 0 ? 'entrada' : 'saida'}">
      <span class="banco-mov-icone" aria-hidden="true">${tipo.icone}</span>
      <div class="banco-mov-texto">
        <strong>${esc(m.descricao || tipo.nome)}</strong>
        <small>${esc(tipo.nome)} · ${esc(dataMovimentacao(m))}${
          m.origem === 'admin' ? ' · pela gestão' : ''}</small>
      </div>
      <div class="banco-mov-valores">
        <strong>${esc(formatarMinutosComSinal(m.minutos))}</strong>
        <small>saldo ${esc(formatarMinutos(depois))}</small>
      </div>
    </article>`;
  }).join('');
  const truncado = banco.totalMovimentacoes > banco.movimentacoes.length
    ? `<p class="muted banco-extrato-nota">Mostrando as ${banco.movimentacoes.length} movimentações mais recentes de ${banco.totalMovimentacoes}.</p>`
    : '';
  return `<div class="banco-extrato">${itens}</div>${truncado}`;
}

// ---------- ajuda ----------

function abrirAjuda() {
  if (aberto) { fecharMenuEDepois(abrirAjuda); return; }
  document.querySelector('.ajuda-fundo')?.remove();
  const fundo = document.createElement('div');
  fundo.className = 'folha-fundo ajuda-fundo';
  fundo.innerHTML = `<div class="folha" role="dialog" aria-modal="true" aria-label="Ajuda">
    <span class="folha-alca" aria-hidden="true"></span>
    <button class="folha-fechar" aria-label="Fechar">✕</button>
    <p class="kicker">Ajuda</p>
    <h2 class="folha-titulo" style="text-transform:none">Como funciona</h2>
    <ul class="ajuda-lista">
      <li><strong>Sua escala</strong><span>O calendário calcula trabalho e folga pelo modelo e pela etapa que você configurou. Toque num dia para marcar banco de horas ou um evento.</span></li>
      <li><strong>Saldo de banco</strong><span>Adicione as horas que você tem no sistema da empresa. Ao tirar banco — marcado por você ou agendado pela gestão — o app desconta sozinho; se cancelar, as horas voltam. Saldo negativo só avisa, não bloqueia.</span></li>
      <li><strong>Sininho</strong><span>Quando a gestão agenda um banco para você, chega notificação aqui e você pode curtir para confirmar que viu.</span></li>
      <li><strong>Exportar folgas</strong><span>Gera as folgas dos próximos 6 meses para o calendário do celular (Google Agenda, iPhone e outros).</span></li>
      <li><strong>Novidades do app</strong><span>Quando uma versão nova chega, o sininho avisa uma vez. Tocando no aviso — ou em “Novidades do app” aqui no menu — você vê a linha do tempo de tudo que já mudou.</span></li>
      <li><strong>Tema</strong><span>O botão sol/lua no topo e aqui no menu alterna claro e modo noturno. A escolha fica salva no aparelho.</span></li>
    </ul>
    <button class="btn btn-dark detalhe-fechar-btn" type="button" data-fechar>Entendi</button>
  </div>`;
  document.body.appendChild(fundo);
  document.body.classList.add('sem-rolagem');
  requestAnimationFrame(() => fundo.classList.add('aberta'));
  fundo.querySelector<HTMLButtonElement>('[data-fechar]')?.focus({ preventScroll: true });
  const fechar = () => {
    fundo.classList.remove('aberta');
    document.body.classList.remove('sem-rolagem');
    document.removeEventListener('keydown', aoTeclar);
    window.setTimeout(() => fundo.remove(), 220);
  };
  const aoTeclar = (e: KeyboardEvent) => { if (e.key === 'Escape') fechar(); };
  document.addEventListener('keydown', aoTeclar);
  fundo.addEventListener('click', (e) => { if (e.target === fundo) fechar(); });
  fundo.querySelector('.folha-fechar')?.addEventListener('click', fechar);
  fundo.querySelector('[data-fechar]')?.addEventListener('click', fechar);
}

