// Área do admin — painel de controle do Escala Fácil.
// O acesso de verdade é decidido no banco: as RPCs admin_* só retornam
// dados se o e-mail do JWT estiver em public.admins (ver migração
// 20261217020000). Aqui a gente só mostra/esconde a porta.
import { supabase, supabaseUrl, supabaseAnonKey } from './supabase';
import { restPainel, tokenSalvo, ehMigracaoFaltando, type Resposta } from './consultar';

const CONFIG_REST = { baseUrl: supabaseUrl, anonKey: supabaseAnonKey };
import { modeloPorId, infoDoDia, hoje, formatarCompleto, formatarDia, formatarMes, proximasFolgas, diasAteFolga, somarDias, isoDe, type Escala } from './escala';
import type { Session } from '@supabase/supabase-js';
import { formatarMinutos, formatarMinutosComSinal, lerHoras } from './banco';

/** E-mails que enxergam o link "Admin" mesmo antes da migração rodar. */
const EMAILS_ADMIN = ['eclesia082@gmail.com'];

export function emailEhAdmin(email: string | undefined): boolean {
  return !!email && EMAILS_ADMIN.includes(email.trim().toLowerCase());
}

/** Pergunta ao banco (RPC eh_admin) via proxy same-origin (fallback direto), sem getSession. */
export async function verificarAdmin(session: Session): Promise<boolean> {
  if (!supabase) return false;
  const { data, error } = await restPainel<boolean>(
    CONFIG_REST, 'rpc/eh_admin', session.access_token || tokenSalvo(), 5_000,
    'admin: verificarAdmin', {},
  );
  if (!error && typeof data === 'boolean') return data;
  return emailEhAdmin(session.user.email);
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

interface Colaborador {
  user_id: string;
  nome: string;
  email: string;
  criado_em: string;
  ultimo_acesso: string | null;
  email_confirmado: boolean;
  modelo: string | null;
  etapa: number | null;
  data_inicio: string | null;
  escala_criada_em: string | null;
  escala_atualizada_em: string | null;
  total_marcacoes: number;
  banco_horas: number;
  eventos: number;
  turma: string | null;
  eh_admin: boolean;
  saldo_banco_minutos?: number | null;
}

interface Resumo {
  total_usuarios: number;
  novos_7d: number;
  novos_30d: number;
  ativos_7d: number;
  com_escala: number;
  sem_escala: number;
  total_marcacoes: number;
  cadastros_por_dia: Array<{ dia: string; total: number }>;
  cadastros_por_semana: Array<{ semana: string; total: number }>;
  modelos: Array<{ modelo: string; total: number }>;
  marcacoes_por_tipo: Array<{ tipo: string; total: number }>;
}

interface Plano {
  id: string;
  nome: string;
  descricao: string;
  preco_centavos: number;
  moeda: string;
  ativo: boolean;
}

interface EspacoAnuncio {
  id: string;
  nome: string;
  rede: string;
  ativo: boolean;
}

const CORES = ['#c24e1f', '#14665a', '#f2a65a', '#7c4a12', '#2d8a7a', '#e8871e'];
const fmtData = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
const fmtDataHora = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
});
const fmtDiaCurto = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' });

function dataBR(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return fmtData.format(d).replace('.', '');
}
function dataHoraBR(iso: string | null): string {
  if (!iso) return 'nunca entrou';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return fmtDataHora.format(d).replace('.', '');
}
/**
 * Rótulo curto de um dia vindo do banco. ATENÇÃO (bug v12, 17/12/2026):
 * generate_series no Postgres devolve timestamp, então `dia` chega como
 * "2026-12-17T00:00:00" — e `${dia}T12:00:00` vira data inválida, fazendo
 * Intl.format lançar RangeError e matar o render inteiro em silêncio.
 * Aqui normalizamos para yyyy-mm-dd antes de montar a data.
 */
function rotuloDia(dia: string): string {
  const iso = String(dia ?? '').slice(0, 10);
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso || '—';
  return fmtDiaCurto.format(d).replace('.', '');
}
function nomeModelo(id: string | null): string {
  if (!id) return 'sem escala';
  // modelo personalizado vem como JSON: "personalizada:[{t,f},...]"
  if (id === 'personalizada' || id.startsWith('personalizada:')) return 'Personalizada';
  try { return modeloPorId(id).nome; } catch { return id; }
}

/**
 * Normaliza a lista vinda do banco (v14): bigint pode vir como string,
 * datas podem vir com/sem hora, nome/modelo podem vir nulos. Nada aqui
 * pode derrubar o render da tabela.
 */
function normalizarColaboradores(bruto: unknown): Colaborador[] {
  if (!Array.isArray(bruto)) {
    throw new Error(`resposta inesperada da lista (tipo ${bruto === null ? 'null' : typeof bruto})`);
  }
  const texto = (v: unknown, padrao = ''): string =>
    typeof v === 'string' ? v : v == null ? padrao : String(v);
  const textoOuNulo = (v: unknown): string | null => {
    const t = texto(v).trim();
    return t ? t : null;
  };
  const numero = (v: unknown): number => {
    const n = Number(v ?? 0);
    return Number.isFinite(n) ? n : 0;
  };
  const dataOuNula = (v: unknown): string | null => {
    const t = textoOuNulo(v);
    if (!t) return null;
    return Number.isNaN(new Date(t).getTime()) ? null : t;
  };
  return bruto.map((item, i) => {
    const c = (item ?? {}) as Record<string, unknown>;
    const email = texto(c.email, 'sem e-mail');
    return {
      user_id: texto(c.user_id, `sem-id-${i}`),
      nome: texto(c.nome).trim() || email.split('@')[0] || 'Colaborador',
      email,
      criado_em: dataOuNula(c.criado_em) ?? '',
      ultimo_acesso: dataOuNula(c.ultimo_acesso),
      email_confirmado: c.email_confirmado === true,
      modelo: textoOuNulo(c.modelo),
      etapa: c.etapa == null ? null : Math.trunc(numero(c.etapa)),
      data_inicio: dataOuNula(c.data_inicio)?.slice(0, 10) ?? null,
      escala_criada_em: dataOuNula(c.escala_criada_em),
      escala_atualizada_em: dataOuNula(c.escala_atualizada_em),
      total_marcacoes: numero(c.total_marcacoes),
      banco_horas: numero(c.banco_horas),
      eventos: numero(c.eventos),
      turma: ['A', 'B', 'C', 'ADM'].includes(texto(c.turma).toUpperCase())
        ? texto(c.turma).toUpperCase() : null,
      eh_admin: c.eh_admin === true,
    };
  });
}
function iniciais(nome: string): string {
  const partes = nome.trim().split(/\s+/);
  return ((partes[0]?.[0] ?? '?') + (partes.length > 1 ? partes[partes.length - 1][0] : '')).toUpperCase();
}

// ---------- gráficos SVG próprios, com animação de entrada ----------

function graficoArea(serie: Array<{ rotulo: string; total: number }>): string {
  // v16: curva suave + média móvel de 7 dias + pico anotado + hoje pulsante.
  const W = 760, H = 268, PAD = { t: 30, r: 18, b: 34, l: 38 };
  const maxBruto = Math.max(1, ...serie.map((p) => p.total));
  const max = maxBruto + Math.max(1, Math.ceil(maxBruto * 0.18));
  const x = (i: number) => PAD.l + (i / Math.max(1, serie.length - 1)) * (W - PAD.l - PAD.r);
  const y = (v: number) => PAD.t + (1 - v / max) * (H - PAD.t - PAD.b);
  const pontos = serie.map((p, i) => [x(i), y(p.total)] as const);
  // Catmull-Rom -> Bézier cúbica: curva orgânica sem serrilhado.
  const suave = (pts: ReadonlyArray<readonly [number, number]>): string => {
    if (pts.length < 3) return pts.map(([px, py], i) => `${i === 0 ? 'M' : 'L'}${px.toFixed(1)},${py.toFixed(1)}`).join(' ');
    let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
      const c1x = p1[0] + (p2[0] - p0[0]) / 6, c1y = p1[1] + (p2[1] - p0[1]) / 6;
      const c2x = p2[0] - (p3[0] - p1[0]) / 6, c2y = p2[1] - (p3[1] - p1[1]) / 6;
      d += ` C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
    }
    return d;
  };
  const linha = suave(pontos);
  const base = H - PAD.b;
  const area = `${linha} L${x(serie.length - 1).toFixed(1)},${base} L${x(0).toFixed(1)},${base} Z`;
  // média móvel de 7 dias
  const media = serie.map((_, i) => {
    const janela = serie.slice(Math.max(0, i - 6), i + 1);
    return janela.reduce((soma, p) => soma + p.total, 0) / janela.length;
  });
  const linhaMedia = suave(media.map((v, i) => [x(i), y(v)] as const));
  const grade = [0, 0.25, 0.5, 0.75, 1].map((f) => {
    const gy = y(maxBruto * f);
    return `<line x1="${PAD.l}" x2="${W - PAD.r}" y1="${gy.toFixed(1)}" y2="${gy.toFixed(1)}" class="graf-grade"/>
      <text x="${PAD.l - 9}" y="${(gy + 4).toFixed(1)}" class="graf-eixo" text-anchor="end">${Math.round(maxBruto * f)}</text>`;
  }).join('');
  const rotulos = serie
    .map((p, i) => (i % 5 === 0 || i === serie.length - 1
      ? `<text x="${x(i).toFixed(1)}" y="${H - 10}" class="graf-eixo" text-anchor="middle">${esc(p.rotulo)}</text>`
      : ''))
    .join('');
  const iPico = serie.reduce((melhor, p, i) => (p.total > serie[melhor].total ? i : melhor), 0);
  const iHoje = serie.length - 1;
  const bolinhas = pontos
    .map(([px, py], i) => {
      const destaque = i === iPico || i === iHoje;
      return `<circle class="graf-ponto${destaque ? ' destaque' : ''}" cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${destaque ? 5.5 : 3.6}"
      style="animation-delay:${(0.55 + i * 0.035).toFixed(2)}s"
      data-tip="${esc(serie[i].rotulo)}: ${serie[i].total} ${serie[i].total === 1 ? 'cadastro' : 'cadastros'}"/>`;
    })
    .join('');
  const pulsoHoje = `<circle class="graf-pulso" cx="${x(iHoje).toFixed(1)}" cy="${y(serie[iHoje].total).toFixed(1)}" r="6"/>`;
  const anotacaoPico = serie[iPico].total > 0 ? `
    <g class="graf-anotacao" style="animation-delay:1.25s">
      <rect x="${Math.min(Math.max(x(iPico) - 52, PAD.l), W - PAD.r - 104).toFixed(1)}" y="${Math.max(y(serie[iPico].total) - 34, 4).toFixed(1)}" width="104" height="24" rx="12"/>
      <text x="${Math.min(Math.max(x(iPico), PAD.l + 52), W - PAD.r - 52).toFixed(1)}" y="${(Math.max(y(serie[iPico].total) - 34, 4) + 16).toFixed(1)}" text-anchor="middle">pico · ${serie[iPico].total} em ${esc(serie[iPico].rotulo)}</text>
    </g>` : '';
  const total30 = serie.reduce((soma, p) => soma + p.total, 0);
  return `<div class="grafico" data-grafico>
    <div class="graf-legenda">
      <span><i class="graf-amostra linha"></i>cadastros por dia</span>
      <span><i class="graf-amostra media"></i>média de 7 dias</span>
      <span class="graf-total">${total30} no período</span>
    </div>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Cadastros nos últimos 30 dias">
      <defs>
        <linearGradient id="grad-area" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#e8871e" stop-opacity=".5"/>
          <stop offset=".55" stop-color="#f2a65a" stop-opacity=".18"/>
          <stop offset="1" stop-color="#f2a65a" stop-opacity=".02"/>
        </linearGradient>
        <linearGradient id="grad-linha" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stop-color="#14665a"/>
          <stop offset=".55" stop-color="#2d8a7a"/>
          <stop offset="1" stop-color="#e8871e"/>
        </linearGradient>
      </defs>
      ${grade}
      <path class="graf-area" d="${area}" fill="url(#grad-area)"/>
      <path class="graf-media" d="${linhaMedia}" pathLength="100"/>
      <path class="graf-linha" d="${linha}" pathLength="100" stroke="url(#grad-linha)"/>
      ${pulsoHoje}${bolinhas}${anotacaoPico}${rotulos}
    </svg>
    <div class="graf-tip" hidden></div>
  </div>`;
}

function graficoBarras(itens: Array<{ rotulo: string; total: number }>): string {
  const max = Math.max(1, ...itens.map((i) => i.total));
  if (!itens.length) return '<p class="muted">Nenhuma escala configurada ainda.</p>';
  return `<div class="barras">${itens.map((item, i) => `
    <div class="barra-linha" data-tip="${esc(item.rotulo)}: ${item.total}">
      <span class="barra-rotulo">${esc(item.rotulo)}</span>
      <span class="barra-trilha"><span class="barra-preenchida"
        style="--largura:${Math.max(3, (item.total / max) * 100)}%;background:${CORES[i % CORES.length]};animation-delay:${(i * 0.12).toFixed(2)}s"></span></span>
      <strong class="barra-valor">${item.total}</strong>
    </div>`).join('')}</div>`;
}

function graficoDonut(itens: Array<{ rotulo: string; total: number }>): string {
  const total = itens.reduce((s, i) => s + i.total, 0);
  if (!total) return '<p class="muted">Nenhuma marcação feita ainda.</p>';
  const R = 70, C = 2 * Math.PI * R;
  let acumulado = 0;
  const fatias = itens.map((item, i) => {
    const fracao = item.total / total;
    const fatia = `<circle class="donut-fatia" cx="90" cy="90" r="${R}" fill="none"
      stroke="${CORES[i % CORES.length]}" stroke-width="26"
      stroke-dasharray="${(fracao * C).toFixed(1)} ${C.toFixed(1)}"
      stroke-dashoffset="${(-acumulado * C).toFixed(1)}"
      style="animation-delay:${(i * 0.25).toFixed(2)}s"
      data-tip="${esc(item.rotulo)}: ${item.total} (${Math.round(fracao * 100)}%)"/>`;
    acumulado += fracao;
    return fatia;
  }).join('');
  return `<div class="donut-wrap" data-grafico>
    <svg viewBox="0 0 180 180" class="donut" role="img" aria-label="Marcações por tipo">
      <circle cx="90" cy="90" r="${R}" fill="none" stroke="#e3ddd0" stroke-width="26"/>
      <g transform="rotate(-90 90 90)">${fatias}</g>
      <text x="90" y="86" class="donut-total" text-anchor="middle">${total}</text>
      <text x="90" y="108" class="donut-rotulo" text-anchor="middle">marcações</text>
    </svg>
    <ul class="donut-legenda">${itens.map((item, i) => `
      <li><i style="background:${CORES[i % CORES.length]}"></i>${esc(item.rotulo)}
        <strong>${item.total}</strong></li>`).join('')}</ul>
    <div class="graf-tip" hidden></div>
  </div>`;
}

function ligarTooltips(raiz: HTMLElement) {
  raiz.querySelectorAll<HTMLElement>('[data-tip]').forEach((el) => {
    const caixa = el.closest('[data-grafico]') as HTMLElement | null;
    const tip = caixa?.querySelector<HTMLElement>('.graf-tip');
    if (!caixa || !tip) return;
    const mostrar = (ev: Event) => {
      tip.textContent = el.dataset.tip ?? '';
      tip.hidden = false;
      const r = caixa.getBoundingClientRect();
      const alvo = (el as unknown as SVGGraphicsElement).getBoundingClientRect?.() ?? r;
      const toque = (ev as TouchEvent).touches?.[0];
      const px = toque ? toque.clientX : alvo.left + alvo.width / 2;
      const py = toque ? toque.clientY : alvo.top;
      tip.style.left = `${Math.min(Math.max(px - r.left, 56), r.width - 56)}px`;
      tip.style.top = `${py - r.top - 10}px`;
    };
    el.addEventListener('mouseenter', mostrar);
    el.addEventListener('click', mostrar);
    el.addEventListener('mouseleave', () => { tip.hidden = true; });
  });
}

function contarAte(el: HTMLElement, alvo: number) {
  const reduzido = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduzido || alvo === 0) { el.textContent = String(alvo); return; }
  const inicio = performance.now();
  const duracao = 900;
  const passo = (agora: number) => {
    const p = Math.min(1, (agora - inicio) / duracao);
    el.textContent = String(Math.round(alvo * (1 - Math.pow(1 - p, 3))));
    if (p < 1) requestAnimationFrame(passo);
  };
  requestAnimationFrame(passo);
}

// ---------- tela ----------

export interface ContextoAdmin {
  cabecalho: (extra?: string) => string;
  rodape: () => string;
  botaoSair: () => string;
  ligarSair: () => void;
  voltar: () => void;
}

// Trava anti-reentrada: SIGNED_IN repetido (foco/visibilidade), boot e
// clique podem chamar telaAdmin várias vezes; cada chamada resetava o
// skeleton e o prazo de 10s, dando a sensação de "abrindo…" infinito.
let painelCarregandoPara: string | null = null;
// Timer de segurança da abertura atual, para o catch externo poder
// cancelá-lo ao mostrar o erro de render (senão ele sobrescreveria a
// tela de erro 20s depois com "demorou demais").
let timerSegurancaPainel: number | undefined;
let contadorPainel: number | undefined;
export const VERSAO_PAINEL = 'painel-v20-sidebar-banco';


/**
 * Chamada REST do painel com o token já em memória, via proxy same-origin.
 * SEM refresh automático em 401 (v12): o refresh podia pendurar e segurar
 * a etapa inteira. Token vencido vira erro claro "sessão expirada".
 * Retorna também status HTTP e duração, para o diagnóstico visível.
 */
export interface RespostaPainel<T> extends Resposta<T> {
  status?: number;
  ms: number;
  caminho: string;
}

async function chamarPainel<T>(
  session: Session,
  caminho: string,
  corpo: unknown,
  restante: () => number,
  rotulo: string,
  maxMs = 12_000,
): Promise<RespostaPainel<T>> {
  const limite = Math.min(maxMs, restante());
  const token = session.access_token || tokenSalvo();
  const t0 = Date.now();
  const resp = await restPainel<T>(CONFIG_REST, caminho, token, limite, rotulo, corpo);
  const ms = Date.now() - t0;
  console.info('[admin]', caminho, '->', resp.status ?? (resp.error?.timeout ? 'timeout' : 'sem status'), `${ms}ms`);
  return { ...resp, ms, caminho };
}

/**
 * Entrada pública com try/catch em volta de TUDO (v13): exceção no render
 * nunca mais é engolida deixando o skeleton até o timer de 20s — vira
 * tela de erro visível com a mensagem, na hora.
 */
export async function telaAdmin(
  app: HTMLElement, session: Session, ctx: ContextoAdmin, forcar = false,
) {
  try {
    await telaAdminInterna(app, session, ctx, forcar);
  } catch (e) {
    console.error('[admin] exceção no painel:', e);
    painelCarregandoPara = null;
    window.clearTimeout(timerSegurancaPainel);
    window.clearInterval(contadorPainel);
    const msg = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    app.innerHTML = `${ctx.cabecalho(ctx.botaoSair())}
    <main class="admin">
      <section class="cartao estreito admin-negado">
        <p class="kicker">Área do admin</p>
        <h2>Erro ao montar o painel</h2>
        <p class="muted">Os dados chegaram, mas algo quebrou na montagem da tela.
        Toque em “Tentar de novo”; se repetir, mande um print desta tela.</p>
        <p class="muted"><small>${esc(msg)} · ${VERSAO_PAINEL}</small></p>
        <div class="acoes">
          <button class="btn btn-ghost" id="admin-voltar">← Voltar</button>
          <button class="btn btn-dark" id="admin-recarregar">Tentar de novo</button>
        </div>
      </section>
    </main>${ctx.rodape()}`;
    ctx.ligarSair();
    document.getElementById('admin-voltar')?.addEventListener('click', ctx.voltar);
    document.getElementById('admin-recarregar')?.addEventListener('click', () => {
      void telaAdmin(app, session, ctx, true);
    });
  }
}

async function telaAdminInterna(
  app: HTMLElement, session: Session, ctx: ContextoAdmin, forcar = false,
) {
  if (!forcar && painelCarregandoPara === session.user.id) {
    console.warn('[admin] abertura duplicada ignorada (painel já carregando)');
    return;
  }
  painelCarregandoPara = session.user.id;
  // v13: sem guarda de geração descartando resultado válido. A trava
  // anti-reentrada acima já impede aberturas duplicadas; se um retry
  // forçado acontecer, a última abertura simplesmente redesenha.
  const vigente = () => true;
  // Prazo GLOBAL do painel: 10s no total (eh_admin + dados), não por chamada.
  const inicio = Date.now();
  const prazoFinal = inicio + 20_000;
  const restante = () => Math.max(1, prazoFinal - Date.now());
  let etapa = 'iniciando';
  const marcarEtapa = (nova: string) => {
    etapa = nova;
    const el = document.getElementById('admin-etapa');
    if (el) el.textContent = nova;
    console.info('[admin] etapa:', nova, `${Math.floor((Date.now() - inicio) / 1000)}s`);
  };
  // Diagnóstico visível (v12): cada etapa concluída aparece no skeleton
  // com status HTTP e ms — o print mostra exatamente onde parou.
  const diagnostico: string[] = [];
  const registrarDiag = (linha: string) => {
    diagnostico.push(linha);
    const el = document.getElementById('admin-diagnostico');
    if (el) el.innerHTML = diagnostico.map((d) => `<li>${esc(d)}</li>`).join('');
    console.info('[admin] diag:', linha);
  };
  const diagResp = <T,>(rotulo: string, resp: RespostaPainel<T>) => {
    const status = resp.status ?? (resp.error?.timeout ? 'timeout' : 'erro de rede');
    registrarDiag(`${rotulo} → HTTP ${status} em ${resp.ms}ms${resp.error ? ` (${resp.error.message})` : ''}`);
  };
  const diagHtml = () => diagnostico.length
    ? `<p class="muted"><small>Diagnóstico: ${diagnostico.map(esc).join(' · ')}</small></p>` : '';
  let encerrado = false;
  console.info('[admin]', VERSAO_PAINEL, 'abrindo painel para', session.user.email);
  const moldura = (conteudo: string) => {
    app.innerHTML = `${ctx.cabecalho(ctx.botaoSair())}
    <main class="admin">${conteudo}</main>${ctx.rodape()}`;
    ctx.ligarSair();
    document.getElementById('admin-voltar')?.addEventListener('click', ctx.voltar);
  };
  const encerrar = () => {
    encerrado = true;
    if (painelCarregandoPara === session.user.id) painelCarregandoPara = null;
    window.clearTimeout(relogioSeguranca);
    window.clearInterval(contador);
  };
  // TIMER DE SEGURANÇA independente de qualquer promise: se em 10s a tela
  // ainda estiver no skeleton, força o erro. Mesmo que fetch/refresh/race
  // travem por baixo, o usuário nunca fica preso no "abrindo…".
  const relogioSeguranca = timerSegurancaPainel = window.setTimeout(() => {
    if (encerrado) return;
    console.error('[admin] timer de segurança disparou na etapa:', etapa);
    encerrar();
    moldura(`
      <section class="cartao estreito admin-negado">
        <p class="kicker">Área do admin</p>
        <h2>O painel demorou demais</h2>
        <p class="muted">Passaram 20 segundos na etapa “${esc(etapa)}” sem o banco
        concluir. Toque em “Tentar de novo”; se repetir, feche e reabra o app
        para pegar a versão mais nova.</p>
        ${diagHtml()}
        <p class="muted"><small>${VERSAO_PAINEL}</small></p>
        <div class="acoes">
          <button class="btn btn-ghost" id="admin-voltar">← Voltar</button>
          <button class="btn btn-dark" id="admin-recarregar">Tentar de novo</button>
        </div>
      </section>`);
    document.getElementById('admin-recarregar')?.addEventListener('click', () => {
      void telaAdmin(app, session, ctx, true);
    });
  }, 20_000);
  const contador = contadorPainel = window.setInterval(() => {
    const el = document.getElementById('admin-tempo');
    if (el) el.textContent = `${Math.floor((Date.now() - inicio) / 1000)}s`;
  }, 500);

  // Skeleton elegante enquanto o banco responde — nunca tela morta.
  moldura(`
    <section class="admin-hero admin-skeleton" aria-busy="true" aria-label="Abrindo o painel">
      <p class="eyebrow"><span class="dot"></span> painel administrativo</p>
      <div class="skel skel-titulo"></div>
      <div class="skel skel-titulo curta"></div>
      <p class="admin-abrindo"><span class="admin-spinner" aria-hidden="true"></span>
        Abrindo o painel… <span id="admin-etapa">verificando acesso</span>. <span id="admin-tempo">0s</span> <small>(${VERSAO_PAINEL})</small></p>
      <ul class="admin-diagnostico" id="admin-diagnostico" aria-label="Diagnóstico das etapas"></ul>
      <div class="stats admin-stats">
        <div class="stat admin-kpi"><span class="skel skel-num"></span><span class="skel skel-rotulo"></span></div>
        <div class="stat admin-kpi"><span class="skel skel-num"></span><span class="skel skel-rotulo"></span></div>
        <div class="stat admin-kpi"><span class="skel skel-num"></span><span class="skel skel-rotulo"></span></div>
        <div class="stat admin-kpi"><span class="skel skel-num"></span><span class="skel skel-rotulo"></span></div>
      </div>
      <div class="skel skel-cartao"></div>
    </section>`);

  const telaErro = (titulo: string, texto: string) => {
    encerrar();
    moldura(`
      <section class="cartao estreito admin-negado">
        <p class="kicker">Área do admin</p>
        <h2>${titulo}</h2>
        <p class="muted">${texto}</p>
        ${diagHtml()}
        <div class="acoes">
          <button class="btn btn-ghost" id="admin-voltar">← Voltar</button>
          <button class="btn btn-dark" id="admin-recarregar">Tentar de novo</button>
        </div>
      </section>`);
    document.getElementById('admin-recarregar')?.addEventListener('click', () => {
      void telaAdmin(app, session, ctx, true);
    });
  };

  if (!supabase) {
    telaErro('Painel indisponível',
      'O app não está conectado ao Supabase neste endereço. Confira as variáveis de ambiente do deploy e tente de novo.');
    return;
  }

  // Porta de verdade: o banco decide. Com tempo limite: se a rede travar,
  // cai no estado de erro com "Tentar de novo" em vez de girar para sempre.
  marcarEtapa('verificando acesso (eh_admin)');
  const respAdmin = await chamarPainel<boolean>(
    session, 'rpc/eh_admin', {}, restante, 'admin: eh_admin',
  );
  diagResp('eh_admin', respAdmin);
  const { data: souAdmin, error: erroAdmin } = respAdmin;
  if (!vigente()) return;
  if (respAdmin.status === 401) {
    telaErro('Sessão expirada',
      'Sua sessão expirou. Saia e entre de novo para abrir o painel.');
    return;
  }
  console.info('[admin] eh_admin ->', souAdmin, erroAdmin ? `erro ${erroAdmin.code ?? ''} ${erroAdmin.message}` : 'ok');
  const migracaoFaltando = ehMigracaoFaltando(erroAdmin);
  if (erroAdmin && !migracaoFaltando) {
    telaErro('Não consegui abrir o painel',
      erroAdmin.timeout
        ? 'O banco não respondeu em 20 segundos. Pode ser a conexão ou o serviço de login do Supabase lento para acordar. Confira a internet e tente de novo; se persistir, confira se você já rodou <code>20261217020000_admin_e_monetizacao.sql</code> no SQL Editor. Depois toque em “Tentar de novo”.'
        : `O banco respondeu com um erro: ${esc(erroAdmin.message)}. Tente de novo em instantes.`);
    return;
  }
  if (!migracaoFaltando && souAdmin !== true) {
    encerrar();
    moldura(`
      <section class="cartao estreito admin-negado">
        <p class="kicker">Área do admin</p>
        <h2>Acesso negado</h2>
        <p class="muted">Esta área é só para quem administra o Escala Fácil.
        Sua conta (${esc(session.user.email ?? '')}) não está na lista de administradores.</p>
        <div class="acoes"><span></span>
          <button class="btn btn-dark" id="admin-voltar">Voltar para minha escala</button></div>
      </section>`);
    return;
  }

  if (migracaoFaltando) {
    if (!emailEhAdmin(session.user.email)) {
      encerrar();
      moldura(`
        <section class="cartao estreito admin-negado">
          <p class="kicker">Área do admin</p>
          <h2>Acesso negado</h2>
          <p class="muted">Esta área é só para quem administra o Escala Fácil.</p>
          <div class="acoes"><span></span>
            <button class="btn btn-dark" id="admin-voltar">Voltar para minha escala</button></div>
        </section>`);
      return;
    }
    encerrar();
    moldura(`
      <section class="admin-hero">
        <p class="eyebrow"><span class="dot"></span> painel administrativo</p>
        <h1>Olá, Geovane.<br />Falta <em>um passo</em> no banco.</h1>
      </section>
      <section class="cartao estreito">
        <p class="kicker">Ativar o painel</p>
        <h2>Rode a migração do admin</h2>
        <p class="muted">O painel já está pronto, mas o banco ainda não conhece
        a lista de administradores. No Supabase, abra
        <strong>SQL Editor → New query</strong>, cole o arquivo
        <code>supabase/migrations/20261217020000_admin_e_monetizacao.sql</code>
        do repositório e clique em <strong>Run</strong>. Depois recarregue esta página.</p>
        <p class="muted">Ela cria a tabela de admins (com o seu e-mail), as funções
        seguras de leitura e a estrutura de planos/anúncios — sem mexer nos
        dados de ninguém.</p>
        <div class="acoes">
          <button class="btn btn-ghost" id="admin-voltar">← Voltar</button>
          <button class="btn btn-dark" id="admin-recarregar">Já rodei, recarregar</button>
        </div>
      </section>`);
    document.getElementById('admin-recarregar')?.addEventListener('click', () => {
      void telaAdmin(app, session, ctx, true);
    });
    return;
  }

  // Fluxo simples (v12): eh_admin → admin_resumo → renderiza →
  // colaboradores e monetização em background. Sem RPC única antes do
  // resumo e sem refresh: cada etapa a menos é um lugar a menos para
  // pendurar (admin_resumo no SQL Editor retorna instantâneo).
  marcarEtapa('buscando resumo (admin_resumo)');
  const resumoResp = await chamarPainel<Resumo>(session, 'rpc/admin_resumo', {}, restante, 'admin: admin_resumo');
  diagResp('admin_resumo', resumoResp);
  if (!vigente()) return;
  if (resumoResp.status === 401) {
    telaErro('Sessão expirada',
      'Sua sessão expirou. Saia e entre de novo para abrir o painel.');
    return;
  }
  const colabResp: Resposta<Colaborador[]> = { data: [], error: null };
  const planosResp: Resposta<Plano[]> = { data: [], error: null };
  const anunciosResp: Resposta<EspacoAnuncio[]> = { data: [], error: null };
  let colaboradoresPendentes = true;
  const veioUnico = false;
  console.info('[admin] dados ->',
    resumoResp.error ? `resumo erro ${resumoResp.error.code ?? ''} ${resumoResp.error.message}` : 'resumo ok',
    colabResp.error ? `colaboradores erro ${colabResp.error.code ?? ''} ${colabResp.error.message}` : `${colabResp.data?.length ?? 0} colaboradores`);

  const erroDados = resumoResp.error;
  if (erroDados || !resumoResp.data) {
    if (ehMigracaoFaltando(erroDados)) {
      telaErro('Falta um passo no banco',
        'As funções do painel ainda não existem no Supabase. Abra <strong>SQL Editor → New query</strong>, cole o arquivo <code>supabase/migrations/20261217020000_admin_e_monetizacao.sql</code> do repositório, clique em <strong>Run</strong> e depois em “Tentar de novo”.');
    } else {
      telaErro('Não consegui carregar o painel',
        erroDados?.timeout
          ? 'O banco não respondeu dentro do prazo de 20 segundos do painel. Pode ser a conexão ou o Supabase lento para responder. Confira a internet e tente de novo.'
          : esc(erroDados?.message ?? 'Erro inesperado ao buscar os dados.'));
    }
    return;
  }

  const resumo = resumoResp.data as Resumo;
  let colaboradores = (colabResp.data ?? []) as Colaborador[];
  const planos = (planosResp.data ?? []) as Plano[];
  const anuncios = (anunciosResp.data ?? []) as EspacoAnuncio[];
  const primeiroNome = (colaboradores.find((c) => c.email === session.user.email)?.nome ?? 'Geovane').split(' ')[0];

  const serieDias = (resumo.cadastros_por_dia ?? []).map((p) => ({
    rotulo: rotuloDia(p.dia),
    total: Number(p.total ?? 0),
  }));
  const itensModelos = (resumo.modelos ?? []).map((m) => ({ rotulo: nomeModelo(m.modelo), total: Number(m.total ?? 0) }));
  const itensMarcacoes = (resumo.marcacoes_por_tipo ?? []).map((m) => ({
    rotulo: m.tipo === 'banco_horas' ? 'Banco de horas' : 'Eventos',
    total: Number(m.total ?? 0),
  }));

  const kpi = (valor: number, rotulo: string, detalhe: string) => `
    <div class="stat admin-kpi"><span class="stat-num" data-contar="${valor}">0</span>
      <span class="stat-rotulo">${rotulo}</span><small class="kpi-detalhe">${detalhe}</small></div>`;

  encerrar();
  moldura(`
    <section class="admin-hero">
      <p class="eyebrow"><span class="dot"></span> painel administrativo · ${esc(formatarCompleto(hoje()))}</p>
      <h1>Olá, ${esc(primeiroNome)}.<br />O Escala Fácil <em>em números.</em></h1>
      <p class="sub">Quem está usando, como a base cresce e o terreno pronto
      para anúncios e modo pago quando você decidir ligar.</p>
      <div class="stats admin-stats">
        ${kpi(resumo.total_usuarios, 'colaboradores cadastrados', `+${resumo.novos_30d} nos últimos 30 dias`)}
        ${kpi(resumo.novos_7d, 'novos nesta semana', `${resumo.ativos_7d} entraram nos últimos 7 dias`)}
        ${kpi(resumo.com_escala, 'escalas configuradas', resumo.sem_escala ? `${resumo.sem_escala} ainda sem montar` : 'todo mundo já montou')}
        ${kpi(resumo.total_marcacoes, 'marcações no calendário', 'banco de horas e eventos')}
      </div>
    </section>

    <section class="admin-grade">
      <article class="cartao admin-cartao admin-cartao-largo">
        <p class="kicker">Crescimento</p>
        <h2>Cadastros por dia <small class="muted">(30 dias)</small></h2>
        ${graficoArea(serieDias)}
      </article>
      <article class="cartao admin-cartao">
        <p class="kicker">Modelos de escala</p>
        <h2>O que o pessoal usa</h2>
        ${graficoBarras(itensModelos)}
      </article>
      <article class="cartao admin-cartao">
        <p class="kicker">Marcações</p>
        <h2>Banco de horas × eventos</h2>
        ${graficoDonut(itensMarcacoes)}
      </article>
    </section>

    <section class="secao admin-mapa">
      <p class="kicker">Gestão de escalados</p>
      <h2>Mapa de escala <em>por turno</em></h2>
      <p class="sub">Folgas de todo mundo num lugar só, com a cobertura de cada
      dia. Dia bom de cobertura é dia de agendar banco de horas — toque na
      célula e ele aparece no calendário do colaborador.</p>
      <div id="mapa-corpo"><p class="admin-abrindo"><span class="admin-spinner" aria-hidden="true"></span> Montando o mapa…</p></div>
    </section>

    <section class="secao admin-admins">
      <p class="kicker">Administradores</p>
      <h2>Quem pode <em>administrar</em></h2>
      <div id="admins-corpo"><p class="admin-abrindo"><span class="admin-spinner" aria-hidden="true"></span> Carregando administradores…</p></div>
    </section>

    <section class="secao admin-banco">
      <p class="kicker">Banco de horas</p>
      <h2>Saldo dos <em>colaboradores</em></h2>
      <div id="banco-admin-corpo"><p class="admin-abrindo"><span class="admin-spinner" aria-hidden="true"></span> Carregando saldos…</p></div>
    </section>

    <section class="secao admin-colaboradores">
      <p class="kicker">Colaboradores</p>
      <div class="cal-topo">
        <h2>Quem está usando <small class="muted" id="admin-colab-total">${colaboradoresPendentes ? '(carregando…)' : `(${colaboradores.length})`}</small></h2>
        <div class="admin-ferramentas">
          <input type="search" id="admin-busca" placeholder="Buscar nome ou e-mail…" aria-label="Buscar colaborador" />
          <select id="admin-filtro-turma" aria-label="Filtrar por turma">
            <option value="TODAS">Todas as turmas</option>
            <option value="A">Turno A</option><option value="B">Turno B</option>
            <option value="C">Turno C</option><option value="ADM">Adm</option>
            <option value="SEM">Sem turma</option>
          </select>
          <select id="admin-ordenar" aria-label="Ordenar colaboradores">
            <option value="recentes">Mais recentes</option>
            <option value="nome">Nome (A–Z)</option>
            <option value="acesso">Último acesso</option>
            <option value="marcacoes">Mais marcações</option>
          </select>
        </div>
      </div>
      <div id="admin-colab-status">${colaboradoresPendentes
        ? '<p class="admin-abrindo"><span class="admin-spinner" aria-hidden="true"></span> Carregando colaboradores em segundo plano… os números acima já estão valendo.</p>'
        : ''}</div>
      <div class="admin-tabela-wrap">
        <table class="admin-tabela">
          <thead><tr>
            <th>Colaborador</th><th>Turma</th><th>Saldo banco</th><th>Escala</th><th>Cadastro</th>
            <th>Último acesso</th><th>Marcações</th><th></th>
          </tr></thead>
          <tbody id="admin-corpo"></tbody>
        </table>
        <p class="muted admin-vazio" id="admin-vazio" hidden>Ninguém encontrado com essa busca.</p>
      </div>
      <div class="admin-cartoes" id="admin-cartoes" aria-label="Colaboradores"></div>
      <p class="muted admin-vazio admin-vazio-cartao" id="admin-vazio-cartao" hidden>Ninguém encontrado com essa busca.</p>
      <p class="muted cal-dica">Toque num colaborador para ver os detalhes.</p>
    </section>

    <section class="secao admin-monetizacao">
      <p class="kicker">Monetização · em breve</p>
      <h2>Ads e modo pago, <em>terreno pronto</em></h2>
      <p class="sub">A estrutura de dados já existe no banco (planos, assinaturas
      e espaços de anúncio), tudo desligado. Quando quiser, é ligar — sem
      retrabalho e sem cobrar ninguém antes da hora.</p>
      <div class="admin-grade">
        <article class="cartao admin-cartao">
          <p class="kicker">Planos</p>
          <div id="monet-planos">
          ${planos.length ? planos.map((p) => `
            <div class="monet-linha">
              <span><strong>${esc(p.nome)}</strong><small>${esc(p.descricao)}</small></span>
              <span class="monet-preco">${p.preco_centavos === 0 ? 'Grátis' : `R$ ${(p.preco_centavos / 100).toFixed(2).replace('.', ',')}`}</span>
              <span class="monet-estado ${p.ativo ? 'ligado' : ''}">${p.ativo ? 'ativo' : 'em breve'}</span>
            </div>`).join('') : '<p class="muted">Planos aparecem aqui após a migração.</p>'}
          </div>
        </article>
        <article class="cartao admin-cartao">
          <p class="kicker">Espaços de anúncio</p>
          <div id="monet-anuncios">
          ${anuncios.length ? anuncios.map((a) => `
            <div class="monet-linha">
              <span><strong>${esc(a.nome)}</strong><small>${a.rede ? esc(a.rede) : 'rede ainda não definida'}</small></span>
              <span class="monet-estado ${a.ativo ? 'ligado' : ''}">${a.ativo ? 'ligado' : 'desligado'}</span>
            </div>`).join('') : '<p class="muted">Espaços aparecem aqui após a migração.</p>'}
          </div>
          <p class="muted monet-nota">Nenhum anúncio é exibido hoje. Ligar um espaço
          aqui no futuro não muda nada para quem já usa, até você aprovar.</p>
        </article>
      </div>
    </section>

    <div class="acoes fim">
      <button class="btn btn-ghost" id="admin-voltar">← Voltar para minha escala</button>
      <button class="btn btn-ghost" id="admin-atualizar">Atualizar dados</button>
    </div>
  `);

  app.querySelectorAll<HTMLElement>('[data-contar]').forEach((el) =>
    contarAte(el, Number(el.dataset.contar ?? 0)));
  ligarTooltips(app);
  document.getElementById('admin-atualizar')?.addEventListener('click', () => {
    void telaAdmin(app, session, ctx, true);
  });

  // tabela com busca + ordenação
  const corpo = document.getElementById('admin-corpo') as HTMLTableSectionElement;
  const cartoes = document.getElementById('admin-cartoes') as HTMLDivElement;
  const vazioCartao = document.getElementById('admin-vazio-cartao') as HTMLParagraphElement;
  const vazio = document.getElementById('admin-vazio') as HTMLParagraphElement;
  const busca = document.getElementById('admin-busca') as HTMLInputElement;
  const ordenar = document.getElementById('admin-ordenar') as HTMLSelectElement;
  const filtroTurma = document.getElementById('admin-filtro-turma') as HTMLSelectElement;

  const desenharTabela = () => {
    try { desenharTabelaInterna(); } catch (e) {
      console.error('[admin] exceção ao desenhar tabela:', e);
      const el = document.getElementById('admin-colab-status');
      if (el) el.innerHTML = `<p class="muted">A lista chegou, mas quebrou ao montar a tabela: <small>${esc(e instanceof Error ? `${e.name}: ${e.message}` : String(e))} · ${VERSAO_PAINEL}</small></p>`;
    }
  };
  const desenharTabelaInterna = () => {
    if (colaboradoresPendentes) {
      vazio.hidden = true;
      vazioCartao.hidden = true;
      cartoes.innerHTML = Array.from({ length: 4 }, () => `
        <div class="colab-cartao" aria-hidden="true"><span class="skel skel-rotulo"></span>
        <span class="skel skel-rotulo curta"></span><span class="skel skel-rotulo"></span></div>`).join('');
      corpo.innerHTML = Array.from({ length: 4 }, () => `
        <tr aria-hidden="true"><td><span class="skel skel-rotulo"></span></td>
        <td><span class="skel skel-rotulo"></span></td>
        <td><span class="skel skel-rotulo"></span></td>
        <td><span class="skel skel-rotulo"></span></td>
        <td><span class="skel skel-rotulo"></span></td>
        <td><span class="skel skel-rotulo"></span></td>
        <td><span class="skel skel-rotulo"></span></td><td></td></tr>`).join('');
      return;
    }
    const termo = busca.value.trim().toLowerCase();
    let lista = colaboradores.filter((c) =>
      (!termo || c.nome.toLowerCase().includes(termo) || c.email.toLowerCase().includes(termo)) &&
      (filtroTurma.value === 'TODAS' || (c.turma ?? 'SEM') === filtroTurma.value));
    const totalEl = document.getElementById('admin-colab-total');
    if (totalEl) totalEl.textContent = lista.length === colaboradores.length
      ? `(${colaboradores.length})` : `(${lista.length} de ${colaboradores.length})`;
    lista = [...lista].sort((a, b) => {
      switch (ordenar.value) {
        case 'nome': return a.nome.localeCompare(b.nome, 'pt-BR');
        case 'acesso': return (b.ultimo_acesso ?? '').localeCompare(a.ultimo_acesso ?? '');
        case 'marcacoes': return b.total_marcacoes - a.total_marcacoes;
        default: return b.criado_em.localeCompare(a.criado_em);
      }
    });
    vazio.hidden = lista.length > 0;
    vazioCartao.hidden = lista.length > 0;
    corpo.innerHTML = lista.map((c) => `
      <tr data-colaborador="${c.user_id}">
        <td><span class="colab"><span class="colab-avatar">${esc(iniciais(c.nome))}</span>
          <span class="colab-texto"><strong>${esc(c.nome)}${c.email === session.user.email ? ' <span class="selo">você · admin</span>' : c.eh_admin ? ' <span class="selo">admin</span>' : ''}</strong>
          <small>${esc(c.email)}</small></span></span></td>
        <td>${chipsTurma(c)}</td>
        <td>${saldoBancoHTML(c)}</td>
        <td>${c.modelo ? esc(nomeModelo(c.modelo)) : '<span class="muted">sem escala</span>'}</td>
        <td>${dataBR(c.criado_em)}</td>
        <td>${dataHoraBR(c.ultimo_acesso)}</td>
        <td>${c.total_marcacoes}</td>
        <td class="colab-seta"><button type="button" class="colab-detalhes-btn" data-detalhes aria-label="Detalhes de ${esc(c.nome)}">→</button></td>
      </tr>`).join('');
    cartoes.innerHTML = lista.map((c) => `
      <article class="colab-cartao" data-colaborador="${c.user_id}">
        <div class="colab-cartao-topo">
          <span class="colab-avatar">${esc(iniciais(c.nome))}</span>
          <span class="colab-cartao-id">
            <strong>${esc(c.nome)}${c.email === session.user.email ? ' <span class="selo">você · admin</span>' : c.eh_admin ? ' <span class="selo">admin</span>' : ''}</strong>
            <small title="${esc(c.email)}">${esc(c.email)}</small>
          </span>
          <button type="button" class="colab-detalhes-btn" data-detalhes aria-label="Detalhes de ${esc(c.nome)}">→</button>
        </div>
        <div class="colab-cartao-selos">
          <span class="colab-selo-modelo ${c.modelo ? '' : 'sem'}">${c.modelo ? esc(nomeModelo(c.modelo)) : 'sem escala'}</span>
          ${chipsTurma(c)}
        </div>
        <div class="colab-cartao-grade">
          <div><span>Cadastro</span><strong>${dataBR(c.criado_em)}</strong></div>
          <div><span>Último acesso</span><strong>${dataHoraBR(c.ultimo_acesso)}</strong></div>
          <div><span>Marcações</span><strong>${c.total_marcacoes}</strong></div>
          <div><span>Saldo de banco</span><strong>${c.saldo_banco_minutos == null ? '—' : esc(formatarMinutos(c.saldo_banco_minutos))}</strong></div>
          <div><span>E-mail</span><strong>${c.email_confirmado ? 'confirmado' : 'não confirmado'}</strong></div>
        </div>
      </article>`).join('');
    app.querySelectorAll<HTMLElement>('[data-turma-definir]').forEach((chip) => {
      chip.addEventListener('click', (e) => {
        e.stopPropagation();
        const [userId, turma] = (chip.dataset.turmaDefinir ?? '').split('|');
        const c = colaboradores.find((x) => x.user_id === userId);
        if (c) void definirTurma(c, turma || null);
      });
    });
    app.querySelectorAll<HTMLElement>('[data-colaborador]').forEach((linha) => {
      const abrir = () => {
        const c = colaboradores.find((x) => x.user_id === linha.dataset.colaborador);
        if (c) abrirDetalhe(c, session.user.email);
      };
      linha.addEventListener('click', (e) => {
        if ((e.target as HTMLElement).closest('[data-turma-definir]')) return;
        abrir();
      });
    });
  };
  busca.addEventListener('input', desenharTabela);
  ordenar.addEventListener('change', desenharTabela);
  filtroTurma.addEventListener('change', desenharTabela);
  desenharTabela();

  // Gestão (v16): mapa/admins carregam em background; se a migração ainda
  // não rodou, as seções mostram o aviso e o painel segue normal.
  gestaoCtx = {
    session,
    colaboradores: () => colaboradores,
    redesenharLista: desenharTabela,
  };
  ligarGestao(app);
  desenharMapa();
  void carregarGestao();

  // Colaboradores em background (v10): preenchem a tabela quando
  // chegarem; falha vira aviso na seção, nunca segura o painel.
  if (colaboradoresPendentes) {
    const carregarColaboradores = async (tentativa = 1): Promise<void> => {
      const status = document.getElementById('admin-colab-status');
      if (status) {
        status.innerHTML = `<p class="admin-abrindo"><span class="admin-spinner" aria-hidden="true"></span> Carregando colaboradores em segundo plano${tentativa > 1 ? ' (tentativa 2 de 2)' : ''}… os números acima já estão valendo.</p>`;
      }
      // v14: 30s em background + 1 retry automático. O proxy agora
      // respeita o timeout pedido (antes cortava em 8s fixos e a lista,
      // mais lenta que o resumo, morria sempre no proxy_timeout).
      const prazoBg = () => 30_000;
      let resp: RespostaPainel<unknown> | null = null;
      let excecao: unknown = null;
      try {
        resp = await chamarPainel<unknown>(
          session, 'rpc/admin_colaboradores', {}, prazoBg,
          'admin: admin_colaboradores (background)', 30_000,
        );
      } catch (e) { excecao = e; }
      if (!vigente()) return;
      const elStatus = document.getElementById('admin-colab-status');
      if (resp && !resp.error && resp.data) {
        try {
          colaboradores = normalizarColaboradores(resp.data);
        } catch (e) {
          excecao = e;
          resp = { ...resp, error: { message: e instanceof Error ? e.message : String(e), code: 'render_lista' } };
        }
        if (!excecao) {
          colaboradoresPendentes = false;
          const total = document.getElementById('admin-colab-total');
          if (total) total.textContent = `(${colaboradores.length})`;
          if (elStatus) elStatus.innerHTML = '';
          desenharTabela();
          desenharMapa();
          console.info('[admin] colaboradores background:', colaboradores.length, `em ${resp.ms}ms`);
          return;
        }
      }
      const detalhe = excecao
        ? `exceção: ${excecao instanceof Error ? `${excecao.name}: ${excecao.message}` : String(excecao)}`
        : `HTTP ${resp?.status ?? (resp?.error?.timeout ? 'timeout' : 'sem status')}` +
          `${resp?.error?.code ? ` · código ${resp.error.code}` : ''}` +
          ` · ${resp?.error?.message ?? 'sem resposta'}` +
          `${resp ? ` · ${resp.ms}ms` : ''}`;
      console.warn('[admin] colaboradores background falhou (tentativa', tentativa, '):', detalhe);
      const valeRetry = tentativa < 2 && resp?.status !== 401 &&
        (excecao != null || resp?.error?.timeout === true || (resp?.status ?? 0) >= 500 || !resp);
      if (valeRetry) {
        if (elStatus) {
          elStatus.innerHTML = `<p class="muted">A lista demorou na primeira tentativa (${esc(detalhe)}). Tentando de novo automaticamente…</p>`;
        }
        await new Promise((r) => setTimeout(r, 1_500));
        if (!vigente()) return;
        return carregarColaboradores(tentativa + 1);
      }
      if (elStatus) {
        elStatus.innerHTML = `<p class="muted">${resp?.status === 401
          ? 'Sessão expirada: saia e entre de novo para carregar a lista de colaboradores.'
          : `Não consegui carregar a lista de colaboradores agora.`}
          Os números acima seguem valendo.<br />
          <small>Diagnóstico: ${esc(detalhe)} · tentativa ${tentativa} de 2 · ${VERSAO_PAINEL}</small>
          <button class="btn btn-ghost" id="admin-colab-retry" type="button">Tentar de novo</button></p>`;
        document.getElementById('admin-colab-retry')
          ?.addEventListener('click', () => { void carregarColaboradores(); });
      }
    };
    void carregarColaboradores();
  }

  // Monetização em background: nunca bloqueia o painel. Timeout curto,
  // falha silenciosa (mantém placeholders).
  if (!veioUnico) {
    const fundo = async () => {
      const prazoBg = () => 4_000;
      const [pr, ar] = await Promise.all([
        chamarPainel<Plano[]>(session,
          'planos?select=id,nome,descricao,preco_centavos,moeda,ativo&order=preco_centavos.asc',
          undefined, prazoBg, 'admin: planos (background)').catch(() => null),
        chamarPainel<EspacoAnuncio[]>(session,
          'espacos_anuncio?select=id,nome,rede,ativo&order=id.asc',
          undefined, prazoBg, 'admin: espacos_anuncio (background)').catch(() => null),
      ]);
      if (!vigente()) return;
      const elPlanos = document.getElementById('monet-planos');
      if (elPlanos && pr?.data?.length) {
        elPlanos.innerHTML = pr.data.map((p) => `
            <div class="monet-linha">
              <span><strong>${esc(p.nome)}</strong><small>${esc(p.descricao)}</small></span>
              <span class="monet-preco">${p.preco_centavos === 0 ? 'Grátis' : `R$ ${(p.preco_centavos / 100).toFixed(2).replace('.', ',')}`}</span>
              <span class="monet-estado ${p.ativo ? 'ligado' : ''}">${p.ativo ? 'ativo' : 'em breve'}</span>
            </div>`).join('');
      }
      const elAnuncios = document.getElementById('monet-anuncios');
      if (elAnuncios && ar?.data?.length) {
        elAnuncios.innerHTML = ar.data.map((a) => `
            <div class="monet-linha">
              <span><strong>${esc(a.nome)}</strong><small>${a.rede ? esc(a.rede) : 'rede ainda não definida'}</small></span>
              <span class="monet-estado ${a.ativo ? 'ligado' : ''}">${a.ativo ? 'ligado' : 'desligado'}</span>
            </div>`).join('');
      }
      console.info('[admin] monetização background:', pr?.data?.length ?? 0, 'planos,', ar?.data?.length ?? 0, 'anúncios');
    };
    void fundo();
  }
}

// ---------- gestão por turmas, mapa de cobertura e admins (v16) ----------
// Tudo aqui é aditivo: lê a escala já calculada de cada colaborador com a
// mesma infoDoDia() do app dele e grava apenas via RPCs só-admin da
// migração 20261218060000. Sem a migração, as seções mostram aviso e o
// resto do painel segue funcionando.

type Turma = 'A' | 'B' | 'C' | 'ADM';
const TURMAS: Turma[] = ['A', 'B', 'C', 'ADM'];
const ROTULO_TURMA: Record<string, string> = {
  A: 'Turno A', B: 'Turno B', C: 'Turno C', ADM: 'Adm', SEM: 'Sem turma',
};

interface BancoAgendado {
  id: string;
  user_id: string;
  data: string;
  titulo: string;
  observacao: string;
  criado_por: string | null;
}
interface AdminInfo { email: string; criado_em: string; eh_voce: boolean }

interface ContextoGestao {
  session: Session;
  colaboradores: () => Colaborador[];
  redesenharLista: () => void;
}
let gestaoCtx: ContextoGestao | null = null;
let gestaoDisponivel: boolean | null = null; // null = ainda não sei
let adminsLista: AdminInfo[] = [];
let coberturaMin: Partial<Record<Turma, number>> = {};
let bancosMes: BancoAgendado[] = [];
let mapaMes = (() => { const h = hoje(); return new Date(h.getFullYear(), h.getMonth(), 1); })();
let mapaFiltro: string = 'TODAS';
// Saldo de banco (v20): separado da gestão por turmas para a migração
// do saldo faltando não derrubar mapa/turmas que já funcionam.
let bancoAdminDisponivel: boolean | null = null;
let bancoMinutosPorDia = 440;
let saldosBanco = new Map<string, number>();

async function rpcGestao<T>(nome: string, corpo: unknown): Promise<RespostaPainel<T>> {
  const session = gestaoCtx!.session;
  return chamarPainel<T>(session, `rpc/${nome}`, corpo, () => 15_000, `admin: ${nome}`, 15_000);
}

function avisoMigracaoGestao(): string {
  return `<div class="gestao-aviso">
    <strong>Falta um passo no banco.</strong>
    <span>Para liberar turmas, mapa de cobertura, banco agendado e gestão de
    administradores, rode no Supabase (SQL Editor → New query → Run) o arquivo
    <code>supabase/migrations/20261218060000_gestao_turmas.sql</code> do
    repositório. Ela só adiciona tabelas/funções — não mexe nos dados nem na
    tela de nenhum colaborador. Depois toque em “Atualizar dados”.</span>
  </div>`;
}

function toastGestao(texto: string, erro = false) {
  document.querySelector('.gestao-toast')?.remove();
  const el = document.createElement('div');
  el.className = `gestao-toast${erro ? ' erro' : ''}`;
  el.textContent = texto;
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add('visivel'));
  setTimeout(() => { el.classList.remove('visivel'); setTimeout(() => el.remove(), 300); }, 3400);
}

function faixaDoMes(mes: Date): { inicio: string; fim: string; dias: Date[] } {
  const dias: Date[] = [];
  const ultimo = new Date(mes.getFullYear(), mes.getMonth() + 1, 0).getDate();
  for (let d = 1; d <= ultimo; d++) dias.push(new Date(mes.getFullYear(), mes.getMonth(), d));
  return { inicio: isoDe(dias[0]), fim: isoDe(dias[dias.length - 1]), dias };
}

async function carregarGestao() {
  if (!gestaoCtx) return;
  const { inicio, fim } = faixaDoMes(mapaMes);
  const [rAdmins, rCobertura, rBancos] = await Promise.all([
    rpcGestao<AdminInfo[]>('admin_listar_admins', {}).catch(() => null),
    rpcGestao<Array<{ turma: string; minimo: number }>>('admin_cobertura', {}).catch(() => null),
    rpcGestao<BancoAgendado[]>('admin_bancos_agendados', { p_inicio: inicio, p_fim: fim }).catch(() => null),
  ]);
  void carregarSaldosBanco();
  const erro = rAdmins?.error ?? rCobertura?.error ?? rBancos?.error ?? null;
  if (erro && ehMigracaoFaltando(erro)) {
    gestaoDisponivel = false;
  } else if (!erro) {
    gestaoDisponivel = true;
    adminsLista = Array.isArray(rAdmins?.data) ? rAdmins.data : [];
    coberturaMin = {};
    (rCobertura?.data ?? []).forEach((c) => {
      if (TURMAS.includes(c.turma as Turma)) coberturaMin[c.turma as Turma] = Number(c.minimo ?? 0);
    });
    bancosMes = Array.isArray(rBancos?.data) ? rBancos.data : [];
  }
  desenharMapa();
  desenharAdmins();
  desenharBancoAdmin();
}

interface SaldoBancoAdmin {
  user_id: string;
  saldo_minutos: number;
  movimentacoes: number;
  ultima_movimentacao: string | null;
}

async function carregarSaldosBanco() {
  const [rSaldos, rConfig] = await Promise.all([
    rpcGestao<SaldoBancoAdmin[]>('admin_banco_saldos', {}).catch(() => null),
    rpcGestao<{ minutos_por_dia: number }>('banco_configuracao', {}).catch(() => null),
  ]);
  const erro = rSaldos?.error ?? rConfig?.error ?? null;
  if (erro && ehMigracaoFaltando(erro)) {
    bancoAdminDisponivel = false;
  } else if (!erro && Array.isArray(rSaldos?.data)) {
    bancoAdminDisponivel = true;
    saldosBanco = new Map(rSaldos.data.map((x) => [x.user_id, Number(x.saldo_minutos ?? 0)]));
    bancoMinutosPorDia = Number(rConfig?.data?.minutos_por_dia ?? 440) || 440;
    gestaoCtx?.colaboradores().forEach((c) => {
      c.saldo_banco_minutos = saldosBanco.get(c.user_id) ?? 0;
    });
    gestaoCtx?.redesenharLista();
  }
  desenharBancoAdmin();
}

function saldoBancoHTML(c: Colaborador): string {
  if (bancoAdminDisponivel === false || c.saldo_banco_minutos == null) {
    return '<span class="muted">—</span>';
  }
  const saldo = c.saldo_banco_minutos;
  return `<span class="saldo-banco-celula${saldo < 0 ? ' negativo' : ''}">${esc(formatarMinutos(saldo))}</span>`;
}

function avisoMigracaoBanco(): string {
  return `<div class="gestao-aviso">
    <strong>Falta um passo no banco.</strong>
    <span>Para ativar o saldo de banco de horas (sidebar, consumo e
    estorno automáticos), rode no Supabase (SQL Editor → New query → Run)
    o arquivo <code>supabase/migrations/20261219080000_saldo_banco_horas.sql</code>
    do repositório. Ela só adiciona tabelas/funções — não mexe nos dados
    nem na tela de nenhum colaborador. Depois toque em “Atualizar dados”.</span>
  </div>`;
}

function desenharBancoAdmin() {
  const caixa = document.getElementById('banco-admin-corpo');
  if (!caixa || !gestaoCtx) return;
  if (bancoAdminDisponivel === false) { caixa.innerHTML = avisoMigracaoBanco(); return; }
  if (bancoAdminDisponivel === null) {
    caixa.innerHTML = '<p class="admin-abrindo"><span class="admin-spinner" aria-hidden="true"></span> Carregando saldos…</p>';
    return;
  }
  const colaboradores = gestaoCtx.colaboradores();
  const comSaldo = colaboradores.filter((c) => (saldosBanco.get(c.user_id) ?? 0) !== 0).length;
  const negativos = colaboradores.filter((c) => (saldosBanco.get(c.user_id) ?? 0) < 0).length;
  const total = [...saldosBanco.values()].reduce((soma, v) => soma + v, 0);
  caixa.innerHTML = `
    <div class="banco-admin-resumo">
      <div><span>1 dia de banco vale</span><strong>${esc(formatarMinutos(bancoMinutosPorDia))}</strong></div>
      <div><span>Colaboradores com saldo</span><strong>${comSaldo} de ${colaboradores.length}</strong></div>
      <div><span>Saldo total da equipe</span><strong>${esc(formatarMinutos(total))}</strong></div>
      <div><span>Saldo negativo</span><strong>${negativos}</strong></div>
    </div>
    <form class="banco-admin-form" id="banco-admin-form">
      <label>Horas por dia de banco
        <input type="text" id="banco-admin-horas-dia" inputmode="decimal"
          value="${esc(formatarMinutos(bancoMinutosPorDia).replace(' ', ''))}"
          aria-label="Horas por dia de banco" />
      </label>
      <button type="submit" class="btn btn-dark">Salvar</button>
    </form>
    <p class="muted admins-nota">Vale para os próximos bancos de dia inteiro;
    consumo já lançado não muda. Banco parcial (meio período) o colaborador
    informa as horas ao marcar. Saldo de cada um está na lista abaixo e no
    detalhe do colaborador, onde você também pode lançar/ajustar.</p>`;
  document.getElementById('banco-admin-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const campo = document.getElementById('banco-admin-horas-dia') as HTMLInputElement;
    const minutos = lerHoras(campo.value);
    if (minutos === null || minutos <= 0 || minutos > 1440) {
      toastGestao('Horas por dia inválidas. Use algo como 7h20.', true);
      return;
    }
    const r = await rpcGestao('admin_definir_banco_config', { p_minutos_por_dia: minutos }).catch(() => null);
    if (!r || r.error) {
      toastGestao(r?.error?.message ?? 'Não consegui salvar as horas por dia.', true);
      return;
    }
    bancoMinutosPorDia = minutos;
    toastGestao(`1 dia de banco agora vale ${formatarMinutos(minutos)}.`);
    desenharBancoAdmin();
  });
}

async function recarregarBancos() {
  const { inicio, fim } = faixaDoMes(mapaMes);
  const r = await rpcGestao<BancoAgendado[]>('admin_bancos_agendados', { p_inicio: inicio, p_fim: fim }).catch(() => null);
  if (r && !r.error && Array.isArray(r.data)) bancosMes = r.data;
}

function escalaDe(c: Colaborador): Escala | null {
  if (!c.modelo || !c.data_inicio) return null;
  return { nome: c.nome, modelo: c.modelo, etapa: c.etapa ?? 0, dataInicio: c.data_inicio };
}

/** Estado de um colaborador num dia: trabalho, folga, banco (gestão) ou sem escala. */
function estadoNoDia(c: Colaborador, dia: Date, bancos: Map<string, BancoAgendado>): 'trabalho' | 'folga' | 'banco' | 'sem' {
  const esc_ = escalaDe(c);
  if (!esc_) return 'sem';
  if (bancos.has(`${c.user_id}|${isoDe(dia)}`)) return 'banco';
  return infoDoDia(esc_, dia).trabalhando ? 'trabalho' : 'folga';
}

function desenharMapa() {
  const caixa = document.getElementById('mapa-corpo');
  if (!caixa || !gestaoCtx) return;
  try { desenharMapaInterno(caixa); } catch (e) {
    console.error('[admin] exceção no mapa:', e);
    caixa.innerHTML = `<p class="muted">O mapa quebrou ao montar: <small>${esc(e instanceof Error ? `${e.name}: ${e.message}` : String(e))}</small></p>`;
  }
}

function desenharMapaInterno(caixa: HTMLElement) {
  const colaboradores = gestaoCtx!.colaboradores();
  const { dias } = faixaDoMes(mapaMes);
  const hojeIso = isoDe(hoje());
  const bancos = new Map(bancosMes.map((b) => [`${b.user_id}|${String(b.data).slice(0, 10)}`, b]));

  const grupos: Array<{ chave: string; membros: Colaborador[] }> = [];
  const ordem = mapaFiltro === 'TODAS' ? [...TURMAS, 'SEM'] : [mapaFiltro];
  for (const chave of ordem) {
    const membros = colaboradores
      .filter((c) => (c.turma ?? 'SEM') === chave)
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    if (membros.length || mapaFiltro !== 'TODAS') grupos.push({ chave, membros });
  }
  const semTurma = colaboradores.filter((c) => !c.turma).length;
  const comEscala = colaboradores.filter((c) => escalaDe(c)).length;

  const cabecalhoDias = dias.map((d) => {
    const iso = isoDe(d);
    const fds = d.getDay() === 0 || d.getDay() === 6;
    return `<th class="mapa-dia${fds ? ' fds' : ''}${iso === hojeIso ? ' hoje' : ''}">
      <span>${'DSTQQSS'[d.getDay()]}</span><strong>${d.getDate()}</strong></th>`;
  }).join('');

  let corpo = '';
  for (const grupo of grupos) {
    const minimo = grupo.chave !== 'SEM' ? (coberturaMin[grupo.chave as Turma] ?? 0) : 0;
    const cobertura = dias.map((d) =>
      grupo.membros.filter((c) => estadoNoDia(c, d, bancos) === 'trabalho').length);
    const diasCriticos = minimo > 0 ? cobertura.filter((n) => n < minimo).length : 0;
    corpo += `<tr class="mapa-grupo"><td colspan="${dias.length + 1}">
      <div class="mapa-grupo-linha">
        <strong>${ROTULO_TURMA[grupo.chave]}</strong>
        <span class="muted">${grupo.membros.length} ${grupo.membros.length === 1 ? 'colaborador' : 'colaboradores'}${
          grupo.chave !== 'SEM' && minimo > 0
            ? ` · mínimo ${minimo} trabalhando${diasCriticos ? ` · <b class="mapa-alerta">${diasCriticos} ${diasCriticos === 1 ? 'dia' : 'dias'} abaixo do mínimo</b>` : ' · cobertura ok o mês todo'}`
            : ''}</span>
        ${grupo.chave !== 'SEM' && gestaoDisponivel ? `
        <label class="mapa-minimo">mínimo
          <input type="number" min="0" max="200" inputmode="numeric" value="${minimo || ''}" placeholder="—"
            data-cobertura="${grupo.chave}" aria-label="Cobertura mínima do ${ROTULO_TURMA[grupo.chave]}" />
        </label>` : ''}
      </div></td></tr>`;
    if (!grupo.membros.length) {
      corpo += `<tr><td class="mapa-nome muted" colspan="${dias.length + 1}">Ninguém neste turno ainda — defina a turma na lista de colaboradores abaixo.</td></tr>`;
    }
    for (const c of grupo.membros) {
      const celulas = dias.map((d) => {
        const iso = isoDe(d);
        const estado = estadoNoDia(c, d, bancos);
        const rotulo = `${c.nome} · ${formatarDia(d)} · ${
          estado === 'trabalho' ? 'trabalhando (toque para agendar banco)'
          : estado === 'folga' ? 'folga'
          : estado === 'banco' ? 'banco de horas agendado pela gestão (toque para remover)'
          : 'sem escala configurada'}`;
        const clicavel = gestaoDisponivel && (estado === 'trabalho' || estado === 'banco');
        return `<td class="mapa-celula ${estado}${d.getDay() === 0 || d.getDay() === 6 ? ' fds' : ''}${iso === hojeIso ? ' hoje' : ''}">
          <button type="button" class="mapa-celula-btn" ${clicavel ? `data-mapa-celula="${c.user_id}|${iso}|${estado}"` : 'disabled'}
            title="${esc(rotulo)}" aria-label="${esc(rotulo)}">${
            estado === 'folga' ? '☀' : estado === 'banco' ? '⏱' : estado === 'trabalho' ? '●' : '—'}</button></td>`;
      }).join('');
      corpo += `<tr>
        <th class="mapa-nome" scope="row">
          <span class="colab-avatar mini">${esc(iniciais(c.nome))}</span>
          <span class="mapa-nome-texto"><strong>${esc(c.nome)}</strong>
          <small>${c.modelo ? esc(nomeModelo(c.modelo)) : 'sem escala'}</small></span>
        </th>${celulas}</tr>`;
    }
    if (grupo.membros.length) {
      corpo += `<tr class="mapa-cobertura">
        <th class="mapa-nome cobertura" scope="row">Trabalhando</th>
        ${cobertura.map((n, i) => {
          const critico = minimo > 0 && n < minimo;
          const iso = isoDe(dias[i]);
          return `<td class="mapa-cobertura-num${critico ? ' critico' : ''}${iso === hojeIso ? ' hoje' : ''}"
            title="${formatarDia(dias[i])}: ${n} trabalhando${minimo > 0 ? ` (mínimo ${minimo})` : ''}">${n}</td>`;
        }).join('')}
      </tr>`;
    }
  }

  const rolagemAnterior = caixa.querySelector<HTMLElement>('.mapa-rolagem')?.scrollLeft ?? 0;
  caixa.innerHTML = `
    ${gestaoDisponivel === false ? avisoMigracaoGestao() : ''}
    <div class="mapa-ferramentas">
      <div class="mapa-mes">
        <button type="button" class="btn btn-ghost mapa-nav" data-mapa-mes="-1" aria-label="Mês anterior">←</button>
        <strong class="mapa-mes-titulo">${esc(formatarMes(mapaMes).replace(/^./, (c) => c.toUpperCase()))}</strong>
        <button type="button" class="btn btn-ghost mapa-nav" data-mapa-mes="1" aria-label="Próximo mês">→</button>
        <button type="button" class="btn btn-ghost mapa-nav" data-mapa-mes="0">Hoje</button>
      </div>
      <div class="mapa-filtros" role="tablist" aria-label="Filtrar por turno">
        ${['TODAS', ...TURMAS, 'SEM'].map((f) => `
          <button type="button" role="tab" aria-selected="${mapaFiltro === f}"
            class="mapa-filtro${mapaFiltro === f ? ' ativo' : ''}" data-mapa-filtro="${f}">${
            f === 'TODAS' ? 'Todas' : ROTULO_TURMA[f]}</button>`).join('')}
      </div>
    </div>
    <p class="muted mapa-resumo">${colaboradores.length} colaboradores · ${comEscala} com escala ·
      ${semTurma} sem turma definida. ☀ folga · ⏱ banco agendado pela gestão ·
      toque num dia de trabalho para agendar banco de horas.</p>
    <div class="mapa-rolagem-wrap"><div class="mapa-rolagem">
      <table class="mapa-tabela">
        <colgroup><col class="mapa-col-nome" />${dias.map(() => '<col class="mapa-col-dia" />').join('')}</colgroup>
        <thead><tr><th class="mapa-nome cabeca" scope="col">Colaborador</th>${cabecalhoDias}</tr></thead>
        <tbody>${corpo}</tbody>
      </table>
    </div><span class="mapa-fade" aria-hidden="true"></span></div>`;
  // Abre já em hoje (sem esconder atrás dos nomes fixos); redesenhos
  // seguintes preservam onde o gestor estava rolando.
  const rolagem = caixa.querySelector<HTMLElement>('.mapa-rolagem');
  if (rolagem) {
    if (rolagemAnterior > 0) rolagem.scrollLeft = rolagemAnterior;
    else {
      const cabecaHoje = rolagem.querySelector<HTMLElement>('th.mapa-dia.hoje');
      const larguraNomes = rolagem.querySelector<HTMLElement>('th.mapa-nome.cabeca')?.offsetWidth ?? 0;
      if (cabecaHoje) rolagem.scrollLeft = Math.max(0, cabecaHoje.offsetLeft - larguraNomes - 8);
    }
  }
}

function desenharAdmins() {
  const caixa = document.getElementById('admins-corpo');
  if (!caixa || !gestaoCtx) return;
  if (gestaoDisponivel === false) { caixa.innerHTML = avisoMigracaoGestao(); return; }
  if (gestaoDisponivel === null) {
    caixa.innerHTML = '<p class="admin-abrindo"><span class="admin-spinner" aria-hidden="true"></span> Carregando administradores…</p>';
    return;
  }
  caixa.innerHTML = `
    <div class="admins-lista">
      ${adminsLista.map((a) => `
        <div class="admins-linha">
          <span class="colab-avatar mini">${esc(iniciais(a.email.split('@')[0].replace(/[._-]/g, ' ')))}</span>
          <span class="admins-id"><strong>${esc(a.email)}</strong>
            <small>admin desde ${dataBR(a.criado_em)}${a.eh_voce ? ' · você' : ''}</small></span>
          ${a.eh_voce ? '<span class="selo">você</span>' : `
            <button type="button" class="btn btn-ghost admins-remover" data-admin-remover="${esc(a.email)}">Remover</button>`}
        </div>`).join('') || '<p class="muted">Nenhum administrador listado.</p>'}
    </div>
    <form class="admins-form" id="admins-form">
      <input type="email" id="admins-email" placeholder="e-mail do novo administrador"
        autocomplete="off" aria-label="E-mail do novo administrador" />
      <button type="submit" class="btn btn-dark">Tornar admin</button>
    </form>
    <p class="muted admins-nota">Quem virar admin enxerga o link “Admin” ao entrar
    de novo no app e passa a ver este painel inteiro. Para promover um colega
    já cadastrado, use o e-mail da conta dele — ou o botão no detalhe do
    colaborador, na lista abaixo.</p>`;
  document.getElementById('admins-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const campo = document.getElementById('admins-email') as HTMLInputElement;
    void definirAdmin(campo.value, true).then((ok) => { if (ok) campo.value = ''; });
  });
}

async function definirAdmin(email: string, ativo: boolean): Promise<boolean> {
  const limpo = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(limpo)) {
    toastGestao('Digite um e-mail válido.', true);
    return false;
  }
  const r = await rpcGestao('admin_definir_admin', { p_email: limpo, p_ativo: ativo }).catch(() => null);
  if (!r || r.error) {
    toastGestao(r?.error?.message ?? 'Não consegui atualizar os administradores.', true);
    return false;
  }
  toastGestao(ativo ? `${limpo} agora é administrador.` : `${limpo} não é mais administrador.`);
  // reflete na lista de colaboradores (selo) sem recarregar tudo
  gestaoCtx?.colaboradores().forEach((c) => {
    if (c.email.toLowerCase() === limpo) c.eh_admin = ativo;
  });
  gestaoCtx?.redesenharLista();
  await carregarGestao();
  return true;
}

async function definirTurma(c: Colaborador, turma: string | null) {
  if (gestaoDisponivel === false) {
    toastGestao('Rode a migração de gestão no Supabase para definir turmas.', true);
    return;
  }
  const anterior = c.turma;
  c.turma = turma;
  gestaoCtx?.redesenharLista();
  desenharMapa();
  const r = await rpcGestao('admin_definir_turma', { p_user_id: c.user_id, p_turma: turma }).catch(() => null);
  if (!r || r.error) {
    c.turma = anterior;
    gestaoCtx?.redesenharLista();
    desenharMapa();
    toastGestao(r?.error?.message ?? 'Não consegui salvar a turma.', true);
    return;
  }
  toastGestao(turma ? `${c.nome} agora é do ${ROTULO_TURMA[turma]}.` : `${c.nome} ficou sem turma.`);
}

function chipsTurma(c: Colaborador): string {
  return `<span class="turma-chips" role="group" aria-label="Turma de ${esc(c.nome)}">
    ${TURMAS.map((t) => `<button type="button" class="turma-chip${c.turma === t ? ' ativo' : ''}"
      data-turma-definir="${c.user_id}|${t}" aria-pressed="${c.turma === t}"
      title="Definir ${esc(c.nome)} como ${ROTULO_TURMA[t]}">${t === 'ADM' ? 'Adm' : t}</button>`).join('')}
    ${c.turma ? `<button type="button" class="turma-chip limpar" data-turma-definir="${c.user_id}|"
      title="Tirar ${esc(c.nome)} da turma">✕</button>` : ''}
  </span>`;
}

function folhaBanco(c: Colaborador, iso: string, estado: 'trabalho' | 'banco') {
  document.querySelector('.folha-fundo')?.remove();
  const dia = somarDias(new Date(`${iso}T12:00:00`), 0);
  const grupo = gestaoCtx!.colaboradores().filter((x) => (x.turma ?? 'SEM') === (c.turma ?? 'SEM'));
  const bancos = new Map(bancosMes.map((b) => [`${b.user_id}|${String(b.data).slice(0, 10)}`, b]));
  const trabalhando = grupo.filter((x) => estadoNoDia(x, dia, bancos) === 'trabalho').length;
  const minimo = c.turma ? (coberturaMin[c.turma as Turma] ?? 0) : 0;
  const fundo = document.createElement('div');
  fundo.className = 'folha-fundo';
  fundo.innerHTML = `<div class="folha" role="dialog" aria-modal="true" aria-label="Banco de horas de ${esc(c.nome)}">
    <span class="folha-alca" aria-hidden="true"></span>
    <button class="folha-fechar" aria-label="Fechar">✕</button>
    <p class="kicker">${c.turma ? ROTULO_TURMA[c.turma] : 'Sem turma'} · ${esc(formatarCompleto(dia))}</p>
    <h2 class="folha-titulo">${esc(c.nome)}</h2>
    ${estado === 'trabalho' ? `
      <p class="muted">Agendar <strong>banco de horas</strong> neste dia? Aparece no
      calendário ${esc(c.nome.split(' ')[0])} como “Banco de horas (agendado pela gestão)”.</p>
      <div class="banco-cobertura">
        <div><span>Trabalhando no turno</span><strong>${trabalhando} → ${trabalhando - 1}</strong></div>
        <div><span>Mínimo configurado</span><strong>${minimo > 0 ? minimo : 'sem mínimo'}</strong></div>
        ${bancoAdminDisponivel ? `
        <div><span>Saldo de banco dele</span><strong>${esc(formatarMinutos(saldosBanco.get(c.user_id) ?? 0))}</strong></div>
        <div><span>Depois deste banco</span><strong>${esc(formatarMinutos((saldosBanco.get(c.user_id) ?? 0) - bancoMinutosPorDia))}</strong></div>` : ''}
      </div>
      ${bancoAdminDisponivel && (saldosBanco.get(c.user_id) ?? 0) - bancoMinutosPorDia < 0
        ? '<p class="banco-alerta">⚠ O saldo dele fica negativo com esse banco (só aviso, não bloqueia).</p>' : ''}
      ${minimo > 0 && trabalhando - 1 < minimo
        ? '<p class="banco-alerta">⚠ Com esse banco, o turno fica abaixo do mínimo neste dia.</p>'
        : '<p class="muted">A cobertura do turno aguenta esse banco neste dia.</p>'}
      <label class="banco-obs">Observação (opcional)
        <input type="text" id="banco-obs" maxlength="120" placeholder="Ex.: compensar horas do feriado" />
      </label>
      <div class="acoes">
        <button class="btn btn-ghost" data-banco-cancelar>Cancelar</button>
        <button class="btn btn-dark" data-banco-confirmar>Agendar banco</button>
      </div>` : `
      <p class="muted">Este dia já tem <strong>banco de horas agendado pela gestão</strong>
      para ${esc(c.nome)}. Remover devolve o dia à escala normal e some do calendário dele.</p>
      <div class="acoes">
        <button class="btn btn-ghost" data-banco-cancelar>Manter</button>
        <button class="btn btn-dark" data-banco-remover>Remover banco</button>
      </div>`}
  </div>`;
  document.body.appendChild(fundo);
  document.body.classList.add('sem-rolagem');
  requestAnimationFrame(() => fundo.classList.add('aberta'));
  const fechar = () => {
    fundo.classList.remove('aberta');
    document.body.classList.remove('sem-rolagem');
    document.removeEventListener('keydown', aoTeclar);
    setTimeout(() => fundo.remove(), 220);
  };
  const aoTeclar = (e: KeyboardEvent) => { if (e.key === 'Escape') fechar(); };
  document.addEventListener('keydown', aoTeclar);
  fundo.addEventListener('click', (e) => { if (e.target === fundo) fechar(); });
  fundo.querySelector('.folha-fechar')?.addEventListener('click', fechar);
  fundo.querySelector('[data-banco-cancelar]')?.addEventListener('click', fechar);
  fundo.querySelector('[data-banco-confirmar]')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget as HTMLButtonElement;
    btn.disabled = true;
    btn.textContent = 'Agendando…';
    const obs = (fundo.querySelector('#banco-obs') as HTMLInputElement | null)?.value ?? '';
    const r = await rpcGestao<{ id: string; ja_existia: boolean }>('admin_agendar_banco', {
      p_user_id: c.user_id, p_data: iso, p_titulo: null, p_observacao: obs || null,
    }).catch(() => null);
    if (!r || r.error) {
      btn.disabled = false;
      btn.textContent = 'Agendar banco';
      toastGestao(r?.error?.message ?? 'Não consegui agendar o banco.', true);
      return;
    }
    fechar();
    toastGestao(`Banco agendado para ${c.nome} em ${formatarDia(dia)}. Já aparece no calendário dele.`);
    await recarregarBancos();
    void carregarSaldosBanco();
    desenharMapa();
  });
  fundo.querySelector('[data-banco-remover]')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget as HTMLButtonElement;
    const banco = bancos.get(`${c.user_id}|${iso}`);
    if (!banco) { fechar(); return; }
    btn.disabled = true;
    btn.textContent = 'Removendo…';
    const r = await rpcGestao('admin_remover_banco', { p_marcacao_id: banco.id }).catch(() => null);
    if (!r || r.error) {
      btn.disabled = false;
      btn.textContent = 'Remover banco';
      toastGestao(r?.error?.message ?? 'Não consegui remover o banco.', true);
      return;
    }
    fechar();
    toastGestao(`Banco de ${c.nome} em ${formatarDia(dia)} removido.`);
    await recarregarBancos();
    void carregarSaldosBanco();
    desenharMapa();
  });
  (fundo.querySelector('.folha-fechar') as HTMLButtonElement | null)?.focus();
}

interface MovimentacaoAdmin {
  id: string;
  tipo: string;
  minutos: number;
  descricao: string;
  data_referencia: string | null;
  origem: string;
  criado_por: string | null;
  criado_em: string;
}

async function carregarHistoricoDetalhe(fundo: HTMLElement, c: Colaborador) {
  const caixa = fundo.querySelector('[data-detalhe-historico]');
  if (!caixa) return;
  const r = await rpcGestao<MovimentacaoAdmin[]>('admin_banco_movimentacoes', { p_user_id: c.user_id }).catch(() => null);
  if (!document.body.contains(fundo)) return;
  if (!r || r.error || !Array.isArray(r.data)) {
    caixa.innerHTML = '<p class="muted detalhe-gestao-nota">Não consegui carregar o histórico agora.</p>';
    return;
  }
  if (!r.data.length) {
    caixa.innerHTML = '<p class="muted detalhe-gestao-nota">Nenhuma movimentação ainda. Adicione as horas do sistema da empresa para começar.</p>';
    return;
  }
  let saldoDepois = saldosBanco.get(c.user_id) ?? 0;
  caixa.innerHTML = r.data.slice(0, 12).map((m) => {
    const depois = saldoDepois;
    saldoDepois -= Number(m.minutos ?? 0);
    return `<div class="detalhe-mov">
      <span><strong>${esc(m.descricao || m.tipo)}</strong>
      <small>${dataBR(m.data_referencia ?? m.criado_em)}${m.origem === 'admin' ? ' · pela gestão' : ''}</small></span>
      <span class="detalhe-mov-valores"><strong>${esc(formatarMinutosComSinal(Number(m.minutos ?? 0)))}</strong>
      <small>saldo ${esc(formatarMinutos(depois))}</small></span>
    </div>`;
  }).join('') + (r.data.length > 12
    ? `<p class="muted detalhe-gestao-nota">Mostrando 12 de ${r.data.length} movimentações recentes.</p>` : '');
}

function folhaLancarBancoAdmin(
  c: Colaborador,
  modo: 'adicionar' | 'atualizar',
  aoSalvar: () => void,
) {
  const adicionar = modo === 'adicionar';
  const saldoAtual = saldosBanco.get(c.user_id) ?? 0;
  const fundo = document.createElement('div');
  fundo.className = 'folha-fundo banco-form-fundo';
  fundo.innerHTML = `<div class="folha" role="dialog" aria-modal="true"
      aria-label="${adicionar ? 'Adicionar horas' : 'Atualizar saldo'} de ${esc(c.nome)}">
    <span class="folha-alca" aria-hidden="true"></span>
    <button class="folha-fechar" aria-label="Fechar">✕</button>
    <p class="kicker">Banco de horas · ${esc(c.nome)}</p>
    <h2 class="folha-titulo" style="text-transform:none">${adicionar ? 'Adicionar horas' : 'Atualizar saldo'}</h2>
    <p class="muted">${adicionar
      ? 'Soma ao saldo atual dele, como lançamento da gestão no histórico. Para descontar, use − Descontar ou digite -2h30.'
      : 'Define o saldo certo dele; a diferença entra como ajuste da gestão. Nada é apagado.'}</p>
    <p class="banco-form-atual">Saldo atual: <strong>${esc(formatarMinutos(saldoAtual))}</strong>
      · 1 dia de banco = ${esc(formatarMinutos(bancoMinutosPorDia))}</p>
    <form class="banco-form" novalidate>
      ${adicionar ? `<div class="banco-segmento" role="group" aria-label="Somar ou descontar">
        <button type="button" data-sinal="1" aria-pressed="true">＋ Adicionar</button>
        <button type="button" class="menos" data-sinal="-1" aria-pressed="false">− Descontar</button>
      </div>` : ''}
      <label><span data-rotulo-horas>${adicionar ? 'Horas para adicionar' : 'Saldo correto'}</span>
        <input type="text" name="horas" inputmode="decimal" autocomplete="off" placeholder="Ex.: 40h30" />
      </label>
      <p class="muted banco-form-dica">Aceita 40, 40h, 40h30, 40:30, 40,5${adicionar ? ' e também -2h30 digitado direto' : ' · negativo: -3h20'}.</p>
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
  requestAnimationFrame(() => fundo.classList.add('aberta'));
  const fechar = () => {
    fundo.classList.remove('aberta');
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
  // Segmento ＋/− igual ao do colaborador; -2h30 digitado sincroniza.
  let sinal = 1;
  const rotuloHoras = fundo.querySelector('[data-rotulo-horas]');
  const botoesSinal = [...fundo.querySelectorAll<HTMLButtonElement>('[data-sinal]')];
  const aplicarSinal = (novo: number) => {
    sinal = novo;
    botoesSinal.forEach((b) => b.setAttribute('aria-pressed', String(Number(b.dataset.sinal) === sinal)));
    if (rotuloHoras) rotuloHoras.textContent = sinal < 0 ? 'Horas para descontar' : 'Horas para adicionar';
    if (adicionar) btnSalvar.textContent = sinal < 0 ? 'Descontar do saldo' : 'Adicionar ao saldo';
  };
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
    const novoSaldo = adicionar ? saldoAtual + (delta ?? 0) : (minutos ?? 0);
    previa.hidden = false;
    previa.innerHTML = `Novo saldo: <strong>${esc(formatarMinutos(novoSaldo))}</strong>${
      novoSaldo < 0 ? ' · <span class="banco-form-negativo">negativo (só aviso)</span>' : ''}`;
  };
  botoesSinal.forEach((b) => b.addEventListener('click', () => {
    aplicarSinal(Number(b.dataset.sinal));
    atualizarPrevia();
    campo.focus({ preventScroll: true });
  }));
  campo.addEventListener('input', atualizarPrevia);
  window.setTimeout(() => campo.focus({ preventScroll: true }), 320);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const minutos = lerHoras(campo.value);
    if (minutos === null) {
      erroEl.textContent = 'Não entendi as horas. Use algo como 40h30.';
      erroEl.hidden = false;
      return;
    }
    const delta = adicionar ? deltaDigitado() : null;
    if (adicionar && delta === null) {
      erroEl.textContent = 'Digite um valor diferente de zero.';
      erroEl.hidden = false;
      return;
    }
    btnSalvar.disabled = true;
    btnSalvar.textContent = 'Salvando…';
    // Desconto pelo "atualizar" com saldo alvo: a RPC "adicionar" só
    // aceita positivo e não queremos migração nova para isso.
    const desconto = adicionar && (delta ?? 0) < 0;
    const r = await rpcGestao<{ saldo_minutos: number }>('admin_banco_lancar', {
      p_user_id: c.user_id,
      p_modo: desconto ? 'atualizar' : modo,
      p_minutos: desconto ? saldoAtual + (delta ?? 0) : adicionar ? (delta ?? 0) : minutos,
      p_descricao: campoObs.value.trim() || (desconto ? 'Horas descontadas pela gestão' : null),
    }).catch(() => null);
    if (!r || r.error) {
      btnSalvar.disabled = false;
      btnSalvar.textContent = adicionar
        ? (sinal < 0 ? 'Descontar do saldo' : 'Adicionar ao saldo')
        : 'Atualizar saldo';
      erroEl.textContent = r?.error?.message ?? 'Não consegui salvar. Tente de novo.';
      erroEl.hidden = false;
      return;
    }
    const novoSaldo = Number(r.data?.saldo_minutos ?? saldoAtual);
    saldosBanco.set(c.user_id, novoSaldo);
    c.saldo_banco_minutos = novoSaldo;
    fechar();
    toastGestao(`Saldo de ${c.nome}: ${formatarMinutos(novoSaldo)}.`);
    gestaoCtx?.redesenharLista();
    desenharBancoAdmin();
    aoSalvar();
  });
}

/** Liga os cliques das seções de gestão (delegação nos contêineres fixos). */
function ligarGestao(app: HTMLElement) {
  app.querySelector('#mapa-corpo')?.addEventListener('click', (e) => {
    const alvo = e.target as HTMLElement;
    const nav = alvo.closest<HTMLElement>('[data-mapa-mes]');
    if (nav) {
      const passo = Number(nav.dataset.mapaMes ?? 0);
      if (passo === 0) { const h = hoje(); mapaMes = new Date(h.getFullYear(), h.getMonth(), 1); }
      else mapaMes = new Date(mapaMes.getFullYear(), mapaMes.getMonth() + passo, 1);
      void recarregarBancos().then(desenharMapa);
      desenharMapa();
      return;
    }
    const filtro = alvo.closest<HTMLElement>('[data-mapa-filtro]');
    if (filtro) { mapaFiltro = filtro.dataset.mapaFiltro ?? 'TODAS'; desenharMapa(); return; }
    const celula = alvo.closest<HTMLElement>('[data-mapa-celula]');
    if (celula) {
      const [userId, iso, estado] = (celula.dataset.mapaCelula ?? '').split('|');
      const c = gestaoCtx?.colaboradores().find((x) => x.user_id === userId);
      if (c && (estado === 'trabalho' || estado === 'banco')) folhaBanco(c, iso, estado);
    }
  });
  app.querySelector('#mapa-corpo')?.addEventListener('change', (e) => {
    const campo = (e.target as HTMLElement).closest<HTMLInputElement>('[data-cobertura]');
    if (!campo) return;
    const turma = campo.dataset.cobertura as Turma;
    const minimo = Math.max(0, Math.min(200, Math.trunc(Number(campo.value) || 0)));
    coberturaMin[turma] = minimo;
    desenharMapa();
    void rpcGestao('admin_definir_cobertura', { p_turma: turma, p_minimo: minimo })
      .then((r) => {
        if (r.error) toastGestao(r.error.message, true);
        else toastGestao(minimo > 0
          ? `${ROTULO_TURMA[turma]}: mínimo de ${minimo} trabalhando.`
          : `${ROTULO_TURMA[turma]}: sem mínimo de cobertura.`);
      })
      .catch(() => toastGestao('Não consegui salvar o mínimo de cobertura.', true));
  });
  app.querySelector('#admins-corpo')?.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-admin-remover]');
    if (btn?.dataset.adminRemover) void definirAdmin(btn.dataset.adminRemover, false);
  });
}


function abrirDetalhe(c: Colaborador, emailAdmin?: string) {
  try { abrirDetalheInterno(c, emailAdmin); } catch (e) {
    console.error('[admin] exceção no detalhe do colaborador:', e);
    window.alert(`Não consegui abrir os detalhes: ${e instanceof Error ? e.message : String(e)}`);
  }
}

function abrirDetalheInterno(c: Colaborador, emailAdmin?: string) {
  document.querySelector('.folha-fundo')?.remove();
  const ehAdmin = !!emailAdmin && c.email === emailAdmin;
  let statusHoje = '';
  let proximaFolga = '';
  if (c.modelo && c.data_inicio) {
    const escala: Escala = { nome: c.nome, modelo: c.modelo, etapa: c.etapa ?? 0, dataInicio: c.data_inicio };
    const info = infoDoDia(escala, hoje());
    const modelo = modeloPorId(c.modelo);
    statusHoje = `<div class="detalhe-status ${info.trabalhando ? 'trabalho' : 'folga'}">
      <span class="detalhe-status-icone" aria-hidden="true">${info.trabalhando ? '◐' : '☀'}</span>
      <span><strong>Hoje está ${info.trabalhando ? 'trabalhando' : 'de folga'}</strong>
      <small>${esc(info.blocoRotulo)} · dia ${info.diaNoTrecho} de ${info.totalTrecho} · posição ${info.posicaoCiclo}/${info.cicloTotal} do ciclo · ${esc(modelo.descricao)}</small></span>
    </div>`;
    const faixas = proximasFolgas(escala, 1);
    if (faixas.length) {
      const f = faixas[0];
      const em = diasAteFolga(escala);
      proximaFolga = `<div><span>${info.trabalhando ? 'Próxima folga' : 'Folga atual até'}</span><strong>${
        info.trabalhando
          ? `${formatarDia(f.inicio)}${f.dias > 1 ? ` a ${formatarDia(f.fim)}` : ''} · ${em === 1 ? 'amanhã' : `em ${em} dias`}`
          : formatarDia(f.fim)
      }</strong></div>`;
    }
  } else {
    statusHoje = `<div class="detalhe-status sem"><span class="detalhe-status-icone" aria-hidden="true">○</span>
      <span><strong>Ainda não montou a escala</strong><small>Cadastrou a conta, mas não configurou modelo/etapa.</small></span></div>`;
  }
  const fundo = document.createElement('div');
  fundo.className = 'folha-fundo';
  fundo.innerHTML = `<div class="folha folha-colaborador" role="dialog" aria-modal="true" aria-label="Detalhes de ${esc(c.nome)}">
    <span class="folha-alca" aria-hidden="true"></span>
    <button class="folha-fechar" aria-label="Fechar">✕</button>
    <div class="detalhe-cabeca">
      <span class="colab-avatar grande">${esc(iniciais(c.nome))}</span>
      <div class="detalhe-id">
        <p class="kicker">Colaborador</p>
        <h2 class="folha-titulo">${esc(c.nome)}</h2>
        <p class="detalhe-email" title="${esc(c.email)}">${esc(c.email)}</p>
        <div class="detalhe-selos">
          ${ehAdmin ? '<span class="selo">você · admin</span>' : ''}
          <span class="colab-selo-modelo ${c.modelo ? '' : 'sem'}">${c.modelo ? esc(nomeModelo(c.modelo)) : 'sem escala'}</span>
          <span class="detalhe-selo-suave">e-mail ${c.email_confirmado ? 'confirmado' : 'não confirmado'}</span>
        </div>
      </div>
    </div>
    ${statusHoje}
    <div class="admin-detalhe">
      <div><span>Modelo de escala</span><strong>${esc(nomeModelo(c.modelo))}</strong></div>
      <div><span>Etapa / início</span><strong>${c.modelo ? `${(c.etapa ?? 0) + 1}ª etapa · desde ${dataBR(c.data_inicio)}` : '—'}</strong></div>
      ${proximaFolga}
      <div><span>Marcações</span><strong>${c.total_marcacoes} no total</strong><small>${c.banco_horas} banco de horas · ${c.eventos} eventos</small></div>
      <div><span>Cadastro</span><strong>${dataBR(c.criado_em)}</strong></div>
      <div><span>Último acesso</span><strong>${dataHoraBR(c.ultimo_acesso)}</strong></div>
      <div><span>Escala criada</span><strong>${dataHoraBR(c.escala_criada_em)}</strong></div>
      <div><span>Escala atualizada</span><strong>${dataHoraBR(c.escala_atualizada_em)}</strong></div>
    </div>
    <div class="detalhe-gestao">
      <p class="kicker">Gestão</p>
      <div class="detalhe-gestao-linha">
        <span>Turma / turno</span>${chipsTurma(c)}
      </div>
      <div class="detalhe-gestao-linha">
        <span>Administrador</span>
        ${ehAdmin ? '<span class="selo">você · admin</span>' : `
        <button type="button" class="btn btn-ghost detalhe-admin-btn" data-detalhe-admin>
          ${c.eh_admin ? 'Remover acesso de admin' : 'Tornar administrador'}</button>`}
      </div>
      <div class="detalhe-gestao-linha">
        <span>Agendar banco de horas</span>
        <span class="detalhe-banco">
          <input type="date" id="detalhe-banco-data" value="${isoDe(somarDias(hoje(), 1))}"
            aria-label="Data do banco de horas" />
          <button type="button" class="btn btn-ghost detalhe-admin-btn" data-detalhe-banco>Agendar</button>
        </span>
      </div>
      <p class="muted detalhe-gestao-nota">O banco agendado aparece no calendário
      do colaborador como “Banco de horas (agendado pela gestão)”.</p>
      <div class="detalhe-banco-saldo">
        <div class="detalhe-gestao-linha">
          <span>Saldo de banco de horas</span>
          <strong class="detalhe-saldo-numero${(saldosBanco.get(c.user_id) ?? 0) < 0 ? ' negativo' : ''}"
            data-detalhe-saldo>${bancoAdminDisponivel ? esc(formatarMinutos(saldosBanco.get(c.user_id) ?? 0)) : '—'}</strong>
        </div>
        ${bancoAdminDisponivel === false
          ? '<p class="muted detalhe-gestao-nota">Saldo ainda não ativo: rode a migração 20261219080000 no Supabase.</p>'
          : bancoAdminDisponivel === null
            ? '<p class="muted detalhe-gestao-nota">Carregando saldo…</p>'
            : `<div class="detalhe-banco-botoes">
                <button type="button" class="btn btn-ghost detalhe-admin-btn" data-detalhe-banco-form="adicionar">＋ Adicionar horas</button>
                <button type="button" class="btn btn-ghost detalhe-admin-btn" data-detalhe-banco-form="atualizar">Atualizar saldo</button>
              </div>
              <div class="detalhe-banco-historico" data-detalhe-historico>
                <p class="muted detalhe-gestao-nota">Carregando histórico…</p>
              </div>`}
      </div>
    </div>
    <button class="btn btn-dark detalhe-fechar-btn" type="button">Fechar</button>
  </div>`;
  document.body.appendChild(fundo);
  document.body.classList.add('sem-rolagem');
  requestAnimationFrame(() => fundo.classList.add('aberta'));
  const fechar = () => {
    fundo.classList.remove('aberta');
    document.body.classList.remove('sem-rolagem');
    document.removeEventListener('keydown', aoTeclar);
    setTimeout(() => fundo.remove(), 220);
  };
  const aoTeclar = (e: KeyboardEvent) => { if (e.key === 'Escape') fechar(); };
  document.addEventListener('keydown', aoTeclar);
  fundo.addEventListener('click', (e) => { if (e.target === fundo) fechar(); });
  fundo.querySelector('.folha-fechar')?.addEventListener('click', fechar);
  fundo.querySelector('.detalhe-fechar-btn')?.addEventListener('click', fechar);
  fundo.querySelectorAll<HTMLElement>('[data-turma-definir]').forEach((chip) => {
    chip.addEventListener('click', () => {
      const [, turma] = (chip.dataset.turmaDefinir ?? '').split('|');
      void definirTurma(c, turma || null).then(() => {
        const caixa = fundo.querySelector('.detalhe-gestao-linha .turma-chips');
        if (caixa) caixa.outerHTML = chipsTurma(c);
        fundo.querySelectorAll<HTMLElement>('[data-turma-definir]').forEach((novo) => {
          novo.addEventListener('click', () => {
            const [, t2] = (novo.dataset.turmaDefinir ?? '').split('|');
            void definirTurma(c, t2 || null);
            fechar();
          });
        });
      });
    });
  });
  fundo.querySelector('[data-detalhe-admin]')?.addEventListener('click', (e) => {
    const btn = e.currentTarget as HTMLButtonElement;
    btn.disabled = true;
    void definirAdmin(c.email, !c.eh_admin).then((ok) => {
      if (ok) fechar();
      else btn.disabled = false;
    });
  });
  fundo.querySelector('[data-detalhe-banco]')?.addEventListener('click', () => {
    const campo = fundo.querySelector('#detalhe-banco-data') as HTMLInputElement | null;
    const iso = campo?.value ?? '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
      toastGestao('Escolha a data do banco de horas.', true);
      return;
    }
    if (gestaoDisponivel === false) {
      toastGestao('Rode a migração de gestão no Supabase para agendar banco.', true);
      return;
    }
    fechar();
    folhaBanco(c, iso, 'trabalho');
  });
  fundo.querySelectorAll<HTMLElement>('[data-detalhe-banco-form]').forEach((btn) =>
    btn.addEventListener('click', () => {
      folhaLancarBancoAdmin(c, btn.dataset.detalheBancoForm === 'atualizar' ? 'atualizar' : 'adicionar',
        () => { fechar(); abrirDetalhe(c, emailAdmin); });
    }));
  if (bancoAdminDisponivel) void carregarHistoricoDetalhe(fundo, c);
  (fundo.querySelector('.folha-fechar') as HTMLButtonElement | null)?.focus();
}
