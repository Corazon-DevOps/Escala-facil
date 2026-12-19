// Contagem regressiva da folga por horário de turno (v24).
//
// Horários definidos pelo Geovane em 19/12/2026:
//   Turno A 06:00–15:00 · Turno B 15:00–23:30 · Turno C 23:30–06:00
// (o C cruza a meia-noite: o dia de trabalho começa 23:30 e termina
// 06:00 da manhã seguinte).
//
// Dois níveis, como aprovado na prévia: dia comum conta tranquilo para
// o fim do turno/descanso de hoje; a festa grande (confete, toast,
// sininho, mensagem motivacional) só acontece no fim do ÚLTIMO dia do
// bloco — ou ao tirar banco de horas. Uma vez por bloco, guardado no
// aparelho. Push com o app fechado NÃO existe ainda (fase 2): quem
// estiver com o app fechado na virada vê a celebração ao abrir (se
// ainda estiver fresca) e o sininho guarda o recado.
//
// Sem turma definida: o cartão convida a escolher o turno em 1 toque.
// A escolha vale na hora neste aparelho e, se a migração
// 20261219180000_contagem_folga.sql já tiver sido rodada, também grava
// como turma do colaborador (entra no mapa de cobertura). Quem é Adm
// escolhe um turno só para a contagem, sem mexer na turma Adm.

import { infoDoDia, isoDe, somarDias, type Escala } from './escala';

export const VERSAO_CONTAGEM = 'contagem-v24-folga';

export type Turno = 'A' | 'B' | 'C';

export const HORARIOS: Record<Turno, { inicio: [number, number]; fim: [number, number] }> = {
  A: { inicio: [6, 0], fim: [15, 0] },
  B: { inicio: [15, 0], fim: [23, 30] },
  C: { inicio: [23, 30], fim: [6, 0] },
};

export const MENSAGENS_FOLGA = [
  'Sua folga chegou, vamos curtir!! 🌴 Cuide-se, você merece esse descanso. 💚',
  'Acabou o turno, começou a folga! ☀️ Desliga o modo trabalho e aproveita. 😎',
  'Folga liberada! 🎉 Família, descanso e zero despertador. Aproveita cada minuto. 🌊',
  'Você venceu mais um bloco! 💪 Agora é recarregar as energias. Boa folga! 🍃',
  'Hora de cuidar de você. 🧡 Sua folga chegou — curte sem pressa. 🌅',
];

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

const DIA_MS = 86_400_000;
const HORA_MS = 3_600_000;

// ---------- turno efetivo (servidor manda; aparelho é reserva) ----------

const chaveTurnoLocal = (userId: string) => `escala-facil:turno-contagem:${userId}`;

export function turnoLocal(userId: string): Turno | null {
  try {
    const v = localStorage.getItem(chaveTurnoLocal(userId));
    return v === 'A' || v === 'B' || v === 'C' ? v : null;
  } catch {
    return null;
  }
}

export function salvarTurnoLocal(userId: string, turno: Turno) {
  try {
    localStorage.setItem(chaveTurnoLocal(userId), turno);
  } catch { /* aparelho sem storage: a contagem usa a escolha da sessão */ }
}

/** Turma A/B/C do servidor vence; Adm/sem turma usam a escolha do aparelho. */
export function turnoEfetivo(turmaServidor: string | null, userId: string): Turno | null {
  if (turmaServidor === 'A' || turmaServidor === 'B' || turmaServidor === 'C') {
    return turmaServidor;
  }
  return turnoLocal(userId);
}

// ---------- lógica pura dos estados ----------

export type EstadoContagem =
  | {
      tipo: 'turno';
      turno: Turno;
      inicio: Date;
      fim: Date;
      ultimoDia: boolean;
      ultimaHora: boolean;
      restanteMs: number;
      pct: number;
      /** dias (a partir de hoje) até o bloco de folga começar */
      diasAteFolga: number;
    }
  | { tipo: 'antes'; turno: Turno; inicio: Date; restanteMs: number; pct: number; voltando: boolean }
  | { tipo: 'descanso'; turno: Turno; fim: Date; proximoInicio: Date; restanteMs: number; pct: number; diasAteFolga: number }
  | {
      tipo: 'folga' | 'vespera';
      turno: Turno;
      blocoInicio: Date;
      blocoFim: Date;
      /** 0 = noite da virada (bloco começa amanhã no calendário) */
      diaNoBloco: number;
      totalBloco: number;
      retorno: Date;
      viradaEm: Date;
      pct: number;
    };

function meiaNoite(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function diffDias(a: Date, b: Date): number {
  const ua = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const ub = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((ua - ub) / DIA_MS);
}

/** Dia de folga para a contagem: folga do ciclo ou banco de horas tirado. */
function diaDeFolga(escala: Escala, datasBanco: ReadonlySet<string>, data: Date): boolean {
  return !infoDoDia(escala, data).trabalhando || datasBanco.has(isoDe(data));
}

function turnoDoDia(data: Date, turno: Turno): { inicio: Date; fim: Date } {
  const h = HORARIOS[turno];
  const inicio = new Date(data.getFullYear(), data.getMonth(), data.getDate(), h.inicio[0], h.inicio[1]);
  let fim = new Date(data.getFullYear(), data.getMonth(), data.getDate(), h.fim[0], h.fim[1]);
  if (fim.getTime() <= inicio.getTime()) fim = new Date(fim.getTime() + DIA_MS); // turno C vira a noite
  return { inicio, fim };
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Bloco de folga (dias corridos) que contém a data de referência. */
function blocoDeFolga(escala: Escala, datasBanco: ReadonlySet<string>, referencia: Date) {
  let inicio = referencia;
  for (let i = 0; i < 62 && diaDeFolga(escala, datasBanco, somarDias(inicio, -1)); i--) {
    inicio = somarDias(inicio, -1);
  }
  let fim = referencia;
  for (let i = 0; i < 62 && diaDeFolga(escala, datasBanco, somarDias(fim, 1)); i++) {
    fim = somarDias(fim, 1);
  }
  return { inicio, fim };
}

function estadoFolga(
  escala: Escala,
  turno: Turno,
  datasBanco: ReadonlySet<string>,
  agora: Date,
  referenciaBloco: Date,
  diaNoBloco: number,
): EstadoContagem {
  const bloco = blocoDeFolga(escala, datasBanco, referenciaBloco);
  const retornoDia = somarDias(bloco.fim, 1);
  const retorno = turnoDoDia(retornoDia, turno).inicio;
  const viradaEm = turnoDoDia(somarDias(bloco.inicio, -1), turno).fim;
  const hojeData = meiaNoite(agora);
  const tipo = hojeData.getTime() >= bloco.fim.getTime() && diaNoBloco > 0 ? 'vespera' : 'folga';
  return {
    tipo,
    turno,
    blocoInicio: bloco.inicio,
    blocoFim: bloco.fim,
    diaNoBloco,
    totalBloco: diffDias(bloco.fim, bloco.inicio) + 1,
    retorno,
    viradaEm,
    pct: clamp01((agora.getTime() - viradaEm.getTime()) / (retorno.getTime() - viradaEm.getTime())),
  };
}

export function calcularEstadoContagem(
  escala: Escala,
  turno: Turno,
  datasBanco: ReadonlySet<string>,
  agora: Date,
): EstadoContagem {
  const hojeData = meiaNoite(agora);

  // 1) Dentro de um turno? (ontem cobre a madrugada do turno C)
  for (const desloc of [-1, 0]) {
    const dia = somarDias(hojeData, desloc);
    if (diaDeFolga(escala, datasBanco, dia)) continue;
    const { inicio, fim } = turnoDoDia(dia, turno);
    if (agora.getTime() >= inicio.getTime() && agora.getTime() < fim.getTime()) {
      const ultimoDia = diaDeFolga(escala, datasBanco, somarDias(dia, 1));
      let diasAteFolga = 0;
      if (!ultimoDia) {
        for (let k = 2; k < 62; k++) {
          if (diaDeFolga(escala, datasBanco, somarDias(dia, k))) {
            diasAteFolga = diffDias(somarDias(dia, k), hojeData);
            break;
          }
        }
      }
      const restanteMs = fim.getTime() - agora.getTime();
      return {
        tipo: 'turno',
        turno,
        inicio,
        fim,
        ultimoDia,
        ultimaHora: ultimoDia && restanteMs <= HORA_MS,
        restanteMs,
        pct: clamp01((agora.getTime() - inicio.getTime()) / (fim.getTime() - inicio.getTime())),
        diasAteFolga,
      };
    }
  }

  // 2) Hoje é folga (ciclo ou banco): bloco de folga / véspera.
  if (diaDeFolga(escala, datasBanco, hojeData)) {
    const bloco = blocoDeFolga(escala, datasBanco, hojeData);
    return estadoFolga(escala, turno, datasBanco, agora, hojeData, diffDias(hojeData, bloco.inicio) + 1);
  }

  // 3) Hoje trabalha, mas fora do horário do turno.
  const { inicio, fim } = turnoDoDia(hojeData, turno);
  if (agora.getTime() >= fim.getTime()) {
    // Turno de hoje encerrado.
    if (diaDeFolga(escala, datasBanco, somarDias(hojeData, 1))) {
      // A folga chegou agora há pouco: bloco começa amanhã no calendário.
      return estadoFolga(escala, turno, datasBanco, agora, somarDias(hojeData, 1), 0);
    }
    const proximoInicio = turnoDoDia(somarDias(hojeData, 1), turno).inicio;
    let diasAteFolga = 0;
    for (let k = 2; k < 62; k++) {
      if (diaDeFolga(escala, datasBanco, somarDias(hojeData, k))) {
        diasAteFolga = k;
        break;
      }
    }
    return {
      tipo: 'descanso',
      turno,
      fim,
      proximoInicio,
      restanteMs: proximoInicio.getTime() - agora.getTime(),
      pct: clamp01((agora.getTime() - fim.getTime()) / (proximoInicio.getTime() - fim.getTime())),
      diasAteFolga,
    };
  }

  // Antes de entrar hoje.
  let descansoComecou = new Date(inicio.getTime() - 12 * HORA_MS);
  for (let k = 1; k <= 10; k++) {
    const dia = somarDias(hojeData, -k);
    if (!diaDeFolga(escala, datasBanco, dia)) {
      descansoComecou = turnoDoDia(dia, turno).fim;
      break;
    }
  }
  return {
    tipo: 'antes',
    turno,
    inicio,
    restanteMs: inicio.getTime() - agora.getTime(),
    pct: clamp01((agora.getTime() - descansoComecou.getTime()) / (inicio.getTime() - descansoComecou.getTime())),
    voltando: diaDeFolga(escala, datasBanco, somarDias(hojeData, -1)),
  };
}

// ---------- formatação ----------

export function formatarRestante(ms: number): string {
  if (ms <= 0) return '0min';
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const seg = s % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}min`;
  if (m > 0) return `${m}min ${String(seg).padStart(2, '0')}s`;
  return `${seg}s`;
}

const fmtHora = (d: Date) =>
  `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
const fmtSemanaLonga = new Intl.DateTimeFormat('pt-BR', { weekday: 'long' });
const fmtSemanaCurta = new Intl.DateTimeFormat('pt-BR', { weekday: 'short' });
const semanaLonga = (d: Date) => fmtSemanaLonga.format(d).replace('-feira', '');
const semanaCurta = (d: Date) => fmtSemanaCurta.format(d).replace('.', '');

// ---------- cartão ----------

const CIRC = 2 * Math.PI * 52;

function anelHTML(pct: number, centro: string): string {
  const off = CIRC * (1 - clamp01(pct));
  return `<div class="contagem-anel" aria-hidden="true">
    <svg viewBox="0 0 118 118"><defs><linearGradient id="contagem-grad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#f2c078"/><stop offset="1" stop-color="#f59a5c"/></linearGradient></defs>
      <circle class="contagem-anel-trilha" cx="59" cy="59" r="52"/>
      <circle class="contagem-anel-prog" data-contagem-anel cx="59" cy="59" r="52"
        stroke-dasharray="${CIRC.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}"/></svg>
    <div class="contagem-anel-centro">${centro}</div></div>`;
}

function confetesHTML(): string {
  const cores = ['#f2c078', '#f59a5c', '#8fe0c6', '#fdf3ec', '#e8871e'];
  let pecas = '';
  for (let i = 0; i < 36; i++) {
    pecas += `<i style="left:${(Math.random() * 100).toFixed(1)}%;background:${cores[i % cores.length]};animation-delay:${(Math.random() * 0.9).toFixed(2)}s"></i>`;
  }
  return `<span class="contagem-confetes" aria-hidden="true">${pecas}</span>`;
}

function barraHTML(pct: number): string {
  return `<div class="contagem-barra" aria-hidden="true"><span data-contagem-barra style="width:${(clamp01(pct) * 100).toFixed(1)}%"></span></div>`;
}

function cartaoHTML(estado: EstadoContagem, celebrando: string | null): string {
  const faixa = `${fmtHora(turnoDoDia(new Date(), estado.turno).inicio)}–${fmtHora(turnoDoDia(new Date(), estado.turno).fim)}`;

  if (celebrando && (estado.tipo === 'folga' || estado.tipo === 'vespera')) {
    return `<section class="contagem-cartao folga" data-versao="${VERSAO_CONTAGEM}" role="status">
      ${confetesHTML()}
      <div class="contagem-rotulo"><span>🌴 Bloco de folga</span><span>${fmtHora(estado.viradaEm)}</span></div>
      <div class="contagem-miolo">
        ${anelHTML(1, '<span class="contagem-solzao">☀️</span>')}
        <div class="contagem-texto">
          <div class="contagem-grande">Sua folga<br />chegou!! 🎉</div>
          <p>Turno ${estado.turno} encerrado. Agora é descanso de verdade.</p>
        </div>
      </div>
      <div class="contagem-msg">${esc(celebrando)}</div>
      <div class="contagem-rodape"><span>${estado.totalBloco > 1 ? `folga até ${semanaLonga(estado.blocoFim)}` : 'folga de hoje 🌴'}</span><span>volta ${semanaCurta(estado.retorno)} · ${fmtHora(estado.retorno)}</span></div>
    </section>`;
  }

  switch (estado.tipo) {
    case 'turno': {
      const pctTxt = `${Math.round(estado.pct * 100)}%`;
      const grande = estado.ultimoDia
        ? `Faltam <span class="contagem-num" data-contagem-restante>${formatarRestante(estado.restanteMs)}</span><br />para sua folga 🌴`
        : `Faltam <span class="contagem-num" data-contagem-restante>${formatarRestante(estado.restanteMs)}</span><br />para sair hoje`;
      const apoio = estado.ultimaHora
        ? `Segura firme, é a reta final! Às ${fmtHora(estado.fim)} começa seu bloco de folga. ☀️`
        : estado.ultimoDia
          ? `É o último dia do bloco! Às ${fmtHora(estado.fim)} começa sua folga. ☀️`
          : `Hoje o descanso é depois das ${fmtHora(estado.fim)}. Sua folga do bloco começa ${estado.diasAteFolga <= 1 ? 'amanhã' : `em ${estado.diasAteFolga} dias`}.`;
      return `<section class="contagem-cartao${estado.ultimaHora ? ' ultima-hora' : ''}" data-versao="${VERSAO_CONTAGEM}" role="status">
        <div class="contagem-rotulo"><span>${estado.ultimaHora ? '⏳ Último dia do bloco' : estado.ultimoDia ? '🌴 Último dia do bloco' : `🕐 Turno ${estado.turno} · trabalhando`}</span><span>${faixa}</span></div>
        <div class="contagem-miolo">
          ${anelHTML(estado.pct, `<b data-contagem-pct>${pctTxt}</b><small>do turno</small>`)}
          <div class="contagem-texto"><div class="contagem-grande">${grande}</div><p>${apoio}</p></div>
        </div>
        ${barraHTML(estado.pct)}
        <div class="contagem-rodape"><span>entrou ${fmtHora(estado.inicio)}</span><span>${estado.ultimoDia ? `folga às ${fmtHora(estado.fim)} 🌴` : `sai ${fmtHora(estado.fim)}`}</span></div>
      </section>`;
    }
    case 'antes': {
      const pctTxt = `${Math.round(estado.pct * 100)}%`;
      return `<section class="contagem-cartao" data-versao="${VERSAO_CONTAGEM}" role="status">
        <div class="contagem-rotulo"><span>${estado.voltando ? '💪 Dia de voltar' : `🕐 Turno ${estado.turno} · próximo turno`}</span><span>${faixa}</span></div>
        <div class="contagem-miolo">
          ${anelHTML(estado.pct, `<b data-contagem-pct>${pctTxt}</b><small>do descanso</small>`)}
          <div class="contagem-texto">
            <div class="contagem-grande">Faltam <span class="contagem-num" data-contagem-restante>${formatarRestante(estado.restanteMs)}</span><br />para entrar</div>
            <p>${estado.voltando
              ? `Hoje é dia de voltar com força total 💪 Seu turno começa às ${fmtHora(estado.inicio)}.`
              : `Aproveita o descanso — seu turno começa às ${fmtHora(estado.inicio)}.`}</p>
          </div>
        </div>
        ${barraHTML(estado.pct)}
        <div class="contagem-rodape"><span>descansando 😎</span><span>entra ${fmtHora(estado.inicio)}</span></div>
      </section>`;
    }
    case 'descanso': {
      const pctTxt = `${Math.round(estado.pct * 100)}%`;
      return `<section class="contagem-cartao" data-versao="${VERSAO_CONTAGEM}" role="status">
        <div class="contagem-rotulo"><span>🌙 Turno encerrado</span><span>${faixa}</span></div>
        <div class="contagem-miolo">
          ${anelHTML(estado.pct, `<b data-contagem-pct>${pctTxt}</b><small>do descanso</small>`)}
          <div class="contagem-texto">
            <div class="contagem-grande">Descanso<br />de hoje 🌙</div>
            <p>Turno encerrado às ${fmtHora(estado.fim)}. Amanhã você entra às ${fmtHora(estado.proximoInicio)}${estado.diasAteFolga > 0 ? ` — sua folga do bloco começa ${estado.diasAteFolga === 1 ? 'amanhã' : `em ${estado.diasAteFolga} dias`}` : ''}.</p>
          </div>
        </div>
        ${barraHTML(estado.pct)}
        <div class="contagem-rodape"><span>saiu ${fmtHora(estado.fim)}</span><span>entra amanhã ${fmtHora(estado.proximoInicio)}</span></div>
      </section>`;
    }
    case 'folga':
      return `<section class="contagem-cartao folga" data-versao="${VERSAO_CONTAGEM}" role="status">
        <div class="contagem-rotulo"><span>☀️ De folga</span><span>${estado.diaNoBloco > 0 ? `dia ${estado.diaNoBloco} de ${estado.totalBloco}` : 'bloco de folga'}</span></div>
        <div class="contagem-miolo">
          ${anelHTML(estado.pct, '<span class="contagem-solzao">🌴</span>')}
          <div class="contagem-texto">
            <div class="contagem-grande">Aproveita,<br />sem pressa 😎</div>
            <p>Você volta <b>${semanaLonga(estado.retorno)} às ${fmtHora(estado.retorno)}</b> (Turno ${estado.turno}). Até lá, zero despertador.</p>
          </div>
        </div>
        ${barraHTML(estado.pct)}
        <div class="contagem-rodape"><span>começou ${semanaCurta(estado.viradaEm)} ${fmtHora(estado.viradaEm)}</span><span>volta ${semanaCurta(estado.retorno)} ${fmtHora(estado.retorno)}</span></div>
      </section>`;
    case 'vespera':
      return `<section class="contagem-cartao vespera" data-versao="${VERSAO_CONTAGEM}" role="status">
        <div class="contagem-rotulo"><span>🌙 Último dia de folga</span><span>volta amanhã</span></div>
        <div class="contagem-miolo">
          ${anelHTML(estado.pct, `<b>${fmtHora(estado.retorno)}</b><small>amanhã</small>`)}
          <div class="contagem-texto">
            <div class="contagem-grande">Amanhã é dia de<br />voltar com força total 💪</div>
            <p>Curte o restinho de hoje sem pressa. Amanhã você entra às <b>${fmtHora(estado.retorno)}</b> — deixa tudo pronto e descansa bem. 💤</p>
          </div>
        </div>
        ${barraHTML(estado.pct)}
        <div class="contagem-rodape"><span>folga acabando</span><span>entrada ${semanaCurta(estado.retorno)} ${fmtHora(estado.retorno)}</span></div>
      </section>`;
  }
}

function conviteHTML(ehAdm: boolean): string {
  const botao = (t: Turno) => {
    const h = HORARIOS[t];
    const faixa = `${String(h.inicio[0]).padStart(2, '0')}:${String(h.inicio[1]).padStart(2, '0')} – ${String(h.fim[0]).padStart(2, '0')}:${String(h.fim[1]).padStart(2, '0')}`;
    return `<button type="button" data-turno-escolha="${t}"><b>Turno ${t}</b><span>${faixa}</span></button>`;
  };
  return `<section class="contagem-cartao" data-versao="${VERSAO_CONTAGEM}" role="status">
    <div class="contagem-rotulo"><span>❓ Qual é o seu turno?</span><span>1 toque</span></div>
    <div class="contagem-texto contagem-convite">
      <div class="contagem-grande">Para contar as horas,<br />me diz seu turno</div>
      <p>${ehAdm
        ? 'Você é Adm: escolhe um turno só para a contagem, sem mexer na sua turma. 🎉'
        : 'Com o turno definido, o app conta o tempo até o fim do expediente e comemora sua folga na hora certa. 🎉'}</p>
    </div>
    <div class="contagem-turnos">${botao('A')}${botao('B')}${botao('C')}</div>
  </section>`;
}

// ---------- toast da virada ----------

function mostrarToastFolga(mensagem: string) {
  document.querySelector('.contagem-toast')?.remove();
  const toast = document.createElement('div');
  toast.className = 'contagem-toast';
  toast.setAttribute('role', 'status');
  toast.innerHTML = `<span class="contagem-toast-ic" aria-hidden="true">🌴</span>
    <span><b>Sua folga chegou, vamos curtir!!</b><p>${esc(mensagem)}</p></span>
    <button type="button" class="contagem-toast-fechar" aria-label="Fechar aviso">✕</button>`;
  document.body.appendChild(toast);
  requestAnimationFrame(() => toast.classList.add('mostra'));
  const fechar = () => {
    toast.classList.remove('mostra');
    setTimeout(() => toast.remove(), 400);
  };
  toast.querySelector('.contagem-toast-fechar')?.addEventListener('click', fechar);
  setTimeout(fechar, 9000);
}

// ---------- ligação com a home ----------

export interface ContextoContagem {
  userId: string;
  escala: Escala;
  /** turma vinda do servidor ('A'|'B'|'C'|'ADM'|null) */
  turmaServidor: string | null;
  /** datas (yyyy-mm-dd) com banco de horas marcado/agendado */
  datasBanco: () => ReadonlySet<string>;
  aoEscolherTurno: (turno: Turno) => void;
  /** cria o item no sininho (uma vez por bloco) */
  aoCelebrar: (dados: { mensagem: string; blocoInicioIso: string }) => void;
}

const chaveCelebrado = (userId: string, blocoInicioIso: string) =>
  `escala-facil:folga-celebrada:${userId}:${blocoInicioIso}`;
const chaveMsgIdx = (userId: string) => `escala-facil:folga-msg-idx:${userId}`;

/** Mensagem da vez, sem repetir a mesma duas vezes seguidas. */
function proximaMensagem(userId: string): string {
  let idx = 0;
  try {
    idx = Number(localStorage.getItem(chaveMsgIdx(userId)) ?? 0) || 0;
    localStorage.setItem(chaveMsgIdx(userId), String((idx + 1) % MENSAGENS_FOLGA.length));
  } catch { /* sem storage: usa a primeira */ }
  return MENSAGENS_FOLGA[((idx % MENSAGENS_FOLGA.length) + MENSAGENS_FOLGA.length) % MENSAGENS_FOLGA.length];
}

export function ligarContagem(ctx: ContextoContagem) {
  const caixa = document.getElementById('contagem-folga');
  if (!caixa) return;
  const turno = turnoEfetivo(ctx.turmaServidor, ctx.userId);

  if (!turno) {
    caixa.innerHTML = conviteHTML(ctx.turmaServidor === 'ADM');
    caixa.querySelectorAll<HTMLButtonElement>('[data-turno-escolha]').forEach((b) =>
      b.addEventListener('click', () => ctx.aoEscolherTurno(b.dataset.turnoEscolha as Turno)));
    return;
  }

  let chaveRenderizada = '';
  let celebrando: string | null = null; // mensagem, só nesta sessão
  let blocoCelebrando = '';

  const verificarCelebracao = (estado: EstadoContagem, agora: Date) => {
    if (estado.tipo !== 'folga' && estado.tipo !== 'vespera') return;
    const blocoIso = isoDe(estado.blocoInicio);
    let jaCelebrou = false;
    try {
      jaCelebrou = Boolean(localStorage.getItem(chaveCelebrado(ctx.userId, blocoIso)));
    } catch { /* sem storage: celebra nesta sessão e pronto */ }
    if (jaCelebrou) return;
    try {
      localStorage.setItem(chaveCelebrado(ctx.userId, blocoIso), new Date().toISOString());
    } catch { /* idem */ }
    const mensagem = proximaMensagem(ctx.userId);
    ctx.aoCelebrar({ mensagem, blocoInicioIso: blocoIso });
    // Festa visual só se a virada ainda está fresca (app aberto na hora
    // ou aberto logo depois). Abrir no meio da folga não repete a festa;
    // o recado fica no sininho.
    const fresco = agora.getTime() - estado.viradaEm.getTime() < 36 * HORA_MS;
    if (fresco) {
      celebrando = mensagem;
      blocoCelebrando = blocoIso;
      mostrarToastFolga(mensagem);
    }
  };

  const atualizar = () => {
    if (!caixa.isConnected) return false;
    const agora = new Date();
    const estado = calcularEstadoContagem(ctx.escala, turno, ctx.datasBanco(), agora);
    verificarCelebracao(estado, agora);
    const celebrandoAgora =
      celebrando && (estado.tipo === 'folga' || estado.tipo === 'vespera') &&
      isoDe(estado.blocoInicio) === blocoCelebrando
        ? celebrando
        : null;
    const chave = [
      estado.tipo,
      estado.tipo === 'turno' ? String(estado.ultimaHora) + String(estado.ultimoDia) : '',
      estado.tipo === 'folga' || estado.tipo === 'vespera' ? isoDe(estado.blocoInicio) + estado.diaNoBloco : '',
      celebrandoAgora ? 'festa' : '',
    ].join('|');
    if (chave !== chaveRenderizada) {
      chaveRenderizada = chave;
      caixa.innerHTML = cartaoHTML(estado, celebrandoAgora);
      return true;
    }
    // Mesmo estado: só mexe nos números (sem matar animação nenhuma).
    const restante = caixa.querySelector('[data-contagem-restante]');
    if (restante && (estado.tipo === 'turno' || estado.tipo === 'antes')) {
      restante.textContent = formatarRestante(estado.restanteMs);
    }
    const pctEl = caixa.querySelector('[data-contagem-pct]');
    if (pctEl && 'pct' in estado) pctEl.textContent = `${Math.round(estado.pct * 100)}%`;
    const anel = caixa.querySelector<SVGCircleElement>('[data-contagem-anel]');
    if (anel && 'pct' in estado) {
      anel.style.strokeDashoffset = String(CIRC * (1 - clamp01(estado.pct)));
    }
    const barra = caixa.querySelector<HTMLElement>('[data-contagem-barra]');
    if (barra && 'pct' in estado) barra.style.width = `${(clamp01(estado.pct) * 100).toFixed(1)}%`;
    return true;
  };

  atualizar();
  const relogio = setInterval(() => {
    if (document.visibilityState !== 'visible') return;
    if (!atualizar()) clearInterval(relogio);
  }, 1000);
  const aoVoltar = () => {
    if (document.visibilityState === 'visible') atualizar();
  };
  document.addEventListener('visibilitychange', aoVoltar);
  window.addEventListener('focus', aoVoltar);
  // Limpeza preguiçosa: quando a caixa sai da tela, o próximo tick para
  // o relógio e solta os ouvintes.
  const vigia = setInterval(() => {
    if (!caixa.isConnected) {
      clearInterval(relogio);
      clearInterval(vigia);
      document.removeEventListener('visibilitychange', aoVoltar);
      window.removeEventListener('focus', aoVoltar);
    }
  }, 5000);
}
