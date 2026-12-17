// Área do admin — painel de controle do Escala Fácil.
// O acesso de verdade é decidido no banco: as RPCs admin_* só retornam
// dados se o e-mail do JWT estiver em public.admins (ver migração
// 20261217020000). Aqui a gente só mostra/esconde a porta.
import { supabase, supabaseUrl, supabaseAnonKey } from './supabase';
import { consultar, restPainel, tokenSalvo, ehMigracaoFaltando, type Resposta } from './consultar';

const CONFIG_REST = { baseUrl: supabaseUrl, anonKey: supabaseAnonKey };
import { modeloPorId, infoDoDia, hoje, formatarCompleto, type Escala } from './escala';
import type { Session } from '@supabase/supabase-js';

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
  return fmtData.format(new Date(iso)).replace('.', '');
}
function dataHoraBR(iso: string | null): string {
  if (!iso) return 'nunca entrou';
  return fmtDataHora.format(new Date(iso)).replace('.', '');
}
function nomeModelo(id: string | null): string {
  if (!id) return 'sem escala';
  if (id === 'personalizada') return 'Personalizada';
  return modeloPorId(id).nome;
}
function iniciais(nome: string): string {
  const partes = nome.trim().split(/\s+/);
  return ((partes[0]?.[0] ?? '?') + (partes.length > 1 ? partes[partes.length - 1][0] : '')).toUpperCase();
}

// ---------- gráficos SVG próprios, com animação de entrada ----------

function graficoArea(serie: Array<{ rotulo: string; total: number }>): string {
  const W = 720, H = 240, PAD = { t: 18, r: 14, b: 30, l: 34 };
  const max = Math.max(1, ...serie.map((p) => p.total));
  const x = (i: number) => PAD.l + (i / Math.max(1, serie.length - 1)) * (W - PAD.l - PAD.r);
  const y = (v: number) => PAD.t + (1 - v / max) * (H - PAD.t - PAD.b);
  const pontos = serie.map((p, i) => [x(i), y(p.total)] as const);
  const linha = pontos.map(([px, py], i) => `${i === 0 ? 'M' : 'L'}${px.toFixed(1)},${py.toFixed(1)}`).join(' ');
  const area = `${linha} L${x(serie.length - 1).toFixed(1)},${H - PAD.b} L${x(0).toFixed(1)},${H - PAD.b} Z`;
  const grade = [0, 0.5, 1].map((f) => {
    const gy = y(max * f);
    return `<line x1="${PAD.l}" x2="${W - PAD.r}" y1="${gy}" y2="${gy}" class="graf-grade"/>
      <text x="${PAD.l - 8}" y="${gy + 4}" class="graf-eixo" text-anchor="end">${Math.round(max * f)}</text>`;
  }).join('');
  const rotulos = serie
    .map((p, i) => (i % 5 === 0 || i === serie.length - 1
      ? `<text x="${x(i)}" y="${H - 8}" class="graf-eixo" text-anchor="middle">${esc(p.rotulo)}</text>`
      : ''))
    .join('');
  const bolinhas = pontos
    .map(([px, py], i) => `<circle class="graf-ponto" cx="${px}" cy="${py}" r="4"
      style="animation-delay:${(0.5 + i * 0.03).toFixed(2)}s"
      data-tip="${esc(serie[i].rotulo)}: ${serie[i].total} ${serie[i].total === 1 ? 'cadastro' : 'cadastros'}"/>`)
    .join('');
  return `<div class="grafico" data-grafico>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Cadastros nos últimos 30 dias">
      <defs><linearGradient id="grad-area" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#f2a65a" stop-opacity=".55"/>
        <stop offset="1" stop-color="#f2a65a" stop-opacity=".04"/>
      </linearGradient></defs>
      ${grade}
      <path class="graf-area" d="${area}" fill="url(#grad-area)"/>
      <path class="graf-linha" d="${linha}" pathLength="100"/>
      ${bolinhas}${rotulos}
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

// Geração da abertura atual: se o usuário tocar "Tentar de novo" (ou a
// sessão disparar duas aberturas), respostas atrasadas da abertura velha
// não sobrescrevem a tela nova.
let geracaoPainel = 0;
// Trava anti-reentrada: SIGNED_IN repetido (foco/visibilidade), boot e
// clique podem chamar telaAdmin várias vezes; cada chamada resetava o
// skeleton e o prazo de 10s, dando a sensação de "abrindo…" infinito.
let painelCarregandoPara: string | null = null;
export const VERSAO_PAINEL = 'painel-v11-proxy';


/**
 * Chamada REST do painel com o token já em memória. Em 401 (token vencido),
 * tenta UM refresh com timeout e repete uma vez — nunca espera o Auth para
 * começar, e nunca passa do prazo global do painel.
 */
async function chamarPainel<T>(
  session: Session,
  caminho: string,
  corpo: unknown,
  restante: () => number,
  rotulo: string,
  maxMs = 12_000,
): Promise<Resposta<T>> {
  const limite = () => Math.min(maxMs, restante());
  let token = session.access_token || tokenSalvo();
  let resp = await restPainel<T>(CONFIG_REST, caminho, token, limite(), rotulo, corpo);
  if (resp.status === 401 && supabase && restante() > 1_500) {
    console.warn('[admin] 401 em', rotulo, '— tentando refresh único');
    const refresh = await consultar<{ session: Session | null }>(
      () => supabase!.auth.refreshSession(),
      Math.min(5_000, restante()),
      'admin: refresh',
    );
    token = refresh.data?.session?.access_token ?? tokenSalvo();
    if (token && restante() > 500) {
      resp = await restPainel<T>(CONFIG_REST, caminho, token, limite(), `${rotulo} (retry)`, corpo);
    }
  }
  return resp;
}

export async function telaAdmin(
  app: HTMLElement, session: Session, ctx: ContextoAdmin, forcar = false,
) {
  if (!forcar && painelCarregandoPara === session.user.id) {
    console.warn('[admin] abertura duplicada ignorada (painel já carregando)');
    return;
  }
  painelCarregandoPara = session.user.id;
  const geracao = ++geracaoPainel;
  const vigente = () => geracao === geracaoPainel;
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
  const relogioSeguranca = window.setTimeout(() => {
    if (encerrado || !vigente()) return;
    console.error('[admin] timer de segurança disparou na etapa:', etapa);
    encerrar();
    geracaoPainel++; // invalida respostas atrasadas desta abertura
    moldura(`
      <section class="cartao estreito admin-negado">
        <p class="kicker">Área do admin</p>
        <h2>O painel demorou demais</h2>
        <p class="muted">Passaram 20 segundos na etapa “${esc(etapa)}” sem o banco
        concluir. Toque em “Tentar de novo”; se repetir, feche e reabra o app
        para pegar a versão mais nova.</p>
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
  const contador = window.setInterval(() => {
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
  const { data: souAdmin, error: erroAdmin } = await chamarPainel<boolean>(
    session, 'rpc/eh_admin', {}, restante, 'admin: eh_admin',
  );
  if (!vigente()) return;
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

  // Uma chamada por vez, com etapa nomeada: 4 em paralelo estouravam o
  // prazo logado (pooler/policies), embora cada RPC isolada fosse <0,5s.
  // Primeiro tenta a RPC única admin_painel (migração 20261217040000);
  // se ela ainda não existir, cai para as chamadas sequenciais atuais.
  interface PainelUnico {
    resumo: Resumo;
    colaboradores: Colaborador[];
    planos: Plano[];
    anuncios: EspacoAnuncio[];
  }
  marcarEtapa('buscando painel completo (admin_painel)');
  // Teto curto: se a RPC única pendurar (conexão zumbi no pool), cai
  // rápido para o render progressivo em vez de segurar o painel.
  const unicoResp = await chamarPainel<PainelUnico>(
    session, 'rpc/admin_painel', {}, restante, 'admin: admin_painel', 6_000,
  );
  if (!vigente()) return;

  let resumoResp: Resposta<Resumo>;
  let colabResp: Resposta<Colaborador[]>;
  let planosResp: Resposta<Plano[]>;
  let anunciosResp: Resposta<EspacoAnuncio[]>;
  // Render progressivo (v10): colaboradores pendentes não seguram o painel.
  let colaboradoresPendentes = false;
  const veioUnico = !unicoResp.error && !!unicoResp.data?.resumo;
  if (veioUnico && unicoResp.data) {
    resumoResp = { data: unicoResp.data.resumo, error: null };
    colabResp = { data: unicoResp.data.colaboradores ?? [], error: null };
    planosResp = { data: unicoResp.data.planos ?? [], error: null };
    anunciosResp = { data: unicoResp.data.anuncios ?? [], error: null };
  } else {
    if (!ehMigracaoFaltando(unicoResp.error)) {
      console.warn('[admin] admin_painel falhou, usando sequencial:',
        unicoResp.error?.code ?? '', unicoResp.error?.message ?? '');
    }
    marcarEtapa('buscando resumo (admin_resumo)');
    resumoResp = await chamarPainel<Resumo>(session, 'rpc/admin_resumo', {}, restante, 'admin: admin_resumo');
    if (!vigente()) return;
    // Colaboradores FORA do caminho principal (v10): no retesto logado
    // admin_resumo passou e admin_colaboradores pendurou até 20s.
    // Renderiza KPIs/gráficos já; a tabela preenche em background.
    colaboradoresPendentes = true;
    colabResp = { data: [], error: null };
    // Monetização FORA do caminho principal (v9): planos/espacos_anuncio
    // penduraram o render no retesto logado mesmo sendo "opcionais".
    // Renderiza com placeholders e busca depois, em background.
    planosResp = { data: [], error: null };
    anunciosResp = { data: [], error: null };
  }
  if (!vigente()) return;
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

  const serieDias = resumo.cadastros_por_dia.map((p) => ({
    rotulo: fmtDiaCurto.format(new Date(`${p.dia}T12:00:00`)).replace('.', ''),
    total: p.total,
  }));
  const itensModelos = resumo.modelos.map((m) => ({ rotulo: nomeModelo(m.modelo), total: m.total }));
  const itensMarcacoes = resumo.marcacoes_por_tipo.map((m) => ({
    rotulo: m.tipo === 'banco_horas' ? 'Banco de horas' : 'Eventos',
    total: m.total,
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

    <section class="secao admin-colaboradores">
      <p class="kicker">Colaboradores</p>
      <div class="cal-topo">
        <h2>Quem está usando <small class="muted" id="admin-colab-total">${colaboradoresPendentes ? '(carregando…)' : `(${colaboradores.length})`}</small></h2>
        <div class="admin-ferramentas">
          <input type="search" id="admin-busca" placeholder="Buscar nome ou e-mail…" aria-label="Buscar colaborador" />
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
            <th>Colaborador</th><th>Escala</th><th>Cadastro</th>
            <th>Último acesso</th><th>Marcações</th><th></th>
          </tr></thead>
          <tbody id="admin-corpo"></tbody>
        </table>
        <p class="muted admin-vazio" id="admin-vazio" hidden>Ninguém encontrado com essa busca.</p>
      </div>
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
  const vazio = document.getElementById('admin-vazio') as HTMLParagraphElement;
  const busca = document.getElementById('admin-busca') as HTMLInputElement;
  const ordenar = document.getElementById('admin-ordenar') as HTMLSelectElement;

  const desenharTabela = () => {
    if (colaboradoresPendentes) {
      vazio.hidden = true;
      corpo.innerHTML = Array.from({ length: 4 }, () => `
        <tr aria-hidden="true"><td><span class="skel skel-rotulo"></span></td>
        <td><span class="skel skel-rotulo"></span></td>
        <td><span class="skel skel-rotulo"></span></td>
        <td><span class="skel skel-rotulo"></span></td>
        <td><span class="skel skel-rotulo"></span></td><td></td></tr>`).join('');
      return;
    }
    const termo = busca.value.trim().toLowerCase();
    let lista = colaboradores.filter((c) =>
      !termo || c.nome.toLowerCase().includes(termo) || c.email.toLowerCase().includes(termo));
    lista = [...lista].sort((a, b) => {
      switch (ordenar.value) {
        case 'nome': return a.nome.localeCompare(b.nome, 'pt-BR');
        case 'acesso': return (b.ultimo_acesso ?? '').localeCompare(a.ultimo_acesso ?? '');
        case 'marcacoes': return b.total_marcacoes - a.total_marcacoes;
        default: return b.criado_em.localeCompare(a.criado_em);
      }
    });
    vazio.hidden = lista.length > 0;
    corpo.innerHTML = lista.map((c) => `
      <tr data-colaborador="${c.user_id}" tabindex="0" role="button"
          aria-label="Detalhes de ${esc(c.nome)}">
        <td><span class="colab"><span class="colab-avatar">${esc(iniciais(c.nome))}</span>
          <span class="colab-texto"><strong>${esc(c.nome)}${c.email === session.user.email ? ' <span class="selo">você · admin</span>' : ''}</strong>
          <small>${esc(c.email)}</small></span></span></td>
        <td>${c.modelo ? esc(nomeModelo(c.modelo)) : '<span class="muted">sem escala</span>'}</td>
        <td>${dataBR(c.criado_em)}</td>
        <td>${dataHoraBR(c.ultimo_acesso)}</td>
        <td>${c.total_marcacoes}</td>
        <td class="colab-seta">→</td>
      </tr>`).join('');
    corpo.querySelectorAll<HTMLElement>('[data-colaborador]').forEach((linha) => {
      const abrir = () => {
        const c = colaboradores.find((x) => x.user_id === linha.dataset.colaborador);
        if (c) abrirDetalhe(c);
      };
      linha.addEventListener('click', abrir);
      linha.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrir(); }
      });
    });
  };
  busca.addEventListener('input', desenharTabela);
  ordenar.addEventListener('change', desenharTabela);
  desenharTabela();

  // Colaboradores em background (v10): preenchem a tabela quando
  // chegarem; falha vira aviso na seção, nunca segura o painel.
  if (colaboradoresPendentes) {
    const carregarColaboradores = async () => {
      const status = document.getElementById('admin-colab-status');
      if (status) {
        status.innerHTML = '<p class="admin-abrindo"><span class="admin-spinner" aria-hidden="true"></span> Carregando colaboradores em segundo plano… os números acima já estão valendo.</p>';
      }
      const prazoBg = () => 15_000;
      const resp = await chamarPainel<Colaborador[]>(
        session, 'rpc/admin_colaboradores', {}, prazoBg,
        'admin: admin_colaboradores (background)', 15_000,
      ).catch(() => null);
      if (!vigente()) return;
      const elStatus = document.getElementById('admin-colab-status');
      if (resp && !resp.error && resp.data) {
        colaboradores = resp.data;
        colaboradoresPendentes = false;
        const total = document.getElementById('admin-colab-total');
        if (total) total.textContent = `(${colaboradores.length})`;
        if (elStatus) elStatus.innerHTML = '';
        desenharTabela();
        console.info('[admin] colaboradores background:', colaboradores.length);
        return;
      }
      console.warn('[admin] colaboradores background falhou:',
        resp?.error?.code ?? '', resp?.error?.message ?? 'sem resposta');
      if (elStatus) {
        elStatus.innerHTML = `<p class="muted">Não consegui carregar a lista de
          colaboradores agora${resp?.error?.timeout ? ' (o banco demorou demais)' : ''}.
          Os números acima seguem valendo.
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

function abrirDetalhe(c: Colaborador) {
  document.querySelector('.folha-fundo')?.remove();
  let hojeTexto = 'Ainda não montou a escala.';
  if (c.modelo && c.data_inicio) {
    const escala: Escala = {
      nome: c.nome, modelo: c.modelo, etapa: c.etapa ?? 0, dataInicio: c.data_inicio,
    };
    const info = infoDoDia(escala, hoje());
    const modelo = modeloPorId(c.modelo);
    hojeTexto = `Hoje está ${info.trabalhando ? 'trabalhando' : 'de folga'} ·
      ${info.blocoRotulo} · dia ${info.diaNoTrecho} de ${info.totalTrecho} ·
      posição ${info.posicaoCiclo}/${info.cicloTotal} do ciclo (${modelo.descricao}).`;
  }
  const fundo = document.createElement('div');
  fundo.className = 'folha-fundo';
  fundo.innerHTML = `<div class="folha" role="dialog" aria-modal="true" aria-label="Detalhes do colaborador">
    <span class="folha-alca" aria-hidden="true"></span>
    <button class="folha-fechar" aria-label="Fechar">✕</button>
    <p class="kicker">Colaborador</p>
    <h2 class="folha-titulo">${esc(c.nome)}</h2>
    <p class="muted">${esc(c.email)} · e-mail ${c.email_confirmado ? 'confirmado' : 'não confirmado'}</p>
    <div class="admin-detalhe">
      <div><span>Cadastro</span><strong>${dataBR(c.criado_em)}</strong></div>
      <div><span>Último acesso</span><strong>${dataHoraBR(c.ultimo_acesso)}</strong></div>
      <div><span>Modelo de escala</span><strong>${esc(nomeModelo(c.modelo))}</strong></div>
      <div><span>Etapa / início</span><strong>${c.modelo ? `${(c.etapa ?? 0) + 1}ª etapa · desde ${dataBR(c.data_inicio)}` : '—'}</strong></div>
      <div><span>Marcações</span><strong>${c.total_marcacoes} (${c.banco_horas} banco de horas · ${c.eventos} eventos)</strong></div>
      <div><span>Escala atualizada</span><strong>${dataHoraBR(c.escala_atualizada_em)}</strong></div>
    </div>
    <p class="conferencia">${esc(hojeTexto)}</p>
  </div>`;
  document.body.appendChild(fundo);
  requestAnimationFrame(() => fundo.classList.add('aberta'));
  const fechar = () => {
    fundo.classList.remove('aberta');
    setTimeout(() => fundo.remove(), 220);
  };
  fundo.addEventListener('click', (e) => { if (e.target === fundo) fechar(); });
  fundo.querySelector('.folha-fechar')?.addEventListener('click', fechar);
}
