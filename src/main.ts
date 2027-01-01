import './style.css';
import { supabase, configurado, supabaseUrl, supabaseAnonKey } from './supabase';
import {
  MODELOS,
  modeloPorId,
  infoDoDia,
  proximasFolgas,
  diasAteFolga,
  diasAteTrabalho,
  totais,
  hoje,
  isoDe,
  formatarDia,
  formatarCompleto,
  formatarMes,
  cicloTotal,
  somarDias,
  idPersonalizada,
  ehPersonalizada,
  type Escala,
  type Bloco,
} from './escala';
import type { Session } from '@supabase/supabase-js';
import { iniciarConviteInstalacao, agendarConviteInstalacao } from './instalar';
import { verificarAdmin, emailEhAdmin } from './admin-check';
import { observarModais } from './foco-modal';
import { consultar, restViaProxy, restDireto, tokenSalvo } from './consultar';
import { sininhoHTML, ligarSininho, iniciarNotificacoes, pararNotificacoes, notificarFolgaChegou, notificarFeriadoSemana, notificarNovidadesApp } from './notificacoes';
import { feriadoNaData, feriadosNosProximosDias, abrirModalFeriado } from './feriados';
import { ligarContagem, turnoEfetivo, salvarTurnoLocal, type Turno } from './contagem';
import { iniciarTema, toggleTemaHTML } from './tema';
import { iniciarAberturaNatalina } from './natal';
import { iniciarOffline, mostrarDesconectado, ehErroDeRede, mensagemAmigavel } from './offline';
import {
  hamburguerHTML, iniciarMenu, definirContextoMenu, fecharMenu,
  abrirFormularioBanco, extratoBancoHTML,
} from './menu';
import {
  iniciarBanco, pararBanco, carregarBanco, estadoBanco,
  formatarMinutos, lerHoras,
} from './banco';
// Clima (tempo.ts) e painel admin (admin.ts) são os módulos mais
// pesados e só servem logado: entram por import dinâmico, fora do
// bundle da tela de login (v46, quick win invisível).
type ModuloTempo = typeof import('./tempo');
let tempoMod: ModuloTempo | null = null;
let tempoPromise: Promise<ModuloTempo> | null = null;
function carregarTempo(): Promise<ModuloTempo> {
  tempoPromise ??= import('./tempo').then((m) => { tempoMod = m; return m; });
  return tempoPromise;
}
const aplicarTempoNoCalendario = () => tempoMod?.aplicarTempoNoCalendario();
const cartaoTempoDoDia = (iso: string, trabalhando: boolean) =>
  tempoMod ? tempoMod.cartaoTempoDoDia(iso, trabalhando) : '';
const iniciarTempo = (isoHoje: string, trabalhandoHoje = false) =>
  carregarTempo().then((m) => m.iniciarTempo(isoHoje, trabalhandoHoje, false, false, souAdmin && emailEhAdmin(sessaoAtual?.user.email))).catch(() => {});

const app = document.getElementById('app') as HTMLDivElement;

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

const SOL = `<svg class="sol-icone" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="4.2" fill="currentColor"/><g stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 2.5v2.4M12 19.1v2.4M2.5 12h2.4M19.1 12h2.4M5 5l1.7 1.7M17.3 17.3L19 19M19 5l-1.7 1.7M6.7 17.3L5 19"/></g></svg>`;

function cabecalho(extra = ''): string {
  // Com `extra` é tela logada: hambúrguer à esquerda, antes da marca.
  // Sem extra (login/cadastro) não há menu — só o toggle de tema.
  return `
  <header class="nav">
    ${extra ? hamburguerHTML() : ''}
    <a class="brand" href="#"><span class="brand-mark">${SOL}</span> Escala <span>Fácil</span></a>
    ${extra || `<span class="nav-acoes">${toggleTemaHTML()}</span>`}
  </header>`;
}

function rodape(): string {
  return `<footer class="rodape"><span>Projeto elaborado por Geovane Santos ☕</span><span>Escala Fácil · sua folga, planejada</span></footer>`;
}

// Animação cartoon da folga: praia → festa → futebol.
// Com prefers-reduced-motion ou economia de dados, mostra só o poster.
function animacaoFolga(): string {
  return `
  <figure class="folga-video">
    <video autoplay muted loop playsinline preload="metadata"
      poster="/media/folga-cartoon-poster.jpg"
      aria-label="Animação: curtindo a folga na praia, numa festa e jogando futebol">
      <source src="/media/folga-cartoon.mp4" type="video/mp4" />
    </video>
  </figure>`;
}

function ligarAnimacaoFolga() {
  const video = app.querySelector<HTMLVideoElement>('.folga-video video');
  if (!video) return;
  const conexao = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  const reduzir = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduzir || conexao?.saveData) {
    video.removeAttribute('autoplay');
    video.pause();
    video.removeAttribute('src');
    video.querySelector('source')?.remove();
    video.load(); // fica só o poster
    return;
  }
  video.play().catch(() => { /* autoplay bloqueado: poster permanece */ });
  // Pausa quando sai da tela ou a aba fica oculta (economia de
  // bateria/dados, sem mudar nada visualmente). AbortController
  // limpa os ouvintes da renderização anterior.
  animacaoFolgaAbort?.abort();
  const controle = new AbortController();
  animacaoFolgaAbort = controle;
  let visivelNaTela = true;
  const sincronizar = () => {
    if (!video.isConnected) { controle.abort(); return; }
    if (visivelNaTela && !document.hidden) {
      video.play().catch(() => { /* poster permanece */ });
    } else {
      video.pause();
    }
  };
  const observador = new IntersectionObserver((entradas) => {
    visivelNaTela = entradas.some((e) => e.isIntersecting);
    sincronizar();
  }, { threshold: 0.15 });
  observador.observe(video);
  controle.signal.addEventListener('abort', () => observador.disconnect());
  document.addEventListener('visibilitychange', sincronizar, { signal: controle.signal });
}

let animacaoFolgaAbort: AbortController | null = null;

function telaCarregando() {
  app.innerHTML = `${cabecalho()}
  <main class="centro"><p class="muted carregando">Carregando sua escala…</p></main>`;
}

function telaSemConfig() {
  app.innerHTML = `${cabecalho()}
  <main class="centro">
    <div class="cartao estreito">
      <p class="kicker">Quase lá</p>
      <h1>Falta conectar o Supabase</h1>
      <p class="muted">Esta página precisa de duas variáveis de ambiente para funcionar:</p>
      <pre class="codigo">VITE_SUPABASE_URL
VITE_SUPABASE_ANON_KEY</pre>
      <p class="muted">Local: copie <code>.env.example</code> para <code>.env</code> e preencha.
      Na Vercel: <strong>Settings → Environment Variables</strong>, depois faça um novo deploy.
      O passo a passo completo está no <code>README.md</code> do projeto.</p>
    </div>
  </main>${rodape()}`;
}

// ---------- Auth ----------

let modoAuth: 'entrar' | 'criar' = 'entrar';

function telaAuth(mensagem = '', erro = false) {
  const criar = modoAuth === 'criar';
  app.innerHTML = `${cabecalho()}
  <main class="auth-grid">
    <section class="auth-copy">
      <p class="eyebrow"><span class="dot"></span> padrão 6x2 · 6x2 · 6x2 · 5x3</p>
      <h1>Se planeje para<br />o que mais importa:<br /><em>sua folga.</em></h1>
      <p class="sub">Aqui você gerencia sua escala sem fazer conta de cabeça:
      diga em qual etapa está e quando ela começou, e a gente calcula o ciclo
      inteiro — trabalho, folga e o calendário dos próximos meses.</p>
      ${animacaoFolga()}
    </section>
    <section class="cartao auth-cartao">
      <p class="kicker">${criar ? 'Criar conta' : 'Entrar'}</p>
      <h2>${criar ? 'Bem-vindo ao Escala Fácil' : 'Bom te ver de novo'}</h2>
      ${mensagem ? `<p class="${erro ? 'alerta' : 'sucesso'}" role="status">${esc(mensagem)}</p>` : ''}
      <form id="form-auth" novalidate>
        ${criar ? `<label>Seu nome
          <input type="text" name="nome" required autocomplete="name" placeholder="Como podemos te chamar?" />
        </label>` : ''}
        <label>E-mail
          <input type="email" name="email" required autocomplete="email" placeholder="voce@email.com" />
        </label>
        <label>Senha
          <input type="password" name="senha" required minlength="6"
            autocomplete="${criar ? 'new-password' : 'current-password'}" placeholder="mínimo 6 caracteres" />
        </label>
        <button class="btn btn-dark largo" type="submit" id="btn-auth">
          ${criar ? 'Criar conta' : 'Entrar'} <span>→</span>
        </button>
      </form>
      <p class="troca">
        ${criar ? 'Já tem conta?' : 'Ainda não tem conta?'}
        <button class="link" id="trocar-modo">${criar ? 'Entrar' : 'Criar conta'}</button>
      </p>
      ${criar ? '' : `<p class="troca">
        Esqueceu a senha?
        <button class="link" id="recuperar-senha">Receber link por e-mail</button>
      </p>`}
    </section>
  </main>
  ${rodape()}`;

  ligarAnimacaoFolga();
  agendarConviteInstalacao();

  document.getElementById('trocar-modo')?.addEventListener('click', () => {
    modoAuth = criar ? 'entrar' : 'criar';
    telaAuth();
  });

  document.getElementById('recuperar-senha')?.addEventListener('click', async () => {
    if (!supabase) return;
    const campo = document.querySelector<HTMLInputElement>('input[name="email"]');
    const email = campo?.value.trim() ?? '';
    if (!email) {
      telaAuth('Escreve seu e-mail no campo acima e toca de novo em "Receber link por e-mail".', true);
      return;
    }
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: window.location.origin,
    });
    if (error) return telaAuth(traduzErro(error.message), true);
    telaAuth('Se esse e-mail tiver conta, enviamos um link para você criar uma senha nova. Olhe a caixa de entrada.');
  });

  document.getElementById('form-auth')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!supabase) return;
    const form = e.target as HTMLFormElement;
    const email = (form.elements.namedItem('email') as HTMLInputElement).value.trim();
    const senha = (form.elements.namedItem('senha') as HTMLInputElement).value;
    const nome = ((form.elements.namedItem('nome') as HTMLInputElement | null)?.value ?? '').trim();
    if (criar && !nome) return telaAuth('Me diz seu nome para a gente te receber direito.', true);
    if (!email || senha.length < 6) return telaAuth('Confira o e-mail e use uma senha de pelo menos 6 caracteres.', true);
    const btn = document.getElementById('btn-auth') as HTMLButtonElement;
    btn.disabled = true;
    btn.textContent = 'Aguarde…';

    if (criar) {
      const { data, error } = await supabase.auth.signUp({
        email,
        password: senha,
        options: { emailRedirectTo: window.location.origin, data: { nome } },
      });
      if (error) return telaAuth(traduzErro(error.message), true);
      if (!data.session) {
        modoAuth = 'entrar';
        return telaAuth('Conta criada! Confirme o e-mail que enviamos e depois entre aqui.');
      }
      // sessão já ativa: onAuthStateChange cuida do resto
    } else {
      const { error } = await supabase.auth.signInWithPassword({ email, password: senha });
      if (error) return telaAuth(traduzErro(error.message), true);
    }
  });
}

function telaNovaSenha(session: Session, mensagem = '') {
  app.innerHTML = `${cabecalho()}
  <main class="centro">
    <section class="cartao estreito">
      <p class="kicker">Senha nova</p>
      <h2>Crie sua senha nova</h2>
      ${mensagem ? `<p class="alerta" role="alert">${esc(mensagem)}</p>` : ''}
      <form id="form-nova-senha" novalidate>
        <label>Nova senha
          <input type="password" name="senha" required minlength="6"
            autocomplete="new-password" placeholder="mínimo 6 caracteres" />
        </label>
        <button class="btn btn-dark largo" type="submit" id="btn-nova-senha">
          Salvar senha nova <span>→</span>
        </button>
      </form>
    </section>
  </main>
  ${rodape()}`;

  document.getElementById('form-nova-senha')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!supabase) return;
    const form = e.target as HTMLFormElement;
    const senha = (form.elements.namedItem('senha') as HTMLInputElement).value;
    if (senha.length < 6) return telaNovaSenha(session, 'A senha precisa ter pelo menos 6 caracteres.');
    const btn = document.getElementById('btn-nova-senha') as HTMLButtonElement;
    btn.disabled = true;
    btn.textContent = 'Salvando…';
    const { error } = await supabase.auth.updateUser({ password: senha });
    if (error) return telaNovaSenha(session, traduzErro(error.message));
    const resultado = await buscarEscala(session.user.id);
    if (resultado.tipo === 'ok') telaResultado(session, resultado.escala);
    else if (resultado.tipo === 'sem') telaOnboarding(session);
    else telaErroEscala(session);
  });
}

// Erro ao buscar a escala (rede/servidor) NUNCA cai no onboarding:
// reconfigurar por cima apagaria a escala salva (upsert). Mostra
// tentar de novo, sem tocar em nada salvo.
function telaErroEscala(session: Session) {
  atualizarMenu(session, 'outra');
  app.innerHTML = `${cabecalho(botaoSair())}
  <main class="centro">
    <section class="cartao estreito">
      <p class="kicker">Ops</p>
      <h2>Não consegui carregar sua escala</h2>
      <p class="muted">Sua escala continua salva — foi só a conexão que
      falhou agora. Confira a internet e tente de novo.</p>
      <button class="btn btn-dark largo" type="button" id="btn-recarregar-escala">
        Tentar de novo <span>→</span>
      </button>
    </section>
  </main>
  ${rodape()}`;
  ligarSair();
  document.getElementById('btn-recarregar-escala')?.addEventListener('click', async () => {
    telaCarregando();
    const resultado = await buscarEscala(session.user.id);
    if (resultado.tipo === 'ok') { escalaAtual = resultado.escala; telaResultado(session, resultado.escala); }
    else if (resultado.tipo === 'sem') telaOnboarding(session);
    else telaErroEscala(session);
  });
}

function traduzErro(msg: string): string {
  if (ehErroDeRede(msg) || !navigator.onLine) {
    mostrarDesconectado();
    return 'Você está desconectado. Confira a internet e tente de novo.';
  }
  const m = msg.toLowerCase();
  if (m.includes('invalid login credentials')) return 'E-mail ou senha incorretos. Confira e tente de novo.';
  if (m.includes('already registered')) return 'Esse e-mail já tem conta. Tente entrar.';
  if (m.includes('password')) return 'A senha precisa ter pelo menos 6 caracteres.';
  if (m.includes('email not confirmed')) return 'Confirme seu e-mail antes de entrar (olhe a caixa de entrada).';
  if (m.includes('rate limit')) return 'Muitas tentativas seguidas. Espere um minuto e tente de novo.';
  return mensagemAmigavel(msg, 'Algo deu errado. Tente de novo em instantes.');
}

// ---------- Banco ----------

interface LinhaEscala {
  nome: string;
  modelo: string;
  etapa: number;
  data_inicio: string;
}

type ResultadoEscala =
  | { tipo: 'ok'; escala: Escala }
  | { tipo: 'sem' }
  | { tipo: 'erro' };

async function buscarEscala(userId: string): Promise<ResultadoEscala> {
  if (!supabase) return { tipo: 'erro' };
  // Tempo limite DURO (Promise.race em consultar): o abort sozinho não
  // cancela chamada presa antes do fetch (sessão/refresh travado).
  const { data, error } = await consultar<LinhaEscala>(
    (signal) => supabase!
      .from('escalas')
      .select('nome, modelo, etapa, data_inicio')
      .eq('user_id', userId)
      .retry(false)
      .abortSignal(signal)
      .maybeSingle(),
    8_000,
    'buscarEscala',
  );
  if (error && ehErroDeRede(error)) mostrarDesconectado();
  // Erro (rede/timeout/servidor) é diferente de "ainda não tem
  // escala": só 'sem' pode ir para o onboarding.
  if (error) return { tipo: 'erro' };
  if (!data) return { tipo: 'sem' };
  const linha = data;
  return { tipo: 'ok', escala: { nome: linha.nome, modelo: linha.modelo, etapa: linha.etapa, dataInicio: linha.data_inicio } };
}

async function salvarEscala(userId: string, escala: Escala): Promise<string | null> {
  if (!supabase) return 'Supabase não configurado.';
  const { error } = await supabase.from('escalas').upsert(
    {
      user_id: userId,
      nome: escala.nome,
      modelo: escala.modelo,
      etapa: escala.etapa,
      data_inicio: escala.dataInicio,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id' },
  );
  if (error && ehErroDeRede(error)) mostrarDesconectado();
  return error ? mensagemAmigavel(error, 'Não consegui salvar agora. Tente de novo.') : null;
}

function nomeDaSessao(session: Session, escala?: Escala | null): string {
  const meta = session.user.user_metadata as Record<string, unknown> | undefined;
  const doMeta = typeof meta?.nome === 'string' ? meta.nome.trim() : '';
  return doMeta || escala?.nome?.trim() || '';
}

function telaOnboarding(session: Session) {
  atualizarMenu(session, 'outra');
  const nome = nomeDaSessao(session);
  const primeiro = nome.split(' ')[0];
  const slides = [
    {
      icone: '☀️',
      titulo: `Olá${primeiro ? `, ${esc(primeiro)}` : ''}, bem-vindo ao <em>Escala Fácil</em>`,
      texto: 'Aqui você gerencia sua escala sem fazer conta de cabeça. A gente calcula o ciclo inteiro para você.',
    },
    {
      icone: '🌴',
      titulo: 'Sua folga, <em>planejada</em>',
      texto: 'Veja as próximas folgas com antecedência, marque banco de horas e compromissos no calendário e planeje o descanso.',
    },
    {
      icone: '📅',
      titulo: 'Se planeje para o que mais importa: <em>sua folga.</em>',
      texto: 'É rapidinho: escolha o modelo da escala, diga em qual etapa está e quando ela começou. O resto é com a gente.',
    },
  ];
  let atual = 0;

  const render = () => {
    const slide = slides[atual];
    const ultimo = atual === slides.length - 1;
    app.innerHTML = `${cabecalho(botaoSair())}
    <main class="centro">
      <div class="cartao wizard onboarding">
        ${animacaoFolga()}
        <div class="onb-slide" key="${atual}">
          <span class="onb-icone" aria-hidden="true">${slide.icone}</span>
          <h1 class="onboarding-titulo">${slide.titulo}</h1>
          <p class="sub">${slide.texto}</p>
        </div>
        <div class="onb-pontos" aria-hidden="true">
          ${slides.map((_, i) => `<span class="${i === atual ? 'ativo' : ''}"></span>`).join('')}
        </div>
        <div class="acoes onb-acoes">
          ${ultimo ? '<span></span>' : '<button class="btn btn-ghost" id="onb-pular">Pular</button>'}
          <button class="btn btn-dark" id="onb-proximo">${ultimo ? 'Montar minha escala' : 'Próximo'} <span>→</span></button>
        </div>
      </div>
    </main>
    ${rodape()}`;
    ligarSair();
    ligarAnimacaoFolga();
    document.getElementById('onb-pular')?.addEventListener('click', () => telaWizard(session, null));
    document.getElementById('onb-proximo')?.addEventListener('click', () => {
      if (ultimo) telaWizard(session, null);
      else { atual++; render(); }
    });
  };
  render();
}

// ---------- Wizard ----------

interface Rascunho {
  nome: string;
  modelo: string;
  etapa: number;
  dataInicio: string;
  blocosCustom: Array<{ trabalho: number; folga: number }>;
}

function telaWizard(session: Session, existente: Escala | null) {
  atualizarMenu(session, 'outra');
  const nomeConhecido = nomeDaSessao(session, existente);
  const blocosExistentes = existente && ehPersonalizada(existente.modelo)
    ? modeloPorId(existente.modelo).blocos.map((b) => ({ trabalho: b.trabalho, folga: b.folga }))
    : [{ trabalho: 6, folga: 2 }, { trabalho: 5, folga: 3 }];
  const rascunho: Rascunho = existente
    ? { ...existente, nome: existente.nome || nomeConhecido, blocosCustom: blocosExistentes }
    : { nome: nomeConhecido, modelo: 'ambev', etapa: 0, dataInicio: isoDe(hoje()), blocosCustom: blocosExistentes };
  // com nome vindo do cadastro/escala, o wizard tem 3 passos (sem pedir nome de novo)
  const pedirNome = !nomeConhecido;
  let passo = pedirNome ? 0 : 1;
  const totalPassos = 4;
  const numeroPasso = () => (pedirNome ? passo + 1 : passo);
  const totalExibido = pedirNome ? 4 : 3;

  const render = (erro = '') => {
    const modelo = rascunho.modelo === 'personalizada' ? modeloPorId(idPersonalizada(rascunho.blocosCustom)) : modeloPorId(rascunho.modelo);
    if (rascunho.etapa >= modelo.blocos.length) rascunho.etapa = 0;

    const conteudo = [
      // 1 — nome
      `<p class="kicker">Passo ${numeroPasso()} de ${totalExibido}</p>
       <h2>Como você se chama?</h2>
       <label>Seu nome
         <input id="campo-nome" type="text" value="${esc(rascunho.nome)}" placeholder="Ex.: Geovane" autocomplete="name" />
       </label>`,
      // 2 — modelo
      `<p class="kicker">Passo ${numeroPasso()} de ${totalExibido}</p>
       <h2>Qual é o modelo da sua escala?</h2>
       <div class="opcoes">
         ${MODELOS.map(
           (m) => `<button type="button" class="opcao ${m.id === rascunho.modelo ? 'ativa' : ''}" data-modelo="${m.id}">
             <span class="opcao-titulo">${esc(m.nome)}${m.destaque ? ' <span class="selo">padrão</span>' : ''}</span>
             <span class="opcao-desc">${esc(m.descricao)}</span>
           </button>`,
         ).join('')}
         <button type="button" class="opcao ${rascunho.modelo === 'personalizada' ? 'ativa' : ''}" data-modelo="personalizada">
           <span class="opcao-titulo">Personalizada <span class="selo">você monta</span></span>
           <span class="opcao-desc">Monte a sequência de blocos do seu jeito</span>
         </button>
       </div>
       ${rascunho.modelo === 'personalizada' ? construtorCustom(rascunho.blocosCustom) : ''}`,
      // 3 — etapa
      `<p class="kicker">Passo ${numeroPasso()} de ${totalExibido}</p>
       <h2>Em qual etapa você está agora?</h2>
       <div class="opcoes">
         ${modelo.blocos
           .map(
             (b, i) => `<button type="button" class="opcao ${i === rascunho.etapa ? 'ativa' : ''}" data-etapa="${i}">
               <span class="opcao-titulo">${esc(b.rotulo)}</span>
               <span class="opcao-desc">${b.trabalho} ${b.trabalho === 1 ? 'dia' : 'dias'} de trabalho, depois ${b.folga} de folga</span>
             </button>`,
           )
           .join('')}
       </div>`,
      // 4 — data de início
      `<p class="kicker">Passo ${numeroPasso()} de ${totalExibido}</p>
       <h2>Que dia começou essa etapa?</h2>
       <p class="muted">O primeiro dia de trabalho da etapa <strong>${esc(modelo.blocos[rascunho.etapa].rotulo)}</strong>.</p>
       <label>Data de início
         <input id="campo-data" type="date" value="${rascunho.dataInicio}" />
       </label>
       ${resumoConferencia(rascunho)}`,
    ][passo];

    app.innerHTML = `${cabecalho(botaoSair())}
    <main class="centro">
      <div class="cartao wizard">
        <div class="progresso" aria-hidden="true">
          ${Array.from({ length: totalExibido }, (_, i) => `<span class="${i < numeroPasso() ? 'cheio' : ''}"></span>`).join('')}
        </div>
        ${erro ? `<p class="alerta" role="alert">${esc(erro)}</p>` : ''}
        <div class="passo">${conteudo}</div>
        <div class="acoes">
          ${passo > (pedirNome ? 0 : 1) ? '<button class="btn btn-ghost" id="voltar">← Voltar</button>' : existente ? '<button class="btn btn-ghost" id="cancelar">Cancelar</button>' : '<span></span>'}
          <button class="btn btn-dark" id="avancar">${passo === totalPassos - 1 ? 'Salvar e ver minha escala' : 'Continuar'} <span>→</span></button>
        </div>
      </div>
    </main>
    ${rodape()}`;

    ligarSair();
    document.querySelectorAll<HTMLButtonElement>('[data-modelo]').forEach((b) =>
      b.addEventListener('click', () => {
        rascunho.modelo = b.dataset.modelo as string;
        rascunho.etapa = 0;
        render();
      }),
    );
    document.querySelectorAll<HTMLButtonElement>('[data-bloco-acao]').forEach((b) =>
      b.addEventListener('click', () => {
        const [acao, idx] = (b.dataset.blocoAcao as string).split(':');
        const i = Number(idx);
        const bloco = rascunho.blocosCustom[i];
        if (acao === 't-mais' && bloco) bloco.trabalho = Math.min(31, bloco.trabalho + 1);
        if (acao === 't-menos' && bloco) bloco.trabalho = Math.max(1, bloco.trabalho - 1);
        if (acao === 'f-mais' && bloco) bloco.folga = Math.min(31, bloco.folga + 1);
        if (acao === 'f-menos' && bloco) bloco.folga = Math.max(0, bloco.folga - 1);
        if (acao === 'remover' && rascunho.blocosCustom.length > 1) rascunho.blocosCustom.splice(i, 1);
        if (acao === 'adicionar' && rascunho.blocosCustom.length < 8) rascunho.blocosCustom.push({ trabalho: 5, folga: 2 });
        rascunho.etapa = 0;
        render();
      }),
    );
    document.querySelectorAll<HTMLButtonElement>('[data-etapa]').forEach((b) =>
      b.addEventListener('click', () => {
        rascunho.etapa = Number(b.dataset.etapa);
        render();
      }),
    );
    document.getElementById('voltar')?.addEventListener('click', () => {
      capturar();
      passo--;
      render();
    });
    document.getElementById('cancelar')?.addEventListener('click', () => {
      if (existente) telaResultado(session, existente);
    });
    document.getElementById('avancar')?.addEventListener('click', async () => {
      capturar();
      if (passo === 0 && !rascunho.nome.trim()) return render('Me diz seu nome para eu te chamar direito.');
      if (passo === 1 && rascunho.modelo === 'personalizada' &&
          (rascunho.blocosCustom.length === 0 || rascunho.blocosCustom.some((b) => b.trabalho < 1)))
        return render('Monte pelo menos um bloco com dias de trabalho.');
      if (passo === 3 && !rascunho.dataInicio) return render('Escolha o dia em que a etapa começou.');
      if (passo < totalPassos - 1) {
        passo++;
        return render();
      }
      const btn = document.getElementById('avancar') as HTMLButtonElement;
      btn.disabled = true;
      btn.textContent = 'Salvando…';
      const escala: Escala = {
        nome: rascunho.nome.trim(),
        modelo: rascunho.modelo === 'personalizada' ? idPersonalizada(rascunho.blocosCustom) : rascunho.modelo,
        etapa: rascunho.etapa,
        dataInicio: rascunho.dataInicio,
      };
      const erroSalvar = await salvarEscala(session.user.id, escala);
      if (erroSalvar) return render(`Não consegui salvar: ${erroSalvar}`);
      telaResultado(session, escala);
    });

    const campoNome = document.getElementById('campo-nome') as HTMLInputElement | null;
    campoNome?.focus();
  };

  const capturar = () => {
    const nome = document.getElementById('campo-nome') as HTMLInputElement | null;
    if (nome) rascunho.nome = nome.value;
    const data = document.getElementById('campo-data') as HTMLInputElement | null;
    if (data) rascunho.dataInicio = data.value;
  };

  render();
}

function construtorCustom(blocos: Array<{ trabalho: number; folga: number }>): string {
  const trabalho = blocos.reduce((s, b) => s + b.trabalho, 0);
  const folga = blocos.reduce((s, b) => s + b.folga, 0);
  const stepper = (acao: string, rotulo: string) =>
    `<button type="button" class="stepper" data-bloco-acao="${acao}" aria-label="${rotulo}">${rotulo}</button>`;
  return `<div class="construtor">
    <p class="construtor-titulo">Sua sequência de blocos</p>
    ${blocos.map((b, i) => `<div class="bloco-linha">
      <span class="bloco-nome">Bloco ${i + 1}</span>
      <span class="bloco-campo">Trabalho ${stepper(`t-menos:${i}`, '−')}<strong>${b.trabalho}</strong>${stepper(`t-mais:${i}`, '+')}</span>
      <span class="bloco-campo">Folga ${stepper(`f-menos:${i}`, '−')}<strong>${b.folga}</strong>${stepper(`f-mais:${i}`, '+')}</span>
      ${blocos.length > 1 ? `<button type="button" class="link bloco-remover" data-bloco-acao="remover:${i}">remover</button>` : ''}
    </div>`).join('')}
    ${blocos.length < 8 ? '<button type="button" class="btn btn-ghost pequeno" data-bloco-acao="adicionar:0">+ Adicionar bloco</button>' : ''}
    <p class="conferencia">Prévia do ciclo: <strong>${blocos.map((b) => `${b.trabalho}x${b.folga}`).join(' · ')}</strong>
      — ${trabalho + folga} dias no total, ${trabalho} de trabalho e ${folga} de folga.</p>
  </div>`;
}

function resumoConferencia(r: Rascunho): string {
  if (!r.dataInicio) return '';
  const escala: Escala = {
    nome: r.nome.trim() || 'Você',
    modelo: r.modelo === 'personalizada' ? idPersonalizada(r.blocosCustom) : r.modelo,
    etapa: r.etapa,
    dataInicio: r.dataInicio,
  };
  const info = infoDoDia(escala, hoje());
  return `<p class="conferencia">Conferindo: hoje você está
    <strong>${info.trabalhando ? 'trabalhando' : 'de folga'}</strong>
    (${info.blocoRotulo}, dia ${info.diaNoTrecho} de ${info.totalTrecho}).
    Se não bate, volte e ajuste a etapa ou a data.</p>`;
}

// ---------- Resultado ----------

// Estado para a área do admin: quem está logado e se pode ver o painel.
// Quem decide o acesso de verdade é o banco (RPCs admin_*); aqui é só a porta.
let sessaoAtual: Session | null = null;
let escalaAtual: Escala | null = null;
let souAdmin = false;
let turmaAtual: string | null = null;
let telaAtualGlobal: 'escala' | 'perfil' | 'banco' | 'admin' | 'comunidade' | 'outra' = 'outra';

const ICONE_PAINEL = `<svg class="nav-icone" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>`;

function botaoSair(): string {
  // Topo direito só com uso rápido: tema + sininho (+ Admin).
  // O Sair mora no rodapé da sidebar (menu.ts).
  const admin = souAdmin
    ? `<a class="link-admin" href="#admin" id="ir-admin" aria-label="Painel do administrador">${ICONE_PAINEL}<span>Admin</span></a>`
    : '';
  return `<span class="nav-acoes">${toggleTemaHTML()}${sininhoHTML()}${admin}</span>`;
}

async function sairDoApp() {
  fecharMenu();
  if (location.hash === '#admin' || location.hash === '#comunidade') history.replaceState(null, '', location.pathname);
  await supabase?.auth.signOut();
}

function ligarSair() {
  ligarSininho();
  document.getElementById('ir-admin')?.addEventListener('click', (e) => {
    e.preventDefault();
    if (!sessaoAtual) return;
    history.replaceState(null, '', '#admin');
    void abrirAdmin(sessaoAtual);
  });
}

async function abrirAdmin(session: Session) {
  atualizarMenu(session, 'admin');
  let telaAdmin: typeof import('./admin').telaAdmin;
  try {
    ({ telaAdmin } = await import('./admin'));
  } catch {
    // Chunk não baixou (offline): avisa sem quebrar a tela atual.
    mostrarDesconectado();
    return;
  }
  await telaAdmin(app, session, {
    cabecalho,
    rodape,
    botaoSair,
    ligarSair,
    voltar: () => {
      history.replaceState(null, '', location.pathname);
      if (escalaAtual) telaResultado(session, escalaAtual);
      else telaOnboarding(session);
    },
  });
}


// Chat CLT (v52, silencioso): somente chat dos colegas em
// construção. Só o admin enxerga a entrada e só ele entra por
// enquanto — para os demais usuários nada muda. O módulo entra por
// import dinâmico: quem não abre não baixa nada.
async function abrirComunidade(session: Session) {
  if (!souAdmin || !emailEhAdmin(session.user.email) || !(await verificarAdmin(session, true))) {
    if (sessaoAtual?.user.id !== session.user.id) return;
    history.replaceState(null, '', location.pathname);
    if (escalaAtual) telaResultado(session, escalaAtual);
    else telaOnboarding(session);
    return;
  }
  if (sessaoAtual?.user.id !== session.user.id || location.hash !== '#comunidade') return;
  atualizarMenu(session, 'comunidade');
  let telaComunidade: typeof import('./comunidade').telaComunidade;
  try {
    ({ telaComunidade } = await import('./comunidade'));
  } catch {
    mostrarDesconectado();
    return;
  }
  if (sessaoAtual?.user.id !== session.user.id || location.hash !== '#comunidade') return;
  await telaComunidade(app, {
    session,
    nome: nomeDaSessao(session, escalaAtual) || escalaAtual?.nome || 'Geovane',
    turma: turmaAtual,
    escala: escalaAtual,
    souAdmin,
    cabecalho,
    rodape: rodape(),
    botaoSair,
    ligarSair,
    voltar: () => {
      history.replaceState(null, '', location.pathname);
      if (escalaAtual) telaResultado(session, escalaAtual);
      else telaOnboarding(session);
    },
  });
}

// ---------- menu lateral (sidebar) ----------

function atualizarMenu(session: Session, tela: typeof telaAtualGlobal) {
  telaAtualGlobal = tela;
  const nome = nomeDaSessao(session, escalaAtual) || escalaAtual?.nome || '';
  definirContextoMenu({
    nome,
    email: session.user.email ?? '',
    turma: turmaAtual,
    modeloNome: escalaAtual ? modeloPorId(escalaAtual.modelo).nome : null,
    souAdmin,
    temEscala: Boolean(escalaAtual),
    telaAtual: tela,
    acoes: {
      minhaEscala: () => {
        history.replaceState(null, '', location.pathname);
        if (escalaAtual) telaResultado(session, escalaAtual);
        else telaOnboarding(session);
      },
      perfil: () => telaPerfil(session),
      banco: () => telaBanco(session),
      exportarFolgas: () => { void exportarFolgas(session); },
      painelAdmin: () => {
        history.replaceState(null, '', '#admin');
        void abrirAdmin(session);
      },
      comunidade: () => {
        history.replaceState(null, '', '#comunidade');
        void abrirComunidade(session);
      },
      sair: () => { void sairDoApp(); },
      aoMudarBanco: () => {
        if (telaAtualGlobal === 'banco') telaBanco(session, true);
      },
    },
  });
}

async function buscarMinhaTurma() {
  turmaAtual = null;
  if (!supabase) return;
  const { data, error } = await consultar<string | null>(
    (signal) => supabase!.rpc('minha_turma').retry(false).abortSignal(signal),
    6_000,
    'minha_turma',
  );
  // Sem a migração do saldo, a função não existe: sidebar mostra
  // "sem turma definida" e nada quebra.
  if (!error && typeof data === 'string' && data) turmaAtual = data;
}

// ---------- tela Banco de horas ----------

function telaBanco(session: Session, redesenho = false) {
  atualizarMenu(session, 'banco');
  const banco = estadoBanco();
  const saldo = banco.saldoMinutos;
  const porDia = banco.minutosPorDia;
  const dias = porDia > 0 ? saldo / porDia : 0;
  app.innerHTML = `${cabecalho(botaoSair())}
  <main class="resultado banco-tela">
    <section class="hero-resultado">
      <p class="eyebrow"><span class="dot"></span> banco de horas</p>
      <h1>Seu saldo, <em>sem conta de cabeça.</em></h1>
      <p class="sub">Adicione as horas que você tem no sistema da empresa.
      Cada banco tirado — marcado por você ou agendado pela gestão —
      desconta sozinho; se cancelar, as horas voltam.</p>
      <section class="banco-cartao${saldo < 0 ? ' negativo' : ''}" aria-label="Saldo de banco de horas">
        <p class="sidebar-saldo-rotulo">Saldo de banco de horas</p>
        <p class="banco-cartao-numero">${banco.disponivel === null ? '…' : esc(formatarMinutos(saldo))}</p>
        <p class="sidebar-saldo-detalhe">${banco.disponivel === false
          ? 'O saldo de banco de horas ainda está sendo ativado. O resto do app segue normal.'
          : saldo > 0
            ? `Rende ${dias >= 10 ? Math.floor(dias) : dias.toFixed(1).replace('.', ',')} ${dias < 2 ? 'dia' : 'dias'} de banco · 1 dia = ${esc(formatarMinutos(porDia))}`
            : saldo === 0
              ? `1 dia de banco = ${esc(formatarMinutos(porDia))}. Adicione suas horas para começar.`
              : 'Saldo negativo — o app só avisa, quem manda é a empresa.'}</p>
        <div class="sidebar-saldo-botoes">
          <button type="button" class="sidebar-saldo-btn principal" data-banco-form="adicionar"
            ${banco.disponivel === false ? 'disabled' : ''}>＋ Adicionar horas</button>
          <button type="button" class="sidebar-saldo-btn" data-banco-form="atualizar"
            ${banco.disponivel === false ? 'disabled' : ''}>Atualizar saldo</button>
        </div>
      </section>
    </section>
    <section class="secao">
      <p class="kicker">Histórico</p>
      <h2>Movimentações</h2>
      <div id="banco-extrato">${extratoBancoHTML()}</div>
      <div class="acoes fim">
        <button class="btn btn-ghost" id="banco-voltar">← Minha escala</button>
      </div>
    </section>
    ${rodape()}
  </main>`;
  ligarSair();
  app.querySelectorAll<HTMLElement>('[data-banco-form]').forEach((btn) =>
    btn.addEventListener('click', () => {
      abrirFormularioBanco(
        btn.dataset.bancoForm === 'atualizar' ? 'atualizar' : 'adicionar',
        () => telaBanco(session, true),
      );
    }));
  document.getElementById('banco-voltar')?.addEventListener('click', () => {
    if (escalaAtual) telaResultado(session, escalaAtual);
    else telaOnboarding(session);
  });
  if (!redesenho) {
    void carregarBanco().then(() => {
      if (telaAtualGlobal === 'banco') telaBanco(session, true);
    });
  }
}

// ---------- tela Perfil ----------

function telaPerfil(session: Session, mensagem = '', erro = false) {
  atualizarMenu(session, 'perfil');
  const nome = nomeDaSessao(session, escalaAtual) || escalaAtual?.nome || '';
  const modelo = escalaAtual ? modeloPorId(escalaAtual.modelo) : null;
  const banco = estadoBanco();
  app.innerHTML = `${cabecalho(botaoSair())}
  <main class="resultado perfil-tela">
    <section class="hero-resultado">
      <p class="eyebrow"><span class="dot"></span> perfil</p>
      <h1>Olá, <em>${esc(nome.split(' ')[0] || 'colaborador')}.</em></h1>
      ${mensagem ? `<p class="${erro ? 'alerta' : 'sucesso'}" role="status" style="margin-top:20px">${esc(mensagem)}</p>` : ''}
      <div class="perfil-grade">
        <section class="cartao perfil-cartao">
          <p class="kicker">Seus dados</p>
          <form id="form-perfil" novalidate>
            <label>Seu nome
              <input type="text" name="nome" value="${esc(nome)}" autocomplete="name" maxlength="80" />
            </label>
            <label>E-mail
              <input type="email" value="${esc(session.user.email ?? '')}" disabled />
            </label>
            <button class="btn btn-dark largo" type="submit" id="btn-perfil">Salvar nome</button>
          </form>
          <dl class="perfil-fatos">
            <div><dt>Turma / turno</dt><dd>${turmaAtual ? esc(turmaAtual === 'ADM' ? 'Adm' : `Turma ${turmaAtual}`) : 'Sem turma definida'}</dd></div>
            <div><dt>Modelo de escala</dt><dd>${modelo ? esc(modelo.nome) : 'Ainda não montou'}</dd></div>
            ${escalaAtual ? `<div><dt>Etapa atual</dt><dd>${esc(modelo!.blocos[escalaAtual.etapa]?.rotulo ?? '')} · desde ${esc(escalaAtual.dataInicio.split('-').reverse().join('/'))}</dd></div>` : ''}
            <div><dt>Saldo de banco</dt><dd>${banco.disponivel ? esc(formatarMinutos(banco.saldoMinutos)) : '—'}</dd></div>
          </dl>
          <div class="acoes fim">
            ${escalaAtual
              ? '<button class="btn btn-ghost" id="perfil-editar-escala">Editar minha escala</button>'
              : '<button class="btn btn-ghost" id="perfil-montar-escala">Montar minha escala</button>'}
            <button class="btn btn-ghost" id="perfil-banco">Banco de horas</button>
          </div>
        </section>
        <section class="cartao perfil-cartao">
          <p class="kicker">Segurança</p>
          <h2>Trocar senha</h2>
          <form id="form-senha-perfil" novalidate>
            <label>Nova senha
              <input type="password" name="senha" minlength="6" autocomplete="new-password"
                placeholder="mínimo 6 caracteres" />
            </label>
            <button class="btn btn-dark largo" type="submit" id="btn-senha-perfil">Salvar senha nova</button>
          </form>
          <p class="muted perfil-nota">A turma é definida pela gestão no painel
          do administrador. Se a sua estiver errada, fale com o Geovane.</p>
        </section>
      </div>
    </section>
    ${rodape()}
  </main>`;
  ligarSair();
  document.getElementById('perfil-editar-escala')?.addEventListener('click', () => {
    if (escalaAtual) telaWizard(session, escalaAtual);
  });
  document.getElementById('perfil-montar-escala')?.addEventListener('click', () => telaOnboarding(session));
  document.getElementById('perfil-banco')?.addEventListener('click', () => telaBanco(session));
  document.getElementById('form-perfil')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!supabase) return;
    const campo = (e.target as HTMLFormElement).elements.namedItem('nome') as HTMLInputElement;
    const novoNome = campo.value.trim();
    if (!novoNome) return telaPerfil(session, 'Me diz seu nome para eu te chamar direito.', true);
    const btn = document.getElementById('btn-perfil') as HTMLButtonElement;
    btn.disabled = true;
    btn.textContent = 'Salvando…';
    const { error } = await supabase.auth.updateUser({ data: { nome: novoNome } });
    if (error) return telaPerfil(session, traduzErro(error.message), true);
    if (escalaAtual) {
      escalaAtual = { ...escalaAtual, nome: novoNome };
      await salvarEscala(session.user.id, escalaAtual);
    }
    telaPerfil(session, 'Nome atualizado. A sidebar já mostra o novo.');
  });
  document.getElementById('form-senha-perfil')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!supabase) return;
    const campo = (e.target as HTMLFormElement).elements.namedItem('senha') as HTMLInputElement;
    if (campo.value.length < 6) return telaPerfil(session, 'A senha precisa ter pelo menos 6 caracteres.', true);
    const btn = document.getElementById('btn-senha-perfil') as HTMLButtonElement;
    btn.disabled = true;
    btn.textContent = 'Salvando…';
    const { error } = await supabase.auth.updateUser({ password: campo.value });
    if (error) return telaPerfil(session, traduzErro(error.message), true);
    telaPerfil(session, 'Senha nova salva. Use ela no próximo acesso.');
  });
}

// ---------- exportar folgas (.ics) ----------

async function exportarFolgas(session: Session) {
  if (!escalaAtual) return;
  const escala = escalaAtual;
  await carregarMarcacoes(session.user.id);
  const inicio = hoje();
  const fim = somarDias(inicio, 183); // próximos ~6 meses
  const carimbo = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  const dataICS = (d: Date) => isoDe(d).replace(/-/g, '');
  const eventos: string[] = [];
  const evento = (uid: string, de: Date, ateExclusivo: Date, titulo: string, descricao: string) => {
    eventos.push([
      'BEGIN:VEVENT',
      `UID:${uid}@escala-facil`,
      `DTSTAMP:${carimbo}`,
      `DTSTART;VALUE=DATE:${dataICS(de)}`,
      `DTEND;VALUE=DATE:${dataICS(ateExclusivo)}`,
      `SUMMARY:${titulo}`,
      `DESCRIPTION:${descricao}`,
      'END:VEVENT',
    ].join('\r\n'));
  };
  // Faixas de folga do ciclo
  let cursor = inicio;
  while (cursor <= fim) {
    if (!infoDoDia(escala, cursor).trabalhando) {
      const comeco = cursor;
      while (cursor <= fim && !infoDoDia(escala, cursor).trabalhando) cursor = somarDias(cursor, 1);
      evento(`folga-${isoDe(comeco)}`, comeco, cursor,
        'Folga ☀️ — Escala Fácil', 'Dia de folga calculado pelo Escala Fácil.');
    } else {
      cursor = somarDias(cursor, 1);
    }
  }
  // Bancos de horas marcados no período
  marcacoes
    .filter((m) => m.tipo === 'banco_horas' && m.data >= isoDe(inicio) && m.data <= isoDe(fim))
    .forEach((m) => {
      const dia = new Date(`${m.data}T12:00:00`);
      evento(`banco-${m.id}`, dia, somarDias(dia, 1),
        'Banco de horas ⏱️ — Escala Fácil',
        (m.titulo || 'Banco de horas').replace(/[\r\n,;]/g, ' '));
    });
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Escala Facil//Folgas//PT-BR',
    'CALSCALE:GREGORIAN',
    'X-WR-CALNAME:Folgas — Escala Fácil',
    ...eventos,
    'END:VCALENDAR',
  ].join('\r\n');
  const arquivo = new File([ics], 'folgas-escala-facil.ics', { type: 'text/calendar' });
  try {
    if (navigator.canShare?.({ files: [arquivo] })) {
      await navigator.share({ files: [arquivo], title: 'Folgas — Escala Fácil' });
      return;
    }
    throw new Error('sem compartilhamento de arquivo');
  } catch (erro) {
    if (erro instanceof DOMException && erro.name === 'AbortError') return;
    const url = URL.createObjectURL(arquivo);
    const link = document.createElement('a');
    link.href = url;
    link.download = arquivo.name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  }
}

interface Marcacao {
  id: string;
  data: string;
  tipo: 'banco_horas' | 'evento';
  titulo: string;
  observacao: string;
  minutos_banco?: number | null;
  origem?: string;
}

let marcacoes: Marcacao[] = [];
let marcacoesIndisponivel = false;

async function carregarMarcacoes(userId: string) {
  marcacoes = [];
  marcacoesIndisponivel = false;
  if (!supabase) return;
  const buscar = (colunas: string) => supabase!
    .from('marcacoes')
    .select(colunas)
    .eq('user_id', userId)
    .order('data');
  let { data, error } = await buscar('id, data, tipo, titulo, observacao, minutos_banco, origem');
  if (error && /minutos_banco|origem|column/i.test(error.message)) {
    // Migração do saldo ainda não rodada: lê do jeito antigo.
    ({ data, error } = await buscar('id, data, tipo, titulo, observacao'));
  }
  if (error) { marcacoesIndisponivel = true; return; }
  marcacoes = (data ?? []) as unknown as Marcacao[];
}

function telaResultado(session: Session, escala: Escala) {
  escalaAtual = escala;
  atualizarMenu(session, 'escala');
  const modelo = modeloPorId(escala.modelo);
  const info = infoDoDia(escala, hoje());
  const tot = totais(modelo);
  const folgas = proximasFolgas(escala);
  const nomeExibido = nomeDaSessao(session, escala) || escala.nome;
  const primeiroNome = nomeExibido.split(' ')[0];
  const diasFolga = diasAteFolga(escala);
  const folgaHoje = !info.trabalhando;
  const folgaChegando = info.trabalhando && diasFolga <= 2;

  const statusHoje = info.trabalhando
    ? `Hoje é dia de <em>trabalho</em>.`
    : `Hoje é dia de <em>folga</em>. Aproveita! 🌴`;
  // Contagem da folga (v24): com turno conhecido, o cartão substitui o
  // selo; sem turno, o selo fica e o cartão vira convite de 1 toque.
  const turnoContagem = turnoEfetivo(turmaAtual, session.user.id);
  const seloFolga = turnoContagem
    ? ''
    : folgaHoje
    ? `<div class="selo-folga hoje-folga" role="status"><span class="selo-sol">${SOL}</span>
         <span><strong>É hoje: dia de folga!</strong><small>Sol, descanso e zero despertador. Aproveita, ${esc(primeiroNome)}.</small></span>
         <span class="confetes" aria-hidden="true">${'<i></i>'.repeat(14)}</span></div>`
    : folgaChegando
      ? `<div class="selo-folga chegando" role="status"><span class="selo-sol">${SOL}</span>
           <span><strong>Sua folga está chegando ${diasFolga === 1 ? '— é amanhã!' : '— faltam só 2 dias!'}</strong>
           <small>Já pode ir planejando o descanso: ${formatarDia(folgas[0].inicio)}${folgas[0].dias > 1 ? ` a ${formatarDia(folgas[0].fim)}` : ''}.</small></span></div>`
      : '';
  const detalheHoje = info.trabalhando
    ? `${info.blocoRotulo} · dia ${info.diaNoTrecho} de ${info.totalTrecho} · próxima folga ${
        diasAteFolga(escala) === 1 ? 'amanhã' : `em ${diasAteFolga(escala)} dias`
      } (${formatarDia(folgas[0].inicio)})`
    : `${info.blocoRotulo} · dia ${info.diaNoTrecho} de ${info.totalTrecho} de folga · volta ao trabalho ${
        diasAteTrabalho(escala) === 1 ? 'amanhã' : `em ${diasAteTrabalho(escala)} dias`
      }`;
  const pctCiclo = Math.round((info.posicaoCiclo / info.cicloTotal) * 100);
  const pctTrecho = Math.round((info.diaNoTrecho / info.totalTrecho) * 100);

  app.innerHTML = `${cabecalho(botaoSair())}
  <main class="resultado">
    <section class="hero-resultado ${folgaHoje ? 'dia-de-folga' : ''}">
      <p class="eyebrow"><span class="dot"></span> ${esc(modelo.nome)} · ${esc(formatarCompleto(hoje()))}</p>
      <h1>Olá, ${esc(primeiroNome)},<br />bem-vindo ao <em>Escala Fácil</em></h1>
      <p class="status-hoje">${statusHoje}</p>
      <p class="sub">${esc(detalheHoje)}</p>
      ${seloFolga}
      <div id="contagem-folga"></div>
      <div class="stats">
        <div class="stat"><span class="stat-num">${info.posicaoCiclo}<small>/${info.cicloTotal}</small></span><span class="stat-rotulo">dia do ciclo</span>
          <div class="barra"><span style="width:${pctCiclo}%"></span></div></div>
        <div class="stat"><span class="stat-num">${info.diaNoTrecho}<small>/${info.totalTrecho}</small></span><span class="stat-rotulo">${info.trabalhando ? 'dia de trabalho' : 'dia de folga'} do bloco</span>
          <div class="barra"><span style="width:${pctTrecho}%"></span></div></div>
        <div class="stat"><span class="stat-num">${tot.trabalho}<small>/${tot.folga}</small></span><span class="stat-rotulo">trabalho / folga por ciclo</span></div>
        <div class="stat"><span class="stat-num">${formatarDia(folgas[0].inicio)}</span><span class="stat-rotulo">próxima folga${folgas[0].dias > 1 ? ` (${folgas[0].dias} dias)` : ''} · ${
          folgas[0].emDias <= 0 ? 'é hoje! 🌴' : folgas[0].emDias === 1 ? 'é amanhã' : `faltam ${folgas[0].emDias} dias`
        }</span></div>
      </div>
    </section>

    <section class="secao">
      <p class="kicker">Calendário</p>
      <div class="cal-topo">
        <h2 id="cal-titulo"></h2>
        <div class="cal-nav">
          <button class="btn btn-ghost pequeno" id="mes-anterior" aria-label="Mês anterior">←</button>
          <button class="btn btn-ghost pequeno" id="mes-hoje">Hoje</button>
          <button class="btn btn-ghost pequeno" id="mes-proximo" aria-label="Próximo mês">→</button>
        </div>
      </div>
      <div class="legenda">
        <span><i class="amostra trabalho"></i> trabalho</span>
        <span><i class="amostra folga"></i> folga ☀️</span>
        <span><i class="amostra hoje-amostra"></i> hoje</span>
        <span><i class="amostra marcacao-amostra"></i> marcação</span>
        <span><i class="amostra feriado-amostra">🎄</i> feriado</span>
      </div>
      <div id="tempo-hoje"></div>
      <div class="calendario" id="calendario"></div>
      <p class="detalhe-dia" id="detalhe-dia"></p>
      <p class="muted cal-dica">Toque num dia para ver detalhes e marcar banco de horas ou um evento.</p>
    </section>

    <section class="secao">
      <p class="kicker">Próximas folgas</p>
      <h2>Quando você descansa</h2>
      <ul class="folgas">
        ${folgas
          .map(
            (f) => `<li data-inicio="${isoDe(f.inicio)}" data-fim="${isoDe(f.fim)}">
              <span class="folga-data">${formatarDia(f.inicio)}${f.dias > 1 ? ` → ${formatarDia(f.fim)}` : ''}</span>
              <span class="folga-info">${f.dias} ${f.dias === 1 ? 'dia' : 'dias'} · ${
                f.emDias <= 0 ? 'agora' : f.emDias === 1 ? 'amanhã' : `em ${f.emDias} dias`
              }</span>
              <span class="folga-tempo"></span>
            </li>`,
          )
          .join('')}
      </ul>
      <div class="acoes fim">
        <button class="btn btn-ghost" id="editar">Editar minha escala</button>
        <button type="button" class="btn btn-ghost" id="compartilhar-folga">Compartilhar minha folga</button>
        <button type="button" class="btn btn-ghost btn-instalar-largo" data-instalar-app>Instalar aplicativo</button>
      </div>
    </section>

    <footer>
      <span>Projeto elaborado por Geovane Santos ☕</span>
      <span>${esc(modelo.nome)} · ciclo de ${info.cicloTotal} dias</span>
    </footer>
  </main>`;

  ligarSair();
  ligarContagem({
    userId: session.user.id,
    escala,
    turmaServidor: turmaAtual,
    datasBanco: () =>
      new Set(marcacoes.filter((m) => m.tipo === 'banco_horas').map((m) => m.data)),
    aoEscolherTurno: (turno: Turno) => {
      salvarTurnoLocal(session.user.id, turno);
      const gravarTurma = async () => {
        // Adm escolhe só para a contagem; quem não tem turma grava como
        // turma de verdade (entra no mapa) se a migração v24 já rodou.
        // Sem a migração, a escolha fica neste aparelho e nada quebra.
        if (supabase && !['A', 'B', 'C', 'ADM'].includes(turmaAtual ?? '')) {
          const { error } = await consultar(
            (signal) => supabase!.rpc('definir_minha_turma', { p_turma: turno }).retry(false).abortSignal(signal),
            6_000,
            'definir_minha_turma',
          );
          if (!error) turmaAtual = turno;
        }
        telaResultado(session, escala);
      };
      void gravarTurma();
    },
    aoCelebrar: (dados) => { void notificarFolgaChegou(dados); },
  });
  agendarConviteInstalacao();
  document.getElementById('editar')?.addEventListener('click', () => telaWizard(session, escala));
  document.getElementById('compartilhar-folga')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget as HTMLButtonElement;
    const quando = folgas[0].emDias <= 0
      ? 'hoje'
      : folgas[0].emDias === 1
        ? 'amanhã'
        : `em ${folgas[0].emDias} dias (${formatarDia(folgas[0].inicio)})`;
    const texto = `Minha próxima folga é ${quando} 🌴 Calculado no Escala Fácil:`;
    const url = 'https://escala-facil-seven.vercel.app/';
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Escala Fácil', text: texto, url });
        return;
      }
      throw new Error('sem compartilhamento nativo');
    } catch (erro) {
      if (erro instanceof DOMException && erro.name === 'AbortError') return; // usuário cancelou
      try {
        await navigator.clipboard.writeText(`${texto} ${url}`);
        const original = btn.textContent;
        btn.textContent = 'Copiado! Cola onde quiser ✓';
        setTimeout(() => { btn.textContent = original; }, 2600);
      } catch { /* sem clipboard: nada a fazer, sem quebrar a tela */ }
    }
  });

  // calendário
  let cursor = new Date(hoje().getFullYear(), hoje().getMonth(), 1);
  const calEl = document.getElementById('calendario') as HTMLDivElement;
  const tituloEl = document.getElementById('cal-titulo') as HTMLHeadingElement;
  const detalheEl = document.getElementById('detalhe-dia') as HTMLParagraphElement;
  const diasSemana = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

  const mostrarDetalhe = (data: Date) => {
    const i = infoDoDia(escala, data);
    const feriado = feriadoNaData(data);
    detalheEl.innerHTML = `<strong>${esc(formatarCompleto(data))}</strong> — ${
      i.trabalhando ? 'trabalho' : 'folga'
    }${feriado ? ` · ${feriado.icone} ${esc(feriado.nome)}` : ''} · ${esc(i.blocoRotulo)} · dia ${i.diaNoTrecho} de ${i.totalTrecho} · posição ${i.posicaoCiclo}/${i.cicloTotal} do ciclo`;
  };

  const desenhar = () => {
    tituloEl.textContent = formatarMes(cursor);
    const ano = cursor.getFullYear();
    const mes = cursor.getMonth();
    const primeiro = new Date(ano, mes, 1);
    const diasNoMes = new Date(ano, mes + 1, 0).getDate();
    const hojeData = hoje();

    let html = diasSemana.map((d) => `<span class="cal-semana">${d}</span>`).join('');
    for (let i = 0; i < primeiro.getDay(); i++) html += '<span class="cal-vazio"></span>';
    for (let dia = 1; dia <= diasNoMes; dia++) {
      const data = new Date(ano, mes, dia);
      const i = infoDoDia(escala, data);
      const ehHoje = data.getTime() === hojeData.getTime();
      const temMarcacao = marcacoes.some((m) => m.data === isoDe(data));
      const feriado = feriadoNaData(data);
      html += `<button type="button" class="cal-dia ${i.trabalhando ? 'trabalho' : 'folga'} ${ehHoje ? 'hoje' : ''}${feriado ? ' feriado' : ''}"
        data-dia="${dia}" data-iso="${isoDe(data)}"${feriado ? ` data-feriado="${feriado.id}" title="${esc(feriado.nome)}"` : ''} aria-label="${dia} — ${i.trabalhando ? 'trabalho' : 'folga'}${feriado ? `, feriado: ${esc(feriado.nome)}` : ''}${temMarcacao ? ', com marcação' : ''}"><span class="cal-num">${dia}</span>${feriado ? `<span class="cal-feriado" aria-hidden="true">${feriado.icone}</span>` : i.trabalhando ? '' : '<span class="cal-sol" aria-hidden="true">☀️</span>'}${temMarcacao ? '<span class="cal-marcacao" aria-hidden="true"></span>' : ''}<span class="cal-tempo" aria-hidden="true"></span></button>`;
    }
    calEl.innerHTML = html;
    aplicarTempoNoCalendario(); // v34: mini previsão nos dias alcançados
    calEl.querySelectorAll<HTMLButtonElement>('.cal-dia').forEach((b) =>
      b.addEventListener('click', () => {
        calEl.querySelectorAll('.cal-dia.selecionado').forEach((x) => x.classList.remove('selecionado'));
        b.classList.add('selecionado');
        const dataClicada = new Date(ano, mes, Number(b.dataset.dia));
        mostrarDetalhe(dataClicada);
        const feriado = feriadoNaData(dataClicada);
        if (feriado) {
          const temBanco = marcacoes.some(
            (m) => m.data === isoDe(dataClicada) && m.tipo === 'banco_horas',
          );
          abrirModalFeriado(feriado, infoDoDia(escala, dataClicada), temBanco, () =>
            abrirCartaoDia(session, escala, dataClicada, () => desenhar()),
          );
        } else {
          abrirCartaoDia(session, escala, dataClicada, () => desenhar());
        }
      }),
    );
  };

  document.getElementById('mes-anterior')?.addEventListener('click', () => {
    cursor = new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1);
    desenhar();
  });
  document.getElementById('mes-proximo')?.addEventListener('click', () => {
    cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1);
    desenhar();
  });
  document.getElementById('mes-hoje')?.addEventListener('click', () => {
    cursor = new Date(hoje().getFullYear(), hoje().getMonth(), 1);
    desenhar();
    mostrarDetalhe(hoje());
  });

  desenhar();
  mostrarDetalhe(hoje());
  void carregarMarcacoes(session.user.id).then(() => desenhar());
  // Previsão do tempo (v34): cartão sempre visível, com localização.
  void iniciarTempo(isoDe(hoje()), info.trabalhando);

  // Feriado na semana (v26): aviso no sininho uma vez por feriado,
  // dizendo se cai em trabalho ou folga, para a pessoa se programar.
  for (const feriado of feriadosNosProximosDias()) {
    const infoFeriado = infoDoDia(escala, feriado.data);
    const diaSemana = feriado.data.toLocaleDateString('pt-BR', { weekday: 'long' });
    const quando = feriado.iso === isoDe(hoje())
      ? 'hoje'
      : `${diaSemana}, ${formatarDia(feriado.data)}`;
    void notificarFeriadoSemana({
      titulo: `${feriado.icone} Feriado chegando: ${feriado.nome}`,
      corpo: `${quando.charAt(0).toUpperCase() + quando.slice(1)} — na sua escala cai em ${
        infoFeriado.trabalhando ? 'dia de trabalho' : 'sua folga ☀️'
      }. Toque no dia ${feriado.data.getDate()} do calendário para ver os detalhes e se programar.`,
      dataIso: feriado.iso,
    });
  }
}

function abrirCartaoDia(session: Session, escala: Escala, data: Date, aoMudar: () => void) {
  document.querySelector('.folha-fundo')?.remove();
  const info = infoDoDia(escala, data);
  const iso = isoDe(data);
  const doDia = marcacoes.filter((m) => m.data === iso);
  let editando: Marcacao | null = null;

  const fundo = document.createElement('div');
  fundo.className = 'folha-fundo';
  fundo.innerHTML = `<div class="folha" role="dialog" aria-modal="true" aria-label="Detalhes do dia">
    <span class="folha-alca" aria-hidden="true"></span>
    <button class="folha-fechar" aria-label="Fechar">✕</button>
    <p class="kicker">${info.trabalhando ? 'Dia de trabalho' : 'Dia de folga ☀️'}</p>
    <h2 class="folha-titulo">${esc(formatarCompleto(data))}</h2>
    <p class="muted">${esc(info.blocoRotulo)} · dia ${info.diaNoTrecho} de ${info.totalTrecho} ·
      posição ${info.posicaoCiclo}/${info.cicloTotal} do ciclo</p>
    ${cartaoTempoDoDia(iso, info.trabalhando)}
    <div class="folha-marcacoes"></div>
    <form class="folha-form" novalidate>
      <p class="folha-form-titulo">Marcar neste dia</p>
      <div class="folha-tipos" role="radiogroup" aria-label="Tipo de marcação">
        <label class="folha-tipo"><input type="radio" name="tipo" value="banco_horas" checked /> ⏱️ Banco de horas</label>
        <label class="folha-tipo"><input type="radio" name="tipo" value="evento" /> 📌 Evento</label>
      </div>
      <label data-campo-horas-banco>Horas do banco <span class="muted">(opcional — vazio = dia inteiro)</span>
        <input type="text" name="horas_banco" inputmode="decimal" autocomplete="off"
          placeholder="Ex.: 3h40 para meio período" />
      </label>
      <p class="banco-form-previa" data-previa-banco hidden></p>
      <label>Título
        <input type="text" name="titulo" maxlength="80" placeholder="Ex.: folga de banco de horas" />
      </label>
      <label>Observação <span class="muted">(opcional)</span>
        <input type="text" name="observacao" maxlength="160" placeholder="Ex.: combinado com o supervisor" />
      </label>
      <p class="folha-erro" role="alert" hidden></p>
      <div class="acoes folha-acoes">
        <button type="button" class="btn btn-ghost" data-acao="cancelar-edicao" hidden>Cancelar edição</button>
        <button type="submit" class="btn btn-dark" data-acao="salvar">Salvar marcação</button>
      </div>
    </form>
  </div>`;
  document.body.appendChild(fundo);
  requestAnimationFrame(() => fundo.classList.add('aberta'));

  const fechar = () => {
    fundo.classList.remove('aberta');
    setTimeout(() => fundo.remove(), 220);
  };
  fundo.addEventListener('click', (e) => { if (e.target === fundo) fechar(); });
  fundo.querySelector('.folha-fechar')?.addEventListener('click', fechar);

  const listaEl = fundo.querySelector('.folha-marcacoes') as HTMLDivElement;
  const form = fundo.querySelector('.folha-form') as HTMLFormElement;
  const erroEl = fundo.querySelector('.folha-erro') as HTMLParagraphElement;
  const btnSalvar = fundo.querySelector('[data-acao="salvar"]') as HTMLButtonElement;
  const btnCancelar = fundo.querySelector('[data-acao="cancelar-edicao"]') as HTMLButtonElement;
  const campoTitulo = form.elements.namedItem('titulo') as HTMLInputElement;
  const campoObs = form.elements.namedItem('observacao') as HTMLInputElement;
  const campoHorasBanco = form.elements.namedItem('horas_banco') as HTMLInputElement;
  const rotuloHorasBanco = fundo.querySelector('[data-campo-horas-banco]') as HTMLLabelElement;
  const previaBanco = fundo.querySelector('[data-previa-banco]') as HTMLParagraphElement;

  const tipoEscolhido = () =>
    (form.querySelector('input[name="tipo"]:checked') as HTMLInputElement).value as Marcacao['tipo'];
  const atualizarPreviaBanco = () => {
    const ehBanco = tipoEscolhido() === 'banco_horas';
    rotuloHorasBanco.hidden = !ehBanco;
    const banco = estadoBanco();
    if (!ehBanco || banco.disponivel !== true) { previaBanco.hidden = true; return; }
    const digitado = campoHorasBanco.value.trim();
    const minutos = digitado ? lerHoras(digitado) : banco.minutosPorDia;
    if (minutos === null || minutos <= 0) { previaBanco.hidden = true; return; }
    // Editando um banco que já consumiu: o saldo atual já está sem ele.
    const jaConsumido = editando?.tipo === 'banco_horas'
      ? (editando.minutos_banco ?? banco.minutosPorDia) : 0;
    const fica = banco.saldoMinutos + jaConsumido - minutos;
    previaBanco.hidden = false;
    previaBanco.innerHTML = `Consome <strong>${esc(formatarMinutos(minutos))}</strong> do saldo
      (atual ${esc(formatarMinutos(banco.saldoMinutos))}) · fica <strong>${esc(formatarMinutos(fica))}</strong>${
      fica < 0 ? ' · <span class="banco-form-negativo">negativo (só aviso, não bloqueia)</span>' : ''}`;
  };
  form.querySelectorAll<HTMLInputElement>('input[name="tipo"]').forEach((radio) =>
    radio.addEventListener('change', atualizarPreviaBanco));
  campoHorasBanco.addEventListener('input', atualizarPreviaBanco);
  atualizarPreviaBanco();

  const mostrarErro = (msg: string) => { erroEl.textContent = msg; erroEl.hidden = !msg; };

  const desenharLista = () => {
    const atuais = marcacoes.filter((m) => m.data === iso);
    listaEl.innerHTML = marcacoesIndisponivel
      ? '<p class="alerta">As marcações ainda estão sendo ativadas. Tente de novo mais tarde.</p>'
      : atuais.length
        ? atuais.map((m) => `<div class="marcacao-item">
            <span class="marcacao-icone">${m.tipo === 'banco_horas' ? '⏱️' : '📌'}</span>
            <span class="marcacao-texto"><strong>${esc(m.titulo)}</strong>
            <small>${m.tipo === 'banco_horas'
              ? `Banco de horas · ${m.minutos_banco ? esc(formatarMinutos(m.minutos_banco)) : 'dia inteiro'}${m.origem === 'admin' ? ' · agendado pela gestão' : ''}`
              : 'Evento'}${m.observacao ? ` · ${esc(m.observacao)}` : ''}</small></span>
            <button type="button" class="link" data-editar="${m.id}">editar</button>
            <button type="button" class="link" data-excluir="${m.id}">excluir</button>
          </div>`).join('')
        : '<p class="muted">Nenhuma marcação neste dia ainda.</p>';
    listaEl.querySelectorAll<HTMLButtonElement>('[data-editar]').forEach((b) =>
      b.addEventListener('click', () => {
        editando = marcacoes.find((m) => m.id === b.dataset.editar) ?? null;
        if (!editando) return;
        (form.querySelector(`input[name="tipo"][value="${editando.tipo}"]`) as HTMLInputElement).checked = true;
        campoTitulo.value = editando.titulo;
        campoObs.value = editando.observacao;
        campoHorasBanco.value = editando.minutos_banco
          ? formatarMinutos(editando.minutos_banco).replace(' ', '') : '';
        atualizarPreviaBanco();
        btnSalvar.textContent = 'Salvar alterações';
        btnCancelar.hidden = false;
        campoTitulo.focus();
      }));
    listaEl.querySelectorAll<HTMLButtonElement>('[data-excluir]').forEach((b) =>
      b.addEventListener('click', async () => {
        if (!supabase) return;
        const { error } = await supabase.from('marcacoes').delete().eq('id', b.dataset.excluir as string);
        if (error) { if (ehErroDeRede(error)) mostrarDesconectado(); return mostrarErro(mensagemAmigavel(error, 'Não consegui excluir. Tente de novo.')); }
        marcacoes = marcacoes.filter((m) => m.id !== b.dataset.excluir);
        void carregarBanco(); // estorno do consumo, se era banco
        desenharLista();
        aoMudar();
      }));
  };
  desenharLista();

  btnCancelar.addEventListener('click', () => {
    editando = null;
    form.reset();
    atualizarPreviaBanco();
    btnSalvar.textContent = 'Salvar marcação';
    btnCancelar.hidden = true;
    mostrarErro('');
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!supabase) return;
    if (marcacoesIndisponivel) return mostrarErro('As marcações ainda estão sendo ativadas. Tente de novo mais tarde.');
    const tipo = tipoEscolhido();
    const titulo = campoTitulo.value.trim() || (tipo === 'banco_horas' ? 'Banco de horas' : 'Evento');
    const observacao = campoObs.value.trim();
    let minutosBanco: number | null = null;
    if (tipo === 'banco_horas' && campoHorasBanco.value.trim()) {
      minutosBanco = lerHoras(campoHorasBanco.value);
      if (minutosBanco === null || minutosBanco <= 0 || minutosBanco > 1440) {
        return mostrarErro('Horas do banco inválidas. Use algo como 3h40, ou deixe vazio para o dia inteiro.');
      }
    } else if (tipo === 'banco_horas' && editando?.minutos_banco) {
      // Limpou o campo editando um banco parcial: volta a dia inteiro
      // (explícito, para o trigger ajustar a diferença).
      minutosBanco = estadoBanco().minutosPorDia;
    }
    btnSalvar.disabled = true;
    btnSalvar.textContent = 'Salvando…';
    const semColunaNova = (msg: string) => /minutos_banco|column/i.test(msg);
    if (editando) {
      let { error } = await supabase.from('marcacoes')
        .update({ tipo, titulo, observacao, minutos_banco: minutosBanco }).eq('id', editando.id);
      if (error && semColunaNova(error.message)) {
        ({ error } = await supabase.from('marcacoes')
          .update({ tipo, titulo, observacao }).eq('id', editando.id));
      }
      btnSalvar.disabled = false;
      if (error) { btnSalvar.textContent = 'Salvar alterações'; if (ehErroDeRede(error)) mostrarDesconectado(); return mostrarErro(mensagemAmigavel(error, 'Não consegui salvar. Tente de novo.')); }
      Object.assign(editando, { tipo, titulo, observacao, minutos_banco: minutosBanco });
      btnCancelar.click();
    } else {
      let { data: nova, error } = await supabase.from('marcacoes')
        .insert({ user_id: session.user.id, data: iso, tipo, titulo, observacao, minutos_banco: minutosBanco })
        .select('id, data, tipo, titulo, observacao, minutos_banco, origem').single();
      if (error && semColunaNova(error.message)) {
        ({ data: nova, error } = await supabase.from('marcacoes')
          .insert({ user_id: session.user.id, data: iso, tipo, titulo, observacao })
          .select('id, data, tipo, titulo, observacao').single());
      }
      btnSalvar.disabled = false;
      btnSalvar.textContent = 'Salvar marcação';
      if (error || !nova) { if (error && ehErroDeRede(error)) mostrarDesconectado(); return mostrarErro(error ? mensagemAmigavel(error, 'Não consegui salvar. Tente de novo.') : 'Não consegui salvar. Tente de novo.'); }
      marcacoes.push(nova as unknown as Marcacao);
      form.reset();
      atualizarPreviaBanco();
    }
    void carregarBanco(); // consumo/ajuste do saldo, se era banco
    mostrarErro('');
    desenharLista();
    aoMudar();
  });
}


// ---------- Diagnóstico (#diagnostico) ----------
//
// Página simples de depuração: mede, um por vez, os tempos de
// (1) proxy same-origin -> eh_admin, (2) chamada direta -> planos e
// (3) auth health. Serve para separar "navegador->Supabase pendura" de
// "banco lento" sem precisar abrir o painel. Não mostra nenhum dado
// sensível: só tempos, status HTTP e a mensagem de erro, se houver.

async function telaDiagnostico() {
  const linhas: Array<{ nome: string; detalhe: string }> = [
    { nome: 'Proxy → eh_admin', detalhe: 'aguardando…' },
    { nome: 'Direto → planos', detalhe: 'aguardando…' },
    { nome: 'Auth health', detalhe: 'aguardando…' },
  ];
  const desenhar = (rodando: boolean) => {
    app.innerHTML = `${cabecalho()}
    <main class="admin">
      <section class="admin-hero">
        <p class="eyebrow"><span class="dot"></span> diagnóstico</p>
        <h1>Tempos de <em>conexão</em>.</h1>
        <p class="sub">Três medições, uma por vez, com teto de 8s cada.
        Se o proxy responde rápido e o direto pendura, o problema é o
        caminho navegador → Supabase, não o banco.</p>
      </section>
      <section class="cartao">
        ${linhas.map((l) => `<p style="display:flex;justify-content:space-between;gap:16px;padding:12px 0;border-bottom:1px solid var(--line)">
          <strong>${esc(l.nome)}</strong><span class="muted" style="text-align:right">${esc(l.detalhe)}</span></p>`).join('')}
        <div class="acoes" style="margin-top:20px">
          <a class="btn btn-ghost" href="${location.pathname}">← Voltar</a>
          <button class="btn btn-dark" id="diag-rodar" ${rodando ? 'disabled' : ''}>${rodando ? 'Medindo…' : 'Rodar de novo'}</button>
        </div>
      </section>
    </main>${rodape()}`;
    document.getElementById('diag-rodar')?.addEventListener('click', () => { void telaDiagnostico(); });
  };
  desenhar(true);

  const medir = async (i: number, fn: () => Promise<string>) => {
    linhas[i].detalhe = 'medindo…';
    desenhar(true);
    const inicio = performance.now();
    try {
      const resultado = await fn();
      linhas[i].detalhe = `${Math.round(performance.now() - inicio)}ms · ${resultado}`;
    } catch (e) {
      linhas[i].detalhe = `${Math.round(performance.now() - inicio)}ms · erro: ${e instanceof Error ? e.message : 'falha'}`;
    }
    desenhar(true);
  };

  const token = tokenSalvo();
  await medir(0, async () => {
    const r = await restViaProxy<boolean>('rpc/eh_admin', token, 8_000, 'diag: proxy eh_admin', {});
    if (r.error) return `HTTP ${r.status ?? '—'} · ${r.error.code ?? ''} ${r.error.message}`.trim();
    return `HTTP ${r.status ?? 200} · eh_admin=${String(r.data)}`;
  });
  await medir(1, async () => {
    const r = await restDireto<unknown[]>(
      { baseUrl: supabaseUrl, anonKey: supabaseAnonKey },
      'planos?select=id&limit=1', token, 8_000, 'diag: direto planos',
    );
    if (r.error) return `HTTP ${r.status ?? '—'} · ${r.error.code ?? ''} ${r.error.message}`.trim();
    return `HTTP ${r.status ?? 200} · ${Array.isArray(r.data) ? `${r.data.length} linha(s)` : 'ok'}`;
  });
  await medir(2, async () => {
    const controle = new AbortController();
    const relogio = setTimeout(() => controle.abort(), 8_000);
    try {
      const resp = await fetch(`${supabaseUrl}/auth/v1/health`, {
        headers: { apikey: supabaseAnonKey },
        signal: controle.signal,
      });
      return `HTTP ${resp.status}`;
    } finally {
      clearTimeout(relogio);
    }
  });
  desenhar(false);
}

// ---------- Boot ----------

async function iniciar() {
  if (location.hash === '#diagnostico') return telaDiagnostico();
  if (!configurado || !supabase) return telaSemConfig();
  telaCarregando();

  let sessaoEmTratamento = '';
  let ultimaChaveTratada = '';
  const tratarSessao = async (session: Session | null) => {
    const chave = `${session?.user.id ?? 'anon'}:${location.hash}`;
    // SIGNED_IN repetido (foco/visibilidade/recuperação de sessão) com o
    // mesmo usuário e mesma tela não deve reabrir o painel e resetar o
    // skeleton/prazo — era um caminho para o "abrindo…" aparentemente
    // infinito. Só reprocessa se usuário ou hash mudarem.
    if (chave === sessaoEmTratamento || (session && chave === ultimaChaveTratada)) {
      console.info('[escala] tratarSessao duplicado ignorado:', chave);
      return;
    }
    sessaoEmTratamento = chave;
    try {
      await tratarSessaoInterno(session);
      ultimaChaveTratada = session ? chave : '';
    } finally {
      if (sessaoEmTratamento === chave) sessaoEmTratamento = '';
    }
  };

  const tratarSessaoInterno = async (session: Session | null) => {
    sessaoAtual = session;
    if (!session) {
      souAdmin = false;
      escalaAtual = null;
      turmaAtual = null;
      pararNotificacoes();
      pararBanco();
      definirContextoMenu(null);
      return telaAuth();
    }
    // Sininho primeiro; depois o aviso de novidades da versão (v32),
    // uma vez por usuário — já sabendo o que o servidor tem.
    void iniciarNotificacoes(session).then(() => notificarNovidadesApp());
    iniciarBanco(session);
    await buscarMinhaTurma();
    souAdmin = emailEhAdmin(session.user.email) || (await verificarAdmin(session));
    void carregarTempo(); // pré-carrega o clima já logado
    const resultado = await buscarEscala(session.user.id);
    escalaAtual = resultado.tipo === 'ok' ? resultado.escala : null;
    if (location.hash === '#admin') return abrirAdmin(session);
    if (location.hash === '#comunidade') return abrirComunidade(session);
    if (resultado.tipo === 'ok') telaResultado(session, resultado.escala);
    else if (resultado.tipo === 'sem') telaOnboarding(session);
    else telaErroEscala(session);
  };

  let recuperandoSenha = false;

  supabase.auth.onAuthStateChange((evento, session) => {
    if (evento === 'PASSWORD_RECOVERY' && session) {
      recuperandoSenha = true;
      telaNovaSenha(session);
      return;
    }
    if (recuperandoSenha) return;
    // Adia para fora do callback: consultar o Supabase aqui dentro pode
    // travar na trava interna de autenticação (a tela ficava "abrindo…"
    // para sempre). O setTimeout solta a trava antes das consultas.
    // INITIAL_SESSION: se o getSession do boot estourou os 6s e
    // caiu na tela de login, a sessão válida que chega depois
    // entra sozinha (a deduplicação evita reprocessar).
    if (evento === 'SIGNED_IN' || evento === 'SIGNED_OUT' || evento === 'INITIAL_SESSION') {
      setTimeout(() => { void tratarSessao(session); }, 0);
    }
  });

  // getSession com tempo limite DURO: com o Auth lento para acordar, ele
  // segurava o boot inteiro ("abrindo…" infinito). Estourou, segue sem
  // sessão — o onAuthStateChange entrega a sessão quando ela chegar.
  const sessaoBoot = await Promise.race([
    supabase.auth.getSession().then(({ data }) => data.session).catch(() => null),
    new Promise<null>((resolve) => setTimeout(() => {
      console.warn('[escala] getSession estourou 6s; seguindo sem sessão por enquanto');
      resolve(null);
    }, 6_000)),
  ]);
  if (!recuperandoSenha) await tratarSessao(sessaoBoot);
}

iniciarTema();
iniciarAberturaNatalina();
iniciarOffline(() => {
  // Internet voltou: recarrega dados da tela atual sem o usuário tocar.
  if (sessaoAtual) {
    void (async () => {
      await buscarMinhaTurma();
      void carregarBanco();
      if (location.hash === '#admin') return abrirAdmin(sessaoAtual!);
      const resultado = await buscarEscala(sessaoAtual!.user.id);
      if (resultado.tipo === 'ok') { escalaAtual = resultado.escala; telaResultado(sessaoAtual!, resultado.escala); }
    })();
  }
});
iniciarMenu();
observarModais();
iniciarConviteInstalacao();
void iniciar();

// Permite instalar o Escala Fácil na tela inicial do celular (PWA).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    // updateViaCache 'none': o navegador sempre confere se há sw.js novo,
    // sem ficar até 24h preso numa versão antiga do app.
    navigator.serviceWorker
      .register('/sw.js', { updateViaCache: 'none' })
      .then((registro) => registro.update())
      .catch(() => {
        /* sem service worker o site continua funcionando normalmente */
      });
    // Versão nova assumiu o controle: recarrega uma vez para sair do
    // bundle velho (a flag evita loop de recarregamento).
    const tinhaControlador = Boolean(navigator.serviceWorker.controller);
    let recarregou = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      // Primeira instalação não recarrega; só troca de versão.
      if (!tinhaControlador || recarregou || sessionStorage.getItem('escala-sw-recarregou')) return;
      recarregou = true;
      sessionStorage.setItem('escala-sw-recarregou', '1');
      location.reload();
    });
  });
}

