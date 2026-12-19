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

import { supabase } from './supabase';
import { consultar, ehMigracaoFaltando } from './consultar';
import type { Session } from '@supabase/supabase-js';

const VERSAO = 'sininho-v2-icone-refinado';

interface Notificacao {
  id: string;
  tipo: 'banco_agendado' | 'banco_cancelado';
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
// null = ainda não sabemos (sino escondido); false = migração faltando
// (sino escondido); true = tabela existe (sino visível).
let disponivel: boolean | null = null;
let naoLidasAntes = 0;
let primeiraBusca = true;
let buscando = false;
let relogio: ReturnType<typeof setInterval> | null = null;
let ouvintesLigados = false;

const naoLidas = () => lista.filter((n) => !n.lida).length;

export function sininhoHTML(): string {
  const total = naoLidas();
  return `<button type="button" class="sininho" id="sininho" data-versao="${VERSAO}"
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

// Atualiza o sino já renderizado (badge + balanço estilo Instagram).
function atualizarSino(balancar = false) {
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
  if (balancar && total > 0) {
    sino.classList.remove('tocando');
    void sino.offsetWidth;
    sino.classList.add('tocando');
    setTimeout(() => sino.classList.remove('tocando'), 1300);
  }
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
        disponivel = false;
        lista = [];
        atualizarSino();
      }
      // Outro erro (rede/timeout): mantém o estado e tenta no próximo foco.
      return;
    }
    disponivel = true;
    lista = data ?? [];
    const total = naoLidas();
    // Balança quando chega novidade — e uma vez ao entrar, se já havia
    // algo esperando (igual ao sininho do Instagram chamando atenção).
    const novidade = total > naoLidasAntes || (primeiraBusca && total > 0);
    naoLidasAntes = total;
    primeiraBusca = false;
    atualizarSino(novidade);
  } finally {
    buscando = false;
  }
}

export function iniciarNotificacoes(session: Session) {
  const mesmoUsuario = usuarioId === session.user.id;
  usuarioId = session.user.id;
  if (!mesmoUsuario) {
    lista = [];
    disponivel = null;
    naoLidasAntes = 0;
    primeiraBusca = true;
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
  void buscar();
}

export function pararNotificacoes() {
  usuarioId = null;
  lista = [];
  disponivel = null;
  naoLidasAntes = 0;
  primeiraBusca = true;
  if (relogio) { clearInterval(relogio); relogio = null; }
  document.querySelector('.notif-fundo')?.remove();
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
  return `<article class="notif-item ${n.lida ? '' : 'nao-lida'}" data-notif="${n.id}">
    <span class="notif-icone ${cancelado ? 'cancelado' : ''}" aria-hidden="true">${cancelado ? '✕' : '⏱️'}</span>
    <div class="notif-texto">
      <p class="notif-titulo">${esc(n.titulo)}</p>
      <p class="notif-corpo">${esc(n.corpo)}</p>
      <p class="notif-meta">${n.data_evento ? `${esc(dataEventoBonita(n.data_evento))} · ` : ''}${esc(tempoRelativo(n.criado_em))}</p>
    </div>
    ${n.lida ? '' : '<span class="notif-ponto" aria-label="não lida"></span>'}
    <button type="button" class="notif-curtir ${n.curtida ? 'curtida' : ''}" data-curtir="${n.id}"
      aria-pressed="${n.curtida}" aria-label="${n.curtida ? 'Descurtir' : 'Curtir'} esta notificação">${CORACAO}</button>
  </article>`;
}

export function abrirNotificacoes() {
  document.querySelector('.notif-fundo')?.remove();
  const fundo = document.createElement('div');
  fundo.className = 'folha-fundo notif-fundo';
  fundo.innerHTML = `<div class="folha notif-folha" role="dialog" aria-modal="true" aria-label="Notificações">
    <span class="folha-alca" aria-hidden="true"></span>
    <button class="folha-fechar" aria-label="Fechar">✕</button>
    <p class="kicker">Sininho</p>
    <h2 class="folha-titulo notif-titulo-modal">Notificações</h2>
    <div class="notif-lista">
      ${lista.length
        ? lista.map(itemHTML).join('')
        : `<div class="notif-vazia">${SINO}
             <p><strong>Nenhuma notificação por aqui</strong></p>
             <p class="muted">Quando a gestão agendar um banco de horas para você, o aviso aparece aqui.</p>
           </div>`}
    </div>
  </div>`;
  document.body.appendChild(fundo);
  requestAnimationFrame(() => fundo.classList.add('aberta'));

  const fechar = () => {
    fundo.classList.remove('aberta');
    setTimeout(() => fundo.remove(), 220);
  };
  fundo.addEventListener('click', (e) => { if (e.target === fundo) fechar(); });
  fundo.querySelector('.folha-fechar')?.addEventListener('click', fechar);
  const aoTeclar = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { fechar(); document.removeEventListener('keydown', aoTeclar); }
  };
  document.addEventListener('keydown', aoTeclar);

  fundo.querySelectorAll<HTMLButtonElement>('[data-curtir]').forEach((btn) =>
    btn.addEventListener('click', () => { void alternarCurtida(btn); }));

  // Leu: marca como lida (um respiro para a pessoa ver o destaque
  // sumindo e o badge zerando, como no Instagram).
  const pendentes = lista.filter((n) => !n.lida);
  if (pendentes.length) {
    setTimeout(() => { void marcarLidas(fundo, pendentes.map((n) => n.id)); }, 700);
  }
}

async function marcarLidas(fundo: HTMLElement, ids: string[]) {
  if (!supabase || !usuarioId) return;
  const { error } = await supabase
    .from('notificacoes')
    .update({ lida: true, lida_em: new Date().toISOString() })
    .in('id', ids)
    .eq('user_id', usuarioId);
  if (error) {
    console.warn('[escala] não consegui marcar notificações como lidas:', error.message);
    return; // próxima busca traz o estado real de volta
  }
  lista = lista.map((n) => (ids.includes(n.id) ? { ...n, lida: true } : n));
  naoLidasAntes = naoLidas();
  fundo.querySelectorAll('.notif-item.nao-lida').forEach((el) => {
    el.classList.remove('nao-lida');
    el.querySelector('.notif-ponto')?.remove();
  });
  atualizarSino();
}

async function alternarCurtida(btn: HTMLButtonElement) {
  if (!supabase || !usuarioId) return;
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
