// Sininho de notificações do colaborador.
//
// Quando a gestão agenda um banco de horas (marcação origem='admin'),
// um trigger no banco cria a notificação (migração
// 20261218070000_notificacoes.sql). Aqui a gente só lê, marca como
// lida ao abrir o modal e deixa curtir com coração.
//
// Degradação graciosa: se a migração ainda não foi rodada, a tabela
// não existe e o sininho simplesmente não aparece — nenhuma tela dos
// colaboradores muda. Depois da migração, ele surge no topo direito.
//
// Atualização sem custo: busca ao entrar, ao voltar o foco para a aba
// e a cada 60s com a aba visível. Push web fica para uma fase 2.
//
// Contagem da folga (v24): quando a folga chega, nasce também um item
// "🌴 Sua folga chegou!" aqui. Quem detecta a virada é o aparelho
// (contagem.ts); o item é gravado no banco pela RPC
// registrar_folga_chegou (migração 20261219180000) e, enquanto ela não
// for rodada, fica guardado só neste aparelho — o sininho funciona do
// mesmo jeito, sem prometer push com o app fechado.

import { supabase } from './supabase';
import { consultar, ehMigracaoFaltando } from './consultar';
import type { Session } from '@supabase/supabase-js';
import { AVISO_NOVIDADES, VERSAO_ATUAL, abrirCentralAtualizacoes } from './atualizacoes';

const VERSAO = 'sininho-v32-novidades';

interface Notificacao {
  id: string;
  tipo: 'banco_agendado' | 'banco_cancelado' | 'folga_chegou' | 'feriado_semana' | 'novidades_app';
  titulo: string;
  corpo: string;
  data_evento: string | null;
  lida: boolean;
  curtida: boolean;
  criado_em: string;
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

// Sino de traço fino e respiro generoso (geometria clássica de sino:
// cúpula, saia aberta e badalo), no mesmo peso visual de Admin/Sair.
const SINO = `<svg class="sino-icone" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8.5a6 6 0 0 1 12 0c0 6.5 2.7 8.5 2.7 8.5H3.3S6 15 6 8.5"/><path d="M10.3 20.5a1.95 1.95 0 0 0 3.4 0"/></svg>`;

const CORACAO = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.7C6.4 16.9 3 13.6 3 9.9 3 7.2 5 5 7.6 5c1.7 0 3.3.9 4.4 2.4C13.1 5.9 14.7 5 16.4 5 19 5 21 7.2 21 9.9c0 3.7-3.4 7-9 10.8Z"/></svg>`;

let usuarioId: string | null = null;
let lista: Notificacao[] = [];
let listaServidor: Notificacao[] = [];
// Itens "folga chegou" ainda só neste aparelho (migração v24 não rodada
// ou RPC ainda não confirmada). Somem daqui quando o servidor devolve
// o mesmo item (mesmo tipo + data do bloco).
let listaLocal: Notificacao[] = [];

const chaveLocais = (id: string) => `escala-facil:notif-locais:${id}`;
// IDs que o usuário limpou da caixa. Enquanto a migração v26 não roda
// (sem a RPC de apagar), o item some daqui e não volta na próxima busca.
const chaveLimpas = (id: string) => `escala-facil:notif-limpas:${id}`;
let idsLimpos = new Set<string>();

function carregarLimpas() {
  idsLimpos = new Set();
  if (!usuarioId) return;
  try {
    const bruto = localStorage.getItem(chaveLimpas(usuarioId));
    const parsed = bruto ? (JSON.parse(bruto) as string[]) : [];
    if (Array.isArray(parsed)) idsLimpos = new Set(parsed.filter((x) => typeof x === 'string'));
  } catch { /* sem storage: limpar vale só para os itens locais */ }
}

function salvarLimpas() {
  if (!usuarioId) return;
  try {
    localStorage.setItem(chaveLimpas(usuarioId), JSON.stringify([...idsLimpos].slice(-300)));
  } catch { /* idem */ }
}

function carregarLocais() {
  listaLocal = [];
  if (!usuarioId) return;
  try {
    const bruto = localStorage.getItem(chaveLocais(usuarioId));
    const parsed = bruto ? (JSON.parse(bruto) as Notificacao[]) : [];
    if (Array.isArray(parsed)) {
      listaLocal = parsed.filter((n) => n && (n.tipo === 'folga_chegou' || n.tipo === 'feriado_semana' || n.tipo === 'novidades_app') && typeof n.id === 'string');
    }
  } catch { /* aparelho sem storage: sininho segue só com o servidor */ }
}

function salvarLocais() {
  if (!usuarioId) return;
  try {
    localStorage.setItem(chaveLocais(usuarioId), JSON.stringify(listaLocal));
  } catch { /* idem */ }
}

function mesclar() {
  const chaveDedupe = (n: Notificacao) =>
    n.tipo === 'novidades_app' ? `${n.tipo}:${n.titulo}` : `${n.tipo}:${n.data_evento}`;
  const noServidor = new Set(
    listaServidor
      .filter((n) => n.tipo === 'folga_chegou' || n.tipo === 'feriado_semana' || n.tipo === 'novidades_app')
      .map(chaveDedupe),
  );
  const locaisVivos = listaLocal.filter(
    (n) => !noServidor.has(chaveDedupe(n)) && !idsLimpos.has(n.id),
  );
  if (locaisVivos.length !== listaLocal.length) {
    listaLocal = locaisVivos;
    salvarLocais();
  }
  lista = [...listaLocal, ...listaServidor.filter((n) => !idsLimpos.has(n.id))].sort(
    (a, b) => new Date(b.criado_em).getTime() - new Date(a.criado_em).getTime(),
  );
}
// null = ainda não sabemos (sino escondido); false = migração faltando
// (sino escondido); true = tabela existe (sino visível).
let disponivel: boolean | null = null;
let naoLidasAntes = 0;
let buscando = false;
let relogio: ReturnType<typeof setInterval> | null = null;
let ouvintesLigados = false;

const naoLidas = () => lista.filter((n) => !n.lida).length;

export function sininhoHTML(): string {
  const total = naoLidas();
  return `<button type="button" class="sininho${total ? ' balancando' : ''}" id="sininho" data-versao="${VERSAO}"
    aria-label="Notificações${total ? `, ${total} não lida${total > 1 ? 's' : ''}` : ''}"
    ${disponivel ? '' : 'hidden'}>
    ${SINO}
    <span class="sino-badge" ${total ? '' : 'hidden'}>${total > 9 ? '9+' : total}</span>
  </button>`;
}

export function ligarSininho() {
  document.getElementById('sininho')?.addEventListener('click', () => abrirNotificacoes());
}

/** Não lidas para o contador da sidebar (null = sininho indisponível). */
export function contadorNotificacoes(): number | null {
  return disponivel ? naoLidas() : null;
}

// Atualiza o sino já renderizado (badge + balanço contínuo enquanto
// houver notificação não visualizada; para ao ler — v29).
function atualizarSino() {
  const sino = document.getElementById('sininho') as HTMLButtonElement | null;
  if (!sino) return;
  sino.hidden = !disponivel;
  const total = naoLidas();
  const badge = sino.querySelector('.sino-badge') as HTMLSpanElement | null;
  if (badge) {
    const mudou = badge.textContent !== String(total > 9 ? '9+' : total);
    badge.hidden = total === 0;
    badge.textContent = total > 9 ? '9+' : String(total);
    if (mudou && total > 0) {
      badge.classList.remove('pop');
      void badge.offsetWidth; // reinicia a animação
      badge.classList.add('pop');
    }
  }
  sino.setAttribute(
    'aria-label',
    `Notificações${total ? `, ${total} não lida${total > 1 ? 's' : ''}` : ''}`,
  );
  sino.classList.toggle('balancando', total > 0);
}

async function buscar() {
  if (!supabase || !usuarioId || buscando) return;
  buscando = true;
  try {
    const { data, error } = await consultar<Notificacao[]>(
      (signal) => supabase!
        .from('notificacoes')
        .select('id, tipo, titulo, corpo, data_evento, lida, curtida, criado_em')
        .eq('user_id', usuarioId as string)
        .order('criado_em', { ascending: false })
        .limit(50)
        .retry(false)
        .abortSignal(signal),
      8_000,
      'notificacoes',
    );
    if (error) {
      if (ehMigracaoFaltando(error)) {
        // Sem a tabela, o sino só aparece se houver item local da folga.
        listaServidor = [];
        mesclar();
        disponivel = listaLocal.length > 0;
        atualizarSino();
      }
      // Outro erro (rede/timeout): mantém o estado e tenta no próximo foco.
      return;
    }
    disponivel = true;
    listaServidor = data ?? [];
    mesclar();
    naoLidasAntes = naoLidas();
    atualizarSino();
  } finally {
    buscando = false;
  }
}

export function iniciarNotificacoes(session: Session): Promise<void> {
  const mesmoUsuario = usuarioId === session.user.id;
  usuarioId = session.user.id;
  if (!mesmoUsuario) {
    lista = [];
    listaServidor = [];
    carregarLimpas();
    carregarLocais();
    mesclar();
    disponivel = listaLocal.length > 0 ? true : null;
    naoLidasAntes = 0;
  }
  if (!ouvintesLigados) {
    ouvintesLigados = true;
    window.addEventListener('focus', () => { void buscar(); });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void buscar();
    });
  }
  if (!relogio) {
    relogio = setInterval(() => {
      if (document.visibilityState === 'visible') void buscar();
    }, 60_000);
  }
  return buscar();
}

export function pararNotificacoes() {
  usuarioId = null;
  lista = [];
  listaServidor = [];
  listaLocal = [];
  idsLimpos = new Set();
  disponivel = null;
  naoLidasAntes = 0;
  if (relogio) { clearInterval(relogio); relogio = null; }
  document.querySelector('.notif-fundo')?.remove();
}

/**
 * A folga chegou (contagem v24): cria o item no sininho, uma vez por
 * bloco. Nasce local na hora (sino balança já) e tenta gravar no banco
 * pela RPC; se a migração ainda não foi rodada, fica só no aparelho.
 */
export async function notificarFolgaChegou(dados: { mensagem: string; blocoInicioIso: string }) {
  if (!usuarioId) return;
  const idLocal = `local:folga:${dados.blocoInicioIso}`;
  const jaExiste =
    listaLocal.some((n) => n.id === idLocal) ||
    listaServidor.some((n) => n.tipo === 'folga_chegou' && n.data_evento === dados.blocoInicioIso);
  if (!jaExiste) {
    listaLocal = [
      {
        id: idLocal,
        tipo: 'folga_chegou',
        titulo: '🌴 Sua folga chegou!',
        corpo: dados.mensagem,
        data_evento: dados.blocoInicioIso,
        lida: false,
        curtida: false,
        criado_em: new Date().toISOString(),
      },
      ...listaLocal,
    ];
    salvarLocais();
    mesclar();
    disponivel = true;
    naoLidasAntes = naoLidas();
    atualizarSino();
  }
  if (!supabase) return;
  const { error } = await consultar(
    (signal) => supabase!
      .rpc('registrar_folga_chegou', {
        p_corpo: dados.mensagem,
        p_data_evento: dados.blocoInicioIso,
      })
      .retry(false)
      .abortSignal(signal),
    8_000,
    'registrar_folga_chegou',
  );
  if (!error) void buscar(); // servidor devolve o item e o local sai de cena
  // Com erro (migração faltando/rede), o item local já está no sininho.
}


/**
 * Feriado na semana (v26): aviso no sininho, uma vez por feriado, para
 * a pessoa se programar. Nasce local na hora e tenta gravar no banco
 * pela RPC registrar_feriado_semana; sem a migração, fica no aparelho.
 *
 * Push honesto: com o app fechado não há como avisar hoje (exige
 * servidor com chaves VAPID — fase 2). Se a pessoa já tiver dado
 * permissão de notificação ao navegador, mostramos também a
 * notificação do sistema ao abrir o app na semana do feriado.
 */
export async function notificarFeriadoSemana(dados: {
  titulo: string; corpo: string; dataIso: string;
}) {
  if (!usuarioId) return;
  const idLocal = `local:feriado:${dados.dataIso}`;
  const jaExiste =
    idsLimpos.has(idLocal) ||
    listaLocal.some((n) => n.id === idLocal) ||
    listaServidor.some((n) => n.tipo === 'feriado_semana' && n.data_evento === dados.dataIso);
  if (!jaExiste) {
    listaLocal = [
      {
        id: idLocal,
        tipo: 'feriado_semana',
        titulo: dados.titulo,
        corpo: dados.corpo,
        data_evento: dados.dataIso,
        lida: false,
        curtida: false,
        criado_em: new Date().toISOString(),
      },
      ...listaLocal,
    ];
    salvarLocais();
    mesclar();
    disponivel = true;
    naoLidasAntes = naoLidas();
    atualizarSino();
    mostrarNotificacaoSistema(dados.titulo, dados.corpo);
  }
  if (!supabase) return;
  const { error } = await consultar(
    (signal) => supabase!
      .rpc('registrar_feriado_semana', {
        p_titulo: dados.titulo,
        p_corpo: dados.corpo,
        p_data_evento: dados.dataIso,
      })
      .retry(false)
      .abortSignal(signal),
    8_000,
    'registrar_feriado_semana',
  );
  if (!error) void buscar();
}

// Notificação do sistema só com permissão já concedida — nunca pedimos
// permissão do nada. Sem permissão, o sininho é o aviso.
function mostrarNotificacaoSistema(titulo: string, corpo: string) {
  try {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    if ('serviceWorker' in navigator) {
      void navigator.serviceWorker.ready.then((reg) =>
        reg.showNotification(titulo, { body: corpo, icon: '/icons/icon-192.png', tag: 'feriado-semana' }),
      );
    } else {
      new Notification(titulo, { body: corpo });
    }
  } catch { /* navegador sem suporte: sininho basta */ }
}

/**
 * Novidades do app (v32): aviso para TODOS os usuários quando uma
 * versão nova entra, uma única vez por versão. Nasce local na hora
 * (sininho balança já na primeira abertura após a atualização) e
 * grava no banco pela RPC registrar_novidades_app, que registra a
 * versão como "já avisada" — limpar a caixa não faz o aviso voltar.
 * Sem a migração v32, a marca fica neste aparelho e o aviso também
 * não se repete aqui. Tocar no aviso abre a central de atualizações.
 */
export async function notificarNovidadesApp() {
  if (!usuarioId) return;
  const idLocal = `local:novidades:${VERSAO_ATUAL}`;
  const chaveVista = `escala-facil:novidades-vista:${usuarioId}:${VERSAO_ATUAL}`;
  let jaVistaNesteAparelho = false;
  try { jaVistaNesteAparelho = localStorage.getItem(chaveVista) === '1'; } catch { /* sem storage */ }
  const jaExiste =
    jaVistaNesteAparelho ||
    idsLimpos.has(idLocal) ||
    listaLocal.some((n) => n.id === idLocal) ||
    listaServidor.some((n) => n.tipo === 'novidades_app' && n.titulo === AVISO_NOVIDADES.titulo);
  if (jaExiste) return;
  try { localStorage.setItem(chaveVista, '1'); } catch { /* idem */ }
  listaLocal = [
    {
      id: idLocal,
      tipo: 'novidades_app',
      titulo: AVISO_NOVIDADES.titulo,
      corpo: AVISO_NOVIDADES.corpo,
      data_evento: null,
      lida: false,
      curtida: false,
      criado_em: new Date().toISOString(),
    },
    ...listaLocal,
  ];
  salvarLocais();
  mesclar();
  disponivel = true;
  naoLidasAntes = naoLidas();
  atualizarSino();
  if (!supabase) return;
  const { error } = await consultar(
    (signal) => supabase!
      .rpc('registrar_novidades_app', {
        p_versao: VERSAO_ATUAL,
        p_titulo: AVISO_NOVIDADES.titulo,
        p_corpo: AVISO_NOVIDADES.corpo,
      })
      .retry(false)
      .abortSignal(signal),
    8_000,
    'registrar_novidades_app',
  );
  if (!error) void buscar(); // servidor devolve o item e o local sai de cena
  // Com erro (migração faltando/rede), o item local já está no sininho.
}

/**
 * Limpar a caixa (v26): apaga as notificações do próprio usuário.
 * Com a migração v26, a RPC apaga no banco de verdade. Sem ela, os
 * itens somem deste aparelho (lista de limpas) e não voltam na busca.
 * Não toca em escala, marcações nem saldo — só notificações.
 */
async function limparCaixa(fundo: HTMLElement) {
  if (!usuarioId || !lista.length) return;
  const ids = lista.map((n) => n.id);
  ids.forEach((id) => idsLimpos.add(id));
  salvarLimpas();
  listaLocal = [];
  salvarLocais();
  listaServidor = [];
  mesclar();
  naoLidasAntes = 0;
  atualizarSino();
  const listaEl = fundo.querySelector('.notif-lista');
  if (listaEl) listaEl.innerHTML = vaziaHTML();
  fundo.querySelector('.notif-limpar-area')?.remove();
  if (!supabase) return;
  const { error } = await consultar(
    (signal) => supabase!.rpc('limpar_minhas_notificacoes').retry(false).abortSignal(signal),
    8_000,
    'limpar_minhas_notificacoes',
  );
  // Sem a migração, o erro é esperado: a caixa já está limpa neste
  // aparelho. Com a migração, o banco apaga e a lista de limpas pode
  // ser esquecida na próxima busca.
  if (!error) {
    idsLimpos = new Set();
    salvarLimpas();
  }
}

function vaziaHTML(): string {
  return `<div class="notif-vazia">${SINO}
    <p><strong>Nenhuma notificação por aqui</strong></p>
    <p class="muted">Quando a gestão agendar um banco de horas, sua folga chegar 🌴, houver feriado na semana 📅 ou uma versão nova do app ✨, o aviso aparece aqui.</p>
  </div>`;
}

// ---------- modal ----------

function tempoRelativo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diff / 60_000);
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  const horas = Math.floor(min / 60);
  if (horas < 24) return `há ${horas} h`;
  const dias = Math.floor(horas / 24);
  if (dias === 1) return 'ontem';
  if (dias < 7) return `há ${dias} dias`;
  return new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function dataEventoBonita(iso: string | null): string {
  if (!iso) return '';
  const texto = new Date(`${iso}T12:00:00`).toLocaleDateString('pt-BR', {
    weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric',
  });
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

function itemHTML(n: Notificacao): string {
  const cancelado = n.tipo === 'banco_cancelado';
  const icone = cancelado ? '✕' : n.tipo === 'folga_chegou' ? '🌴' : n.tipo === 'feriado_semana' ? '📅' : n.tipo === 'novidades_app' ? '✨' : '⏱️';
  const novidades = n.tipo === 'novidades_app';
  return `<article class="notif-item ${n.lida ? '' : 'nao-lida'}${novidades ? ' novidades' : ''}" data-notif="${n.id}"
    ${novidades ? 'data-abrir-central role="button" tabindex="0" aria-label="Abrir a central de atualizações"' : ''}>
    <span class="notif-icone ${cancelado ? 'cancelado' : ''}" aria-hidden="true">${icone}</span>
    <div class="notif-texto">
      <p class="notif-titulo">${esc(n.titulo)}</p>
      <p class="notif-corpo">${esc(n.corpo)}</p>
      <p class="notif-meta">${n.data_evento ? `${esc(dataEventoBonita(n.data_evento))} · ` : ''}${esc(tempoRelativo(n.criado_em))}</p>
      ${novidades ? '<p class="notif-ver-novidades">Ver todas as novidades <span aria-hidden="true">›</span></p>' : ''}
    </div>
    ${n.lida ? '' : '<span class="notif-ponto" aria-label="não lida"></span>'}
    <button type="button" class="notif-curtir ${n.curtida ? 'curtida' : ''}" data-curtir="${n.id}"
      aria-pressed="${n.curtida}" aria-label="${n.curtida ? 'Descurtir' : 'Curtir'} esta notificação">${CORACAO}</button>
  </article>`;
}

export function abrirNotificacoes() {
  // Abriu para ler: o balanço para já (a marcação de lida vem em 700ms).
  document.getElementById('sininho')?.classList.remove('balancando');
  document.querySelector('.notif-fundo')?.remove();
  const fundo = document.createElement('div');
  fundo.className = 'folha-fundo notif-fundo';
  fundo.innerHTML = `<div class="folha notif-folha" role="dialog" aria-modal="true" aria-label="Notificações">
    <span class="folha-alca" aria-hidden="true"></span>
    <button class="folha-fechar" aria-label="Fechar">✕</button>
    <p class="kicker">Sininho</p>
    <h2 class="folha-titulo notif-titulo-modal">Notificações</h2>
    ${lista.length ? `<div class="notif-limpar-area">
      <button type="button" class="notif-limpar" data-limpar>Limpar caixa</button>
      <div class="notif-confirmar" data-confirmar hidden>
        <p>Apagar todas as ${lista.length} notificações? Isso não mexe na sua escala.</p>
        <div class="notif-confirmar-acoes">
          <button type="button" class="btn btn-ghost pequeno" data-limpar-nao>Cancelar</button>
          <button type="button" class="btn btn-dark pequeno" data-limpar-sim>Sim, limpar</button>
        </div>
      </div>
    </div>` : ''}
    <div class="notif-lista">
      ${lista.length ? lista.map(itemHTML).join('') : vaziaHTML()}
    </div>
  </div>`;
  document.body.appendChild(fundo);
  requestAnimationFrame(() => fundo.classList.add('aberta'));

  const fechar = () => {
    fundo.classList.remove('aberta');
    setTimeout(() => fundo.remove(), 220);
    // Fechou antes de marcar como lida: se ainda houver não lida,
    // o sininho volta a balançar.
    atualizarSino();
  };
  fundo.addEventListener('click', (e) => { if (e.target === fundo) fechar(); });
  fundo.querySelector('.folha-fechar')?.addEventListener('click', fechar);
  const aoTeclar = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { fechar(); document.removeEventListener('keydown', aoTeclar); }
  };
  document.addEventListener('keydown', aoTeclar);

  fundo.querySelectorAll<HTMLButtonElement>('[data-curtir]').forEach((btn) =>
    btn.addEventListener('click', (e) => { e.stopPropagation(); void alternarCurtida(btn); }));

  // Aviso de novidades: tocar abre a central de atualizações (v32).
  fundo.querySelectorAll<HTMLElement>('[data-abrir-central]').forEach((item) => {
    const abrir = () => abrirCentralAtualizacoes();
    item.addEventListener('click', abrir);
    item.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrir(); }
    });
  });

  const btnLimpar = fundo.querySelector<HTMLButtonElement>('[data-limpar]');
  const confirmar = fundo.querySelector<HTMLElement>('[data-confirmar]');
  btnLimpar?.addEventListener('click', () => {
    if (confirmar) confirmar.hidden = false;
    btnLimpar.hidden = true;
    fundo.querySelector<HTMLButtonElement>('[data-limpar-sim]')?.focus();
  });
  fundo.querySelector('[data-limpar-nao]')?.addEventListener('click', () => {
    if (confirmar) confirmar.hidden = true;
    if (btnLimpar) btnLimpar.hidden = false;
  });
  fundo.querySelector('[data-limpar-sim]')?.addEventListener('click', () => {
    void limparCaixa(fundo);
  });

  // Leu: marca como lida (um respiro para a pessoa ver o destaque
  // sumindo e o badge zerando, como no Instagram).
  const pendentes = lista.filter((n) => !n.lida);
  if (pendentes.length) {
    setTimeout(() => { void marcarLidas(fundo, pendentes.map((n) => n.id)); }, 700);
  }
}

async function marcarLidas(fundo: HTMLElement, ids: string[]) {
  if (!usuarioId) return;
  const idsLocais = ids.filter((id) => id.startsWith('local:'));
  const idsServidor = ids.filter((id) => !id.startsWith('local:'));
  if (idsLocais.length) {
    listaLocal = listaLocal.map((n) => (idsLocais.includes(n.id) ? { ...n, lida: true } : n));
    salvarLocais();
  }
  if (idsServidor.length) {
    if (!supabase) return;
    const { error } = await supabase
      .from('notificacoes')
      .update({ lida: true, lida_em: new Date().toISOString() })
      .in('id', idsServidor)
      .eq('user_id', usuarioId);
    if (error) {
      console.warn('[escala] não consegui marcar notificações como lidas:', error.message);
      return; // próxima busca traz o estado real de volta
    }
    listaServidor = listaServidor.map((n) => (idsServidor.includes(n.id) ? { ...n, lida: true } : n));
  }
  mesclar();
  naoLidasAntes = naoLidas();
  fundo.querySelectorAll('.notif-item.nao-lida').forEach((el) => {
    el.classList.remove('nao-lida');
    el.querySelector('.notif-ponto')?.remove();
  });
  atualizarSino();
}

async function alternarCurtida(btn: HTMLButtonElement) {
  if (!usuarioId) return;
  const id = btn.dataset.curtir as string;
  const notif = lista.find((n) => n.id === id);
  if (!notif) return;
  const novoValor = !notif.curtida;
  // Otimista: coração responde na hora, com o pop.
  notif.curtida = novoValor;
  btn.classList.toggle('curtida', novoValor);
  btn.setAttribute('aria-pressed', String(novoValor));
  btn.setAttribute('aria-label', `${novoValor ? 'Descurtir' : 'Curtir'} esta notificação`);
  if (novoValor) {
    btn.classList.remove('pop');
    void btn.offsetWidth;
    btn.classList.add('pop');
  }
  if (id.startsWith('local:')) {
    listaLocal = listaLocal.map((n) => (n.id === id ? { ...n, curtida: novoValor } : n));
    salvarLocais();
    mesclar();
    return;
  }
  if (!supabase) return;
  const { error } = await supabase
    .from('notificacoes')
    .update({ curtida: novoValor, curtida_em: novoValor ? new Date().toISOString() : null })
    .eq('id', id)
    .eq('user_id', usuarioId);
  if (error) {
    // Reverte se o banco não aceitou.
    notif.curtida = !novoValor;
    btn.classList.toggle('curtida', !novoValor);
    btn.setAttribute('aria-pressed', String(!novoValor));
    console.warn('[escala] não consegui salvar a curtida:', error.message);
  }
}
