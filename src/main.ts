import './style.css';
import { supabase, configurado } from './supabase';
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
  type Escala,
} from './escala';
import type { Session } from '@supabase/supabase-js';

const app = document.getElementById('app') as HTMLDivElement;

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

const SOL = `<svg class="sol-icone" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="4.2" fill="currentColor"/><g stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 2.5v2.4M12 19.1v2.4M2.5 12h2.4M19.1 12h2.4M5 5l1.7 1.7M17.3 17.3L19 19M19 5l-1.7 1.7M6.7 17.3L5 19"/></g></svg>`;

function cabecalho(extra = ''): string {
  return `
  <header class="nav">
    <a class="brand" href="#"><span class="brand-mark">${SOL}</span> Escala <span>Fácil</span></a>
    ${extra}
  </header>`;
}

function rodape(): string {
  return `<footer class="rodape"><span>Projeto elaborado por Geovane Santos ☕</span><span>Escala Fácil · sua folga, planejada</span></footer>`;
}

function ilustracaoPraia(): string {
  return `
  <svg class="praia" viewBox="0 0 560 300" role="img" aria-label="Sol, mar e palmeira ilustrando um dia de folga">
    <defs>
      <linearGradient id="ceu" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#fdf3e3"/><stop offset="1" stop-color="#fbe3c8"/>
      </linearGradient>
      <linearGradient id="mar" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#7fc8bc"/><stop offset="1" stop-color="#14665a"/>
      </linearGradient>
    </defs>
    <rect width="560" height="300" rx="24" fill="url(#ceu)"/>
    <g class="praia-sol">
      <circle cx="428" cy="82" r="40" fill="#f2a65a"/>
      <circle cx="428" cy="82" r="54" fill="none" stroke="#f2a65a" stroke-opacity=".45" stroke-width="3" stroke-dasharray="4 10" stroke-linecap="round"/>
    </g>
    <path d="M0 196 Q 70 176 140 196 T 280 196 T 420 196 T 560 196 V300 H0 Z" fill="url(#mar)"/>
    <path class="onda onda-1" d="M-20 222 Q 50 206 120 222 T 260 222 T 400 222 T 540 222 T 680 222" fill="none" stroke="#ffffff" stroke-opacity=".55" stroke-width="4" stroke-linecap="round"/>
    <path class="onda onda-2" d="M-20 254 Q 50 238 120 254 T 260 254 T 400 254 T 540 254 T 680 254" fill="none" stroke="#ffffff" stroke-opacity=".35" stroke-width="4" stroke-linecap="round"/>
    <path d="M0 300 V272 Q 140 252 300 272 T 560 266 V300 Z" fill="#f3ddba"/>
    <g class="palmeira" stroke="#14665a" stroke-width="7" stroke-linecap="round" fill="none">
      <path d="M112 278 Q 104 210 128 158"/>
      <path d="M128 158 Q 92 128 52 138"/>
      <path d="M128 158 Q 116 118 78 104"/>
      <path d="M128 158 Q 146 116 188 108"/>
      <path d="M128 158 Q 166 140 202 156"/>
    </g>
    <circle cx="122" cy="166" r="8" fill="#8a5a33"/><circle cx="140" cy="168" r="7" fill="#8a5a33"/>
  </svg>`;
}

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
      ${ilustracaoPraia()}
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
    const escala = await buscarEscala(session.user.id);
    if (escala) telaResultado(session, escala);
    else telaOnboarding(session);
  });
}

function traduzErro(msg: string): string {
  const m = msg.toLowerCase();
  if (m.includes('invalid login credentials')) return 'E-mail ou senha incorretos. Confira e tente de novo.';
  if (m.includes('already registered')) return 'Esse e-mail já tem conta. Tente entrar.';
  if (m.includes('password')) return 'A senha precisa ter pelo menos 6 caracteres.';
  if (m.includes('email not confirmed')) return 'Confirme seu e-mail antes de entrar (olhe a caixa de entrada).';
  if (m.includes('rate limit')) return 'Muitas tentativas seguidas. Espere um minuto e tente de novo.';
  return `Algo deu errado: ${msg}`;
}

// ---------- Banco ----------

interface LinhaEscala {
  nome: string;
  modelo: string;
  etapa: number;
  data_inicio: string;
}

async function buscarEscala(userId: string): Promise<Escala | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('escalas')
    .select('nome, modelo, etapa, data_inicio')
    .eq('user_id', userId)
    .maybeSingle();
  if (error || !data) return null;
  const linha = data as LinhaEscala;
  return { nome: linha.nome, modelo: linha.modelo, etapa: linha.etapa, dataInicio: linha.data_inicio };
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
  return error ? error.message : null;
}

function nomeDaSessao(session: Session, escala?: Escala | null): string {
  const meta = session.user.user_metadata as Record<string, unknown> | undefined;
  const doMeta = typeof meta?.nome === 'string' ? meta.nome.trim() : '';
  return doMeta || escala?.nome?.trim() || '';
}

function telaOnboarding(session: Session) {
  const nome = nomeDaSessao(session);
  const primeiro = nome.split(' ')[0];
  app.innerHTML = `${cabecalho(botaoSair())}
  <main class="centro">
    <div class="cartao wizard onboarding">
      ${ilustracaoPraia()}
      <h1 class="onboarding-titulo">Olá${primeiro ? `, ${esc(primeiro)}` : ''},<br />bem-vindo ao <em>Escala Fácil</em></h1>
      <p class="sub">Aqui você gerencia sua escala sem esforço: a gente calcula seus dias
      de trabalho e de folga no ciclo inteiro e monta seu calendário dos próximos meses.</p>
      <ul class="onboarding-lista">
        <li><span>☀️</span> Saiba na hora se hoje é trabalho ou folga</li>
        <li><span>🌴</span> Veja suas próximas folgas e planeje o descanso</li>
        <li><span>📅</span> Calendário completo, salvo na sua conta</li>
      </ul>
      <p class="onboarding-frase">Se planeje para o que mais importa: <strong>sua folga.</strong></p>
      <button class="btn btn-dark largo" id="onboarding-comecar">Montar minha escala <span>→</span></button>
    </div>
  </main>
  ${rodape()}`;
  ligarSair();
  document.getElementById('onboarding-comecar')?.addEventListener('click', () => telaWizard(session, null));
}

// ---------- Wizard ----------

interface Rascunho {
  nome: string;
  modelo: string;
  etapa: number;
  dataInicio: string;
}

function telaWizard(session: Session, existente: Escala | null) {
  const nomeConhecido = nomeDaSessao(session, existente);
  const rascunho: Rascunho = existente
    ? { ...existente, nome: existente.nome || nomeConhecido }
    : { nome: nomeConhecido, modelo: 'ambev', etapa: 0, dataInicio: isoDe(hoje()) };
  // com nome vindo do cadastro/escala, o wizard tem 3 passos (sem pedir nome de novo)
  const pedirNome = !nomeConhecido;
  let passo = pedirNome ? 0 : 1;
  const totalPassos = 4;
  const numeroPasso = () => (pedirNome ? passo + 1 : passo);
  const totalExibido = pedirNome ? 4 : 3;

  const render = (erro = '') => {
    const modelo = modeloPorId(rascunho.modelo);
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
       </div>`,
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
      if (passo === 3 && !rascunho.dataInicio) return render('Escolha o dia em que a etapa começou.');
      if (passo < totalPassos - 1) {
        passo++;
        return render();
      }
      const btn = document.getElementById('avancar') as HTMLButtonElement;
      btn.disabled = true;
      btn.textContent = 'Salvando…';
      const escala: Escala = { ...rascunho, nome: rascunho.nome.trim() };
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

function resumoConferencia(r: Rascunho): string {
  if (!r.dataInicio) return '';
  const escala: Escala = { ...r, nome: r.nome.trim() || 'Você' };
  const info = infoDoDia(escala, hoje());
  return `<p class="conferencia">Conferindo: hoje você está
    <strong>${info.trabalhando ? 'trabalhando' : 'de folga'}</strong>
    (${info.blocoRotulo}, dia ${info.diaNoTrecho} de ${info.totalTrecho}).
    Se não bate, volte e ajuste a etapa ou a data.</p>`;
}

// ---------- Resultado ----------

function botaoSair(): string {
  return '<button class="link sair" id="sair">Sair</button>';
}

function ligarSair() {
  document.getElementById('sair')?.addEventListener('click', async () => {
    await supabase?.auth.signOut();
  });
}

function telaResultado(session: Session, escala: Escala) {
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
  const seloFolga = folgaHoje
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
      <div class="stats">
        <div class="stat"><span class="stat-num">${info.posicaoCiclo}<small>/${info.cicloTotal}</small></span><span class="stat-rotulo">dia do ciclo</span>
          <div class="barra"><span style="width:${pctCiclo}%"></span></div></div>
        <div class="stat"><span class="stat-num">${info.diaNoTrecho}<small>/${info.totalTrecho}</small></span><span class="stat-rotulo">${info.trabalhando ? 'dia de trabalho' : 'dia de folga'} do bloco</span>
          <div class="barra"><span style="width:${pctTrecho}%"></span></div></div>
        <div class="stat"><span class="stat-num">${tot.trabalho}<small>/${tot.folga}</small></span><span class="stat-rotulo">trabalho / folga por ciclo</span></div>
        <div class="stat"><span class="stat-num">${formatarDia(folgas[0].inicio)}</span><span class="stat-rotulo">próxima folga${folgas[0].dias > 1 ? ` (${folgas[0].dias} dias)` : ''}</span></div>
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
      </div>
      <div class="calendario" id="calendario"></div>
      <p class="detalhe-dia" id="detalhe-dia"></p>
    </section>

    <section class="secao">
      <p class="kicker">Próximas folgas</p>
      <h2>Quando você descansa</h2>
      <ul class="folgas">
        ${folgas
          .map(
            (f) => `<li>
              <span class="folga-data">${formatarDia(f.inicio)}${f.dias > 1 ? ` → ${formatarDia(f.fim)}` : ''}</span>
              <span class="folga-info">${f.dias} ${f.dias === 1 ? 'dia' : 'dias'} · ${
                f.emDias <= 0 ? 'agora' : f.emDias === 1 ? 'amanhã' : `em ${f.emDias} dias`
              }</span>
            </li>`,
          )
          .join('')}
      </ul>
      <div class="acoes fim">
        <button class="btn btn-ghost" id="editar">Editar minha escala</button>
      </div>
    </section>

    <footer>
      <span>Projeto elaborado por Geovane Santos ☕</span>
      <span>${esc(modelo.nome)} · ciclo de ${info.cicloTotal} dias</span>
    </footer>
  </main>`;

  ligarSair();
  document.getElementById('editar')?.addEventListener('click', () => telaWizard(session, escala));

  // calendário
  let cursor = new Date(hoje().getFullYear(), hoje().getMonth(), 1);
  const calEl = document.getElementById('calendario') as HTMLDivElement;
  const tituloEl = document.getElementById('cal-titulo') as HTMLHeadingElement;
  const detalheEl = document.getElementById('detalhe-dia') as HTMLParagraphElement;
  const diasSemana = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

  const mostrarDetalhe = (data: Date) => {
    const i = infoDoDia(escala, data);
    detalheEl.innerHTML = `<strong>${esc(formatarCompleto(data))}</strong> — ${
      i.trabalhando ? 'trabalho' : 'folga'
    } · ${esc(i.blocoRotulo)} · dia ${i.diaNoTrecho} de ${i.totalTrecho} · posição ${i.posicaoCiclo}/${i.cicloTotal} do ciclo`;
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
      html += `<button type="button" class="cal-dia ${i.trabalhando ? 'trabalho' : 'folga'} ${ehHoje ? 'hoje' : ''}"
        data-dia="${dia}" aria-label="${dia} — ${i.trabalhando ? 'trabalho' : 'folga'}"><span class="cal-num">${dia}</span>${i.trabalhando ? '' : '<span class="cal-sol" aria-hidden="true">☀️</span>'}</button>`;
    }
    calEl.innerHTML = html;
    calEl.querySelectorAll<HTMLButtonElement>('.cal-dia').forEach((b) =>
      b.addEventListener('click', () => {
        calEl.querySelectorAll('.cal-dia.selecionado').forEach((x) => x.classList.remove('selecionado'));
        b.classList.add('selecionado');
        mostrarDetalhe(new Date(ano, mes, Number(b.dataset.dia)));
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
}

// ---------- Boot ----------

async function iniciar() {
  if (!configurado || !supabase) return telaSemConfig();
  telaCarregando();

  const tratarSessao = async (session: Session | null) => {
    if (!session) return telaAuth();
    const escala = await buscarEscala(session.user.id);
    if (escala) telaResultado(session, escala);
    else telaOnboarding(session);
  };

  let recuperandoSenha = false;

  supabase.auth.onAuthStateChange((evento, session) => {
    if (evento === 'PASSWORD_RECOVERY' && session) {
      recuperandoSenha = true;
      telaNovaSenha(session);
      return;
    }
    if (recuperandoSenha) return;
    if (evento === 'SIGNED_IN' || evento === 'SIGNED_OUT') void tratarSessao(session);
  });

  const { data } = await supabase.auth.getSession();
  if (!recuperandoSenha) await tratarSessao(data.session);
}

void iniciar();
