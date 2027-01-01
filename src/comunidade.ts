// Chat CLT — somente chat (decisão Geovane 31/12/2026): rede social/feed/
// status/trocas REMOVIDOS. Servidores e canais estilo Discord (empresa +
// regional da cidade) + conversas diretas, perfil estilo WhatsApp
// (foto, nome, status curto, empresa, cidade/UF).
// Rollout silencioso: só admin entra; módulo lazy, colegas não baixam nada.
// Demo rotulada (localStorage) até o SQL chat_* ser colado; com as tabelas
// vivas vira LIVE (CRUD + Realtime postgres_changes/Presence/Broadcast).
// Push com app fechado é fase 2 (VAPID) — aqui só notificação dentro do app.
import './comunidade.css';
import { supabase } from './supabase';
import type { Escala } from './escala';
import type { RealtimeChannel, Session } from '@supabase/supabase-js';

export const VERSAO_COMUNIDADE = 'chat-clt-v53-premium-lavanda';

export interface ContextoComunidade {
  session: Session;
  nome: string;
  turma: string | null;
  escala: Escala | null;
  souAdmin: boolean;
  cabecalho: (extra?: string) => string;
  rodape: string;
  botaoSair: () => string;
  ligarSair: () => void;
  voltar: () => void;
}

interface Perfil {
  nome: string; status: string; empresa: string; cidade: string; uf: string;
  foto: string; presenca: 'online' | 'ausente'; reciboLeitura: boolean;
  configurado: boolean; codigoEmpresa: string;
}
interface Pessoa { id: string; nome: string; status: string; empresa: string; cidade: string; uf: string; foto: string; presenca: 'online' | 'ausente'; adminEmpresa?: boolean }
interface Canal { id: string; nome: string; topico: string; regras: string }
interface Servidor { id: string; nome: string; tipo: 'empresa' | 'regional'; cidade: string; uf: string; canais: Canal[] }
interface Msg {
  id: string; conversa: string; autorId: string; nome: string; empresa: string;
  cidade: string; uf: string; foto: string; texto: string; imagem?: string;
  audio?: string; ts: number; lida?: boolean; enviando?: boolean;
}
interface Denuncia { id: string; alvo: string; motivo: string; ts: number; resolvida?: boolean }
interface PedidoEntrada { id: string; nome: string; empresa: string; cidade: string; codigo: string; ts: number }
interface EstadoDemo {
  perfil: Perfil; mensagens: Msg[]; bloqueados: string[]; denuncias: Denuncia[];
  pedidos: PedidoEntrada[]; naoLidas: Record<string, number>;
}

const REGRAS_BASE = 'Respeito sempre. Nada de expor chefia, cliente ou dado interno da empresa. Sem spam, sem corrente. Troca de turno combinada aqui não altera a escala oficial. Denuncie ou bloqueie quem passar do limite.';
const SERVIDORES: Servidor[] = [
  { id: 'emp-serra', nome: 'Logística Serra', tipo: 'empresa', cidade: 'Nova Iguaçu', uf: 'RJ', canais: [
    { id: 'emp-serra-geral', nome: 'geral', topico: 'Conversa da empresa', regras: REGRAS_BASE },
    { id: 'emp-serra-avisos', nome: 'avisos', topico: 'Avisos importantes', regras: 'Só avisos. ' + REGRAS_BASE },
    { id: 'emp-serra-troca', nome: 'troca-de-turno-folga', topico: 'Combinar troca de turno e folga', regras: 'Diga data, turno e o que oferece em troca. ' + REGRAS_BASE },
  ]},
  { id: 'emp-vale', nome: 'Metalúrgica Vale', tipo: 'empresa', cidade: 'Queimados', uf: 'RJ', canais: [
    { id: 'emp-vale-geral', nome: 'geral', topico: 'Conversa da empresa', regras: REGRAS_BASE },
    { id: 'emp-vale-avisos', nome: 'avisos', topico: 'Avisos importantes', regras: 'Só avisos. ' + REGRAS_BASE },
    { id: 'emp-vale-troca', nome: 'troca-de-turno-folga', topico: 'Combinar troca de turno e folga', regras: REGRAS_BASE },
  ]},
  { id: 'reg-nova-iguacu', nome: 'Nova Iguaçu · Regional', tipo: 'regional', cidade: 'Nova Iguaçu', uf: 'RJ', canais: [
    { id: 'reg-ni-geral', nome: 'geral-regional', topico: 'Empresas da mesma cidade', regras: REGRAS_BASE },
    { id: 'reg-ni-carona', nome: 'caronas-e-transporte', topico: 'Carona e transporte na cidade', regras: REGRAS_BASE },
    { id: 'reg-ni-vagas', nome: 'oportunidades', topico: 'Vagas e indicações', regras: 'Sem promessa falsa de vaga. ' + REGRAS_BASE },
  ]},
];
const PESSOAS: Pessoa[] = [
  { id: 'p-rafael', nome: 'Rafael Souza', status: 'Turno B · na ativa', empresa: 'Logística Serra', cidade: 'Nova Iguaçu', uf: 'RJ', foto: '', presenca: 'online' },
  { id: 'p-juliana', nome: 'Juliana Castro', status: 'Folga amanhã 🙌', empresa: 'Logística Serra', cidade: 'Nova Iguaçu', uf: 'RJ', foto: '', presenca: 'online', adminEmpresa: true },
  { id: 'p-marcos', nome: 'Marcos Lima', status: 'Não perturbe no turno C', empresa: 'Metalúrgica Vale', cidade: 'Queimados', uf: 'RJ', foto: '', presenca: 'ausente' },
  { id: 'p-ana', nome: 'Ana Beatriz', status: 'Nova por aqui', empresa: 'Metalúrgica Vale', cidade: 'Queimados', uf: 'RJ', foto: '', presenca: 'online' },
  { id: 'p-carlos', nome: 'Carlos Mendes', status: 'Carona Centro → Portaria', empresa: 'Transportes Baixada', cidade: 'Nova Iguaçu', uf: 'RJ', foto: '', presenca: 'online' },
  { id: 'p-fernanda', nome: 'Fernanda Alves', status: 'Estudando pra prova', empresa: 'Clínica Vida', cidade: 'Nova Iguaçu', uf: 'RJ', foto: '', presenca: 'ausente' },
];
const agora = Date.now();
function msgsSeed(): Msg[] {
  const m = (conversa: string, p: Pessoa, texto: string, min: number): Msg => ({
    id: `seed-${conversa}-${min}`, conversa, autorId: p.id, nome: p.nome, empresa: p.empresa,
    cidade: p.cidade, uf: p.uf, foto: p.foto, texto, ts: agora - min * 60000, lida: true,
  });
  return [
    m('emp-serra-geral', PESSOAS[1], 'Bom dia, turma! Quem entra no turno B hoje, o refeitório abre 11h30.', 180),
    m('emp-serra-geral', PESSOAS[0], 'Valeu, Juliana. Chego 14h40 pra passagem de turno.', 165),
    m('emp-serra-avisos', PESSOAS[1], 'Aviso: manutenção no portão 2 amanhã das 6h às 8h. Usem a portaria principal.', 300),
    m('emp-serra-troca', PESSOAS[0], 'Alguém troca o sábado 10/01 turno B comigo? Devolvo no domingo 18/01.', 90),
    m('reg-ni-geral', PESSOAS[4], 'Pessoal de Nova Iguaçu, trânsito parado na Dutra sentido Rio agora.', 45),
    m('reg-ni-carona', PESSOAS[4], 'Saio do Centro 05h40 amanhã, 2 lugares. Quem quiser, chama no direto.', 40),
    m('dm:p-rafael', PESSOAS[0], 'Fala! Viu a escala de janeiro?', 25),
  ];
}
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
const iniciais = (nome: string) => nome.trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join('').toUpperCase() || '?';
const hora = (ts: number) => new Date(ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const CHAVE = 'chat-clt-v52-demo';

export async function telaComunidade(app: HTMLElement, ctx: ContextoComunidade): Promise<void> {
  const meuId = ctx.session.user.id;
  let estado: EstadoDemo;
  try {
    const bruto = localStorage.getItem(CHAVE);
    estado = bruto ? JSON.parse(bruto) as EstadoDemo : null as unknown as EstadoDemo;
  } catch { estado = null as unknown as EstadoDemo; }
  if (!estado || !estado.perfil) {
    estado = {
      perfil: { nome: ctx.nome, status: '', empresa: '', cidade: '', uf: '', foto: '', presenca: 'online', reciboLeitura: true, configurado: false, codigoEmpresa: '' },
      mensagens: msgsSeed(), bloqueados: [], denuncias: [
        { id: 'den-seed', alvo: 'Mensagem em #geral-regional (demonstração)', motivo: 'Linguagem inadequada', ts: agora - 3600000 },
      ],
      pedidos: [
        { id: 'ped-seed', nome: 'Tiago Ferreira', empresa: 'Logística Serra', cidade: 'Nova Iguaçu/RJ', codigo: 'SERRA-2026', ts: agora - 7200000 },
      ],
      naoLidas: {},
    };
  }
  const salvar = () => { try { localStorage.setItem(CHAVE, JSON.stringify(estado)); } catch { /* foto grande: segue na sessão */ } };

  app.innerHTML='<div class="c52 c52-skeleton" aria-label="Carregando Chat CLT"><div class="c52-skel-topo"></div><div class="c52-skel-linha"></div><div class="c52-skel-linha curta"></div><div class="c52-skel-bolha"></div><div class="c52-skel-bolha minha"></div></div>';
  // Live-ready: sonda chat_perfis. Sem tabela = demo rotulada, nada quebra.
  let live = false;
  let canalRt: RealtimeChannel | null = null;
  if (supabase) {
    try {
      const { error } = await supabase.from('chat_perfis').select('user_id').limit(1);
      live = !error;
    } catch { live = false; }
  }

  let vista: 'chat' | 'pessoas' | 'perfil' | 'moderacao' = estado.perfil.configurado ? 'chat' : 'perfil';
  let servidorId = SERVIDORES[0].id;
  let conversaId = SERVIDORES[0].canais[0].id;
  let drawerAberto = false;
  let busca = '';
  let digitando = '';
  let toast = '';
  let gravando = false;
  let recorder: MediaRecorder | null = null;
  let anexoFoto = '';
  let anexoAudio = '';
  let presencasLive = new Set<string>();
  let buscaConv=''; let emojiAberto=false; let enviando=false;

  const servidor = () => SERVIDORES.find((s) => s.id === servidorId) ?? SERVIDORES[0];
  const canalAtual = (): Canal | null => servidor().canais.find((c) => c.id === conversaId) ?? null;
  const pessoaDM = (): Pessoa | null => conversaId.startsWith('dm:') ? PESSOAS.find((p) => p.id === conversaId.slice(3)) ?? null : null;
  const tituloConversa = () => pessoaDM()?.nome ?? `#${canalAtual()?.nome ?? 'geral'}`;
  const totalNaoLidas = () => Object.values(estado.naoLidas).reduce((a, b) => a + b, 0);
  const ultimaMsg=(id:string)=>[...estado.mensagens].reverse().find(m=>m.conversa===id);
  const previa=(id:string)=>{const m=ultimaMsg(id); if(!m) return 'Nenhuma mensagem ainda'; return m.audio?'Mensagem de voz':m.imagem?(m.texto||'Foto'):m.texto;};
  const quando=(ts?:number)=>{if(!ts)return'';const d=new Date(ts),h=new Date();const dia=(x:Date)=>new Date(x.getFullYear(),x.getMonth(),x.getDate()).getTime();const dif=(dia(h)-dia(d))/86400000;return dif===0?hora(ts):dif===1?'Ontem':d.toLocaleDateString('pt-BR',{day:'2-digit',month:'2-digit'});};
  const rotuloDia=(ts:number)=>{const q=quando(ts);return q==='Ontem'?'Ontem':q.includes('/')?new Date(ts).toLocaleDateString('pt-BR',{day:'numeric',month:'long'}):'Hoje';};
  const matiz=(nome:string)=>[...nome].reduce((a,c)=>a+c.charCodeAt(0),0)%360;

  function avatarHTML(nome: string, foto: string, presenca?: string, cls = ''): string {
    const ponto = presenca ? `<span class="c52-ponto ${presenca === 'online' ? 'on' : 'off'}" aria-label="${presenca}"></span>` : '';
    return `<span class="c52-avatar ${cls}" style="--h:${matiz(nome)}">${foto ? `<img src="${esc(foto)}" alt="">` : esc(iniciais(nome))}${ponto}</span>`;
  }

  function drawerHTML(): string {
    const q=buscaConv.toLowerCase();
    const item=(id:string,nome:string,sub:string,avatar:string,grupo:boolean)=>{
      const u=ultimaMsg(id); if(q && !`${nome} ${sub} ${previa(id)}`.toLowerCase().includes(q)) return '';
      return `<button type="button" class="c52-conv ${id===conversaId?'ativo':''}" data-conversa="${id}">
        ${avatar}<span class="c52-conv-info"><span class="c52-conv-topo"><strong>${esc(nome)}</strong><time>${quando(u?.ts)}</time></span>
        <span class="c52-conv-previa">${grupo?'<em>Grupo · </em>':''}${esc(previa(id))}</span></span>
        ${estado.naoLidas[id]?`<span class="c52-badge">${estado.naoLidas[id]}</span>`:''}</button>`;};
    const canais=servidor().canais.map(c=>item(c.id,'#'+c.nome,c.topico,
      `<span class="c52-avatar grupo" style="--h:${matiz(c.nome)}">#</span>`,true)).join('');
    const dms=PESSOAS.filter(p=>estado.mensagens.some(m=>m.conversa===`dm:${p.id}`))
      .map(p=>item(`dm:${p.id}`,p.nome,`${p.empresa} ${p.cidade}`,avatarHTML(p.nome,p.foto,p.presenca),false)).join('');
    return `<aside class="c52-drawer ${drawerAberto?'aberto':''}" aria-label="Conversas">
      <div class="c52-lista-topo"><div><strong>Conversas</strong><span>${esc(servidor().nome)} · ${esc(servidor().cidade)}/${esc(servidor().uf)}</span></div>
      <button type="button" class="c52-icone-btn" data-acao="entrar-empresa" aria-label="Entrar com código da empresa" title="Código da empresa">+</button></div>
      <div class="c52-servidores" role="tablist" aria-label="Servidores">${SERVIDORES.map(sv=>`
        <button type="button" role="tab" aria-selected="${sv.id===servidorId}" class="c52-serv ${sv.id===servidorId?'ativo':''}" data-servidor="${sv.id}">${esc(iniciais(sv.nome))}<span>${esc(sv.tipo==='regional'?'Regional':sv.nome)}</span></button>`).join('')}</div>
      <label class="c52-busca-conv"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
        <input id="c52-busca-conv" type="search" placeholder="Buscar conversas…" value="${esc(buscaConv)}"></label>
      <div class="c52-lista-scroll">
        <div class="c52-grupo">Canais do servidor</div>${canais||'<p class="c52-vazio-mini">Nada encontrado.</p>'}
        <div class="c52-grupo">Conversas diretas</div>${dms||'<p class="c52-vazio-mini">Nenhuma ainda. Busque em Pessoas.</p>'}
        <button type="button" class="c52-regras-btn" data-acao="regras">Regras do canal</button>
      </div></aside>
    ${drawerAberto?'<button type="button" class="c52-veu" data-acao="fechar-drawer" aria-label="Fechar conversas"></button>':''}`;
  }

  function mensagensHTML(): string {
    const lista=estado.mensagens.filter(m=>m.conversa===conversaId&&!estado.bloqueados.includes(m.autorId));
    if(!lista.length) return '<div class="c52-vazio"><strong>Nenhuma mensagem ainda</strong><span>Comece a conversa por aqui.</span></div>';
    let diaAnterior='';
    return lista.map((m,i)=>{
      const minha=m.autorId===meuId; const dia=rotuloDia(m.ts);
      const separador=dia!==diaAnterior?`<div class="c52-dia"><span>${dia}</span></div>`:''; diaAnterior=dia;
      const agrupada=i>0&&lista[i-1].autorId===m.autorId&&m.ts-lista[i-1].ts<300000;
      const recibo=minha&&estado.perfil.reciboLeitura?`<span class="c52-recibo" title="${m.enviando?'Enviando':m.lida?'Lida':'Enviada'}">${m.enviando?'◷':m.lida?'✓✓':'✓'}</span>`:'';
      const barras=Array.from({length:28},(_,k)=>{const h=6+((m.id.charCodeAt(k%m.id.length)+k*7)%20);return `<i style="height:${h}px"></i>`;}).join('');
      return `${separador}<article class="c52-msg ${minha?'minha':'deles'} ${agrupada?'agrupada':''}" data-msg="${m.id}">
        ${!minha&&!agrupada?avatarHTML(m.nome,m.foto):'<span class="c52-avatar-espaco"></span>'}
        <div class="c52-bolha-wrap">
          ${!minha&&!agrupada?`<div class="c52-msg-autor"><strong>${esc(m.nome)}</strong><span>${esc(m.empresa)} · ${esc(m.cidade)}/${esc(m.uf)}</span></div>`:''}
          <div class="c52-bolha ${m.imagem?'com-foto':''}">
            ${m.imagem?`<img class="c52-msg-foto" src="${esc(m.imagem)}" alt="Foto enviada">`:''}
            ${m.texto?`<p>${esc(m.texto)}</p>`:''}
            ${m.audio?`<div class="c52-audio"><button type="button" class="c52-audio-play" data-audio-play aria-label="Ouvir áudio">▶</button><span class="c52-onda">${barras}</span><span class="c52-audio-tempo">0:00</span><audio preload="metadata" src="${esc(m.audio)}"></audio></div>`:''}
            <span class="c52-msg-hora">${hora(m.ts)} ${recibo}</span>
          </div>
          <div class="c52-msg-acoes">
            ${minha||ctx.souAdmin?`<button type="button" data-acao="apagar-msg" data-id="${m.id}">Apagar</button>`:''}
            ${!minha?`<button type="button" data-acao="denunciar-msg" data-id="${m.id}">Denunciar</button><button type="button" data-acao="bloquear" data-id="${m.autorId}">Bloquear</button>`:''}
          </div>
        </div></article>`;}).join('');
  }

  function vistaChatHTML(): string {
    const p=pessoaDM(); const c=canalAtual();
    const subtitulo=p?`${p.presenca==='online'?'Online':'Ausente'} · ${esc(p.empresa)} · ${esc(p.cidade)}/${esc(p.uf)}`:esc(c?.topico??'');
    const avatarTopo=p?avatarHTML(p.nome,p.foto,p.presenca):`<span class="c52-avatar grupo" style="--h:${matiz(c?.nome??'geral')}">#</span>`;
    const emojis=['😀','😂','❤️','👍','🙏','🔥','👏','😴','☕','🎉','💪','✅'];
    return `<section class="c52-chat">
      <header class="c52-chat-topo">
        <button type="button" class="c52-icone-btn so-mobile" data-acao="abrir-drawer" aria-label="Conversas">‹</button>
        ${avatarTopo}
        <div class="c52-chat-titulo"><strong>${esc(tituloConversa())}</strong><span class="${p?.presenca==='online'?'online-txt':''}">${subtitulo}</span></div>
        <button type="button" class="c52-icone-btn" data-acao="regras" aria-label="Regras do canal" title="Regras">§</button>
      </header>
      <div class="c52-msgs" id="c52-msgs">${mensagensHTML()}</div>
      <div class="c52-digitando" aria-live="polite">${digitando?esc(digitando):''}</div>
      ${(anexoFoto||anexoAudio)?`<div class="c52-anexo">${anexoFoto?`<img src="${esc(anexoFoto)}" alt="Foto anexada">`:'<span>Áudio anexado</span>'}<button type="button" data-acao="remover-anexo">Remover</button></div>`:''}
      ${emojiAberto?`<div class="c52-emojis" role="group" aria-label="Emojis">${emojis.map(e=>`<button type="button" data-emoji="${e}" aria-label="Inserir ${e}">${e}</button>`).join('')}</div>`:''}
      <form class="c52-composer" id="c52-form">
        <label class="c52-mais" title="Enviar foto" aria-label="Enviar foto">+<input type="file" accept="image/*" id="c52-foto" hidden></label>
        <button type="button" class="c52-icone-btn" data-acao="emoji" aria-label="Emojis">☺</button>
        <textarea class="c52-campo" id="c52-texto" rows="1" placeholder="Mensagem…" autocomplete="off" maxlength="2000" aria-label="Mensagem"></textarea>
        <button type="button" class="c52-icone-btn ${gravando?'gravando':''}" data-acao="gravar" aria-label="${gravando?'Parar gravação':'Gravar áudio'}">${gravando?'⏹':'🎙'}</button>
        <label class="c52-icone-btn anexo-audio" title="Anexar áudio" aria-label="Anexar arquivo de áudio">♪<input type="file" accept="audio/*" id="c52-audio-file" hidden></label>
        <button type="submit" class="c52-enviar" ${enviando?'disabled':''} aria-label="Enviar mensagem">${enviando?'…':'➤'}</button>
      </form>
    </section>`;
  }

  function vistaPessoasHTML(): string {
    const q = busca.toLowerCase();
    const lista = PESSOAS.filter((p) => !q || `${p.nome} ${p.empresa} ${p.cidade} ${p.uf}`.toLowerCase().includes(q));
    return `<section class="c52-pagina"><h2>Pessoas</h2>
      <p class="c52-sub">Busque por nome, empresa ou cidade e comece uma conversa direta.</p>
      <input class="c52-busca" id="c52-busca" type="search" placeholder="Ex.: Logística Serra ou Nova Iguaçu" value="${esc(busca)}">
      ${lista.map((p) => `<article class="c52-pessoa">${avatarHTML(p.nome, p.foto, p.presenca)}
        <div class="c52-pessoa-info"><strong>${esc(p.nome)}${p.adminEmpresa ? ' <span class="c52-admin-tag">admin da empresa</span>' : ''}</strong>
        <span>${esc(p.empresa)} · ${esc(p.cidade)}/${esc(p.uf)}</span><span class="c52-status-txt">${esc(p.status)} · ${p.presenca}</span></div>
        ${estado.bloqueados.includes(p.id)
          ? `<button type="button" class="c52-btn-sec" data-acao="desbloquear" data-id="${p.id}">Desbloquear</button>`
          : `<button type="button" class="c52-btn" data-acao="dm" data-id="${p.id}">Conversar</button>`}
      </article>`).join('') || '<p class="c52-vazio">Ninguém encontrado com esse termo.</p>'}
    </section>`;
  }

  function vistaPerfilHTML(): string {
    const pf = estado.perfil;
    return `<section class="c52-pagina"><h2>Seu perfil</h2>
      <p class="c52-sub">Como no WhatsApp: foto, nome e status. Empresa e cidade identificam de onde você é no chat.</p>
      <form id="c52-perfil-form" class="c52-form">
        <div class="c52-perfil-foto">${avatarHTML(pf.nome || ctx.nome, pf.foto, pf.presenca, 'grande')}
          <label class="c52-btn-sec">Trocar foto<input type="file" accept="image/*" id="c52-perfil-foto" hidden></label></div>
        <label>Nome<input name="nome" required maxlength="60" value="${esc(pf.nome)}" placeholder="Seu nome"></label>
        <label>Status (texto curto)<input name="status" maxlength="80" value="${esc(pf.status)}" placeholder="Ex.: Turno B · folga no sábado"></label>
        <label>Empresa<input name="empresa" required maxlength="80" value="${esc(pf.empresa)}" placeholder="Ex.: Logística Serra"></label>
        <div class="c52-dupla"><label>Cidade<input name="cidade" required maxlength="60" value="${esc(pf.cidade)}" placeholder="Nova Iguaçu"></label>
        <label>UF<input name="uf" required maxlength="2" value="${esc(pf.uf)}" placeholder="RJ"></label></div>
        <label>Código da empresa (convite)<input name="codigo" maxlength="40" value="${esc(pf.codigoEmpresa)}" placeholder="Ex.: SERRA-2026"></label>
        <p class="c52-nota">Entrada na empresa: código/convite + aprovação do admin da empresa na fila de moderação.</p>
        <label class="c52-check"><input type="checkbox" name="presenca" ${pf.presenca === 'online' ? 'checked' : ''}> Mostrar online (desmarcado = ausente)</label>
        <label class="c52-check"><input type="checkbox" name="recibo" ${pf.reciboLeitura ? 'checked' : ''}> Confirmação de leitura (✓✓)</label>
        <button type="submit" class="c52-btn largo">Salvar perfil</button>
        ${!pf.configurado ? '<button type="button" class="c52-btn-sec largo" data-acao="pular-perfil">Ver o chat primeiro</button>' : ''}
      </form></section>`;
  }

  function vistaModeracaoHTML(): string {
    return `<section class="c52-pagina"><h2>Moderação</h2>
      <p class="c52-sub">Denúncias e pedidos de entrada na empresa. Admins por empresa aprovam quem entra.</p>
      <h3>Pedidos de entrada</h3>
      ${estado.pedidos.map((p) => `<article class="c52-pessoa"><div class="c52-pessoa-info"><strong>${esc(p.nome)}</strong>
        <span>${esc(p.empresa)} · ${esc(p.cidade)} · código ${esc(p.codigo)}</span></div>
        <button type="button" class="c52-btn" data-acao="aprovar-pedido" data-id="${p.id}">Aprovar</button>
        <button type="button" class="c52-btn-sec" data-acao="recusar-pedido" data-id="${p.id}">Recusar</button></article>`).join('') || '<p class="c52-vazio">Nenhum pedido aguardando.</p>'}
      <h3>Denúncias</h3>
      ${estado.denuncias.map((d) => `<article class="c52-pessoa"><div class="c52-pessoa-info"><strong>${esc(d.alvo)}</strong>
        <span>${esc(d.motivo)} · ${hora(d.ts)}${d.resolvida ? ' · resolvida' : ''}</span></div>
        ${d.resolvida ? '' : `<button type="button" class="c52-btn" data-acao="resolver-denuncia" data-id="${d.id}">Resolver</button>`}</article>`).join('') || '<p class="c52-vazio">Nenhuma denúncia.</p>'}
      <h3>Bloqueados por você</h3>
      ${estado.bloqueados.map((id) => { const p = PESSOAS.find((x) => x.id === id); return p ? `<article class="c52-pessoa">${avatarHTML(p.nome, p.foto)}<div class="c52-pessoa-info"><strong>${esc(p.nome)}</strong><span>${esc(p.empresa)}</span></div><button type="button" class="c52-btn-sec" data-acao="desbloquear" data-id="${p.id}">Desbloquear</button></article>` : ''; }).join('') || '<p class="c52-vazio">Ninguém bloqueado.</p>'}
    </section>`;
  }

  function render(manterScroll = false) {
    const msgsEl = app.querySelector<HTMLElement>('#c52-msgs');
    const scrollAntigo = msgsEl ? msgsEl.scrollTop : 0;
    const textoAntigo = app.querySelector<HTMLTextAreaElement>('#c52-texto')?.value ?? '';
    const focoTexto = document.activeElement?.id === 'c52-texto';
    const corpo = vista === 'chat' ? vistaChatHTML() : vista === 'pessoas' ? vistaPessoasHTML() : vista === 'perfil' ? vistaPerfilHTML() : vistaModeracaoHTML();
    app.innerHTML = `<div class="c52" data-versao="${VERSAO_COMUNIDADE}">
      <header class="c52-topo">
        <button type="button" class="c52-icone-btn" data-acao="voltar" aria-label="Voltar ao Escala Fácil">←</button>
        <div class="c52-topo-titulo"><strong>Chat CLT</strong><span>${live ? 'Tempo real ligado' : 'Demonstração — dados fictícios, aguardando ativação'}</span></div>
        ${avatarHTML(estado.perfil.nome, estado.perfil.foto, estado.perfil.presenca)}
      </header>
      <div class="c52-corpo">${drawerHTML()}<main class="c52-main">${corpo}</main></div>
      <nav class="c52-nav" aria-label="Chat CLT">
        <button type="button" class="${vista === 'chat' ? 'ativo' : ''}" data-vista="chat">💬<span>Conversas</span>${totalNaoLidas() ? `<span class="c52-badge">${totalNaoLidas()}</span>` : ''}</button>
        <button type="button" class="${vista === 'pessoas' ? 'ativo' : ''}" data-vista="pessoas">🔎<span>Pessoas</span></button>
        <button type="button" class="${vista === 'perfil' ? 'ativo' : ''}" data-vista="perfil">👤<span>Perfil</span></button>
        <button type="button" class="${vista === 'moderacao' ? 'ativo' : ''}" data-vista="moderacao">🛡<span>Moderação</span>${estado.pedidos.length + estado.denuncias.filter((d) => !d.resolvida).length ? `<span class="c52-badge">${estado.pedidos.length + estado.denuncias.filter((d) => !d.resolvida).length}</span>` : ''}</button>
      </nav>
      ${toast ? `<div class="c52-toast" role="status">${esc(toast)}</div>` : ''}
      <div id="c52-sheet"></div>
    </div>`;
    const novoMsgs = app.querySelector<HTMLElement>('#c52-msgs');
    if (novoMsgs) novoMsgs.scrollTop = manterScroll ? scrollAntigo : novoMsgs.scrollHeight;
    const campo = app.querySelector<HTMLTextAreaElement>('#c52-texto');
    if (campo && textoAntigo) campo.value = textoAntigo;
    if (campo && focoTexto) campo.focus();
    ligar();
  }

  function mostrarToast(texto: string) {
    toast = texto; render(true);
    window.setTimeout(() => { if (toast === texto) { toast = ''; render(true); } }, 3600);
  }

  function sheetRegras() {
    const c = canalAtual();
    const el = app.querySelector('#c52-sheet');
    if (!el) return;
    el.innerHTML = `<div class="c52-sheet-veu" data-acao="fechar-sheet"><section class="c52-sheet" role="dialog" aria-label="Regras do canal">
      <h3>Regras ${c ? `de #${esc(c.nome)}` : 'da conversa'}</h3><p>${esc(c?.regras ?? REGRAS_BASE)}</p>
      <button type="button" class="c52-btn largo" data-acao="fechar-sheet">Entendi</button></section></div>`;
    el.querySelectorAll('[data-acao="fechar-sheet"]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); el.innerHTML = ''; }));
  }

  async function uploadLive(arquivo: Blob, ext: string): Promise<string | null> {
    if (!live || !supabase) return null;
    try {
      const caminho = `${meuId}/${Date.now()}.${ext}`;
      const { error } = await supabase.storage.from('chat-clt').upload(caminho, arquivo);
      if (error) return null;
      return supabase.storage.from('chat-clt').getPublicUrl(caminho).data.publicUrl;
    } catch { return null; }
  }
  const lerArquivo = (f: File) => new Promise<string>((resolve) => {
    const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.readAsDataURL(f);
  });

  async function enviar(texto: string) {
    if (!texto.trim() && !anexoFoto && !anexoAudio) return;
    const pf = estado.perfil;
    const msg: Msg = {
      id: `m-${Date.now()}`, conversa: conversaId, autorId: meuId, nome: pf.nome || ctx.nome,
      empresa: pf.empresa || 'Minha empresa', cidade: pf.cidade || '—', uf: pf.uf || 'RJ',
      foto: pf.foto, texto: texto.trim(), imagem: anexoFoto || undefined,
      audio: anexoAudio || undefined, ts: Date.now(), lida: false,
    };
    msg.enviando=true; enviando=true; estado.mensagens.push(msg); anexoFoto=''; anexoAudio=''; emojiAberto=false; salvar(); render();
    window.setTimeout(()=>{msg.enviando=false;enviando=false;salvar();render(true);},650);
    if (live && supabase) {
      try {
        await supabase.from('chat_mensagens').insert({
          canal_slug: conversaId.startsWith('dm:') ? null : conversaId,
          destinatario_id: conversaId.startsWith('dm:') ? conversaId.slice(3) : null,
          autor_id: meuId, texto: msg.texto, imagem_url: msg.imagem ?? null, audio_url: msg.audio ?? null,
        });
      } catch { /* histórico local já guardou */ }
    } else {
      // Demo: presença/digitando/resposta simulada + notificação dentro do app.
      const outro = pessoaDM() ?? PESSOAS.find((p) => p.presenca === 'online' && !estado.bloqueados.includes(p.id));
      if (outro) {
        window.setTimeout(() => { digitando = `${outro.nome} está digitando…`; render(true); }, 700);
        window.setTimeout(() => {
          digitando = ''; msg.lida = true;
          estado.mensagens.push({
            id: `m-r-${Date.now()}`, conversa: conversaId, autorId: outro.id, nome: outro.nome,
            empresa: outro.empresa, cidade: outro.cidade, uf: outro.uf, foto: outro.foto,
            texto: 'Recebido! (resposta da demonstração)', ts: Date.now(), lida: true,
          });
          salvar(); render();
        }, 2200);
      }
    }
  }

  function ligar() {
    app.querySelectorAll<HTMLElement>('[data-vista]').forEach((b) => b.addEventListener('click', () => {
      vista = b.dataset.vista as typeof vista; drawerAberto = false; render();
    }));
    app.querySelectorAll<HTMLElement>('[data-servidor]').forEach((b) => b.addEventListener('click', () => {
      servidorId = b.dataset.servidor as string; conversaId = servidor().canais[0].id;
      estado.naoLidas[conversaId] = 0; vista = 'chat'; render();
    }));
    app.querySelectorAll<HTMLElement>('[data-conversa]').forEach((b) => b.addEventListener('click', () => {
      conversaId = b.dataset.conversa as string; estado.naoLidas[conversaId] = 0;
      vista = 'chat'; drawerAberto = false; salvar(); render();
    }));
    const buscaEl = app.querySelector<HTMLInputElement>('#c52-busca');
    buscaEl?.addEventListener('input', () => {
      busca = buscaEl.value; const pos = buscaEl.selectionStart; render();
      const novo = app.querySelector<HTMLInputElement>('#c52-busca');
      novo?.focus(); novo?.setSelectionRange(pos, pos);
    });
    app.querySelector('#c52-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const campo = app.querySelector<HTMLTextAreaElement>('#c52-texto');
      void enviar(campo?.value ?? '');
    });
    const campoTxt=app.querySelector<HTMLTextAreaElement>('#c52-texto');
    const ajustar=()=>{if(!campoTxt)return;campoTxt.style.height='auto';campoTxt.style.height=Math.min(campoTxt.scrollHeight,120)+'px';};
    campoTxt?.addEventListener('input',ajustar); ajustar();
    campoTxt?.addEventListener('keydown',(e)=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();void enviar(campoTxt.value);}});
    const buscaConvEl=app.querySelector<HTMLInputElement>('#c52-busca-conv');
    buscaConvEl?.addEventListener('input',()=>{buscaConv=buscaConvEl.value;const pos=buscaConvEl.selectionStart;render(true);
      const novo=app.querySelector<HTMLInputElement>('#c52-busca-conv');novo?.focus();novo?.setSelectionRange(pos,pos);});
    app.querySelectorAll<HTMLElement>('[data-emoji]').forEach(b=>b.addEventListener('click',()=>{
      const campo=app.querySelector<HTMLTextAreaElement>('#c52-texto'); if(campo){campo.value+=b.dataset.emoji??'';campo.focus();campo.dispatchEvent(new Event('input'));}
    }));
    app.querySelectorAll<HTMLButtonElement>('[data-audio-play]').forEach(btn=>{
      const audio=btn.parentElement?.querySelector('audio'); const tempo=btn.parentElement?.querySelector('.c52-audio-tempo');
      const fmt=(t:number)=>`${Math.floor(t/60)}:${String(Math.floor(t%60)).padStart(2,'0')}`;
      audio?.addEventListener('loadedmetadata',()=>{if(tempo&&isFinite(audio.duration))tempo.textContent=fmt(audio.duration);});
      audio?.addEventListener('timeupdate',()=>{if(tempo)tempo.textContent=fmt(audio.currentTime);
        const barras=btn.parentElement?.querySelectorAll('.c52-onda i'); const frac=audio.duration?audio.currentTime/audio.duration:0;
        barras?.forEach((bar,i)=>bar.classList.toggle('tocada',i/barras.length<=frac));});
      audio?.addEventListener('ended',()=>{btn.textContent='▶';});
      btn.addEventListener('click',()=>{if(!audio)return;
        app.querySelectorAll('audio').forEach(a=>{if(a!==audio)a.pause();});
        if(audio.paused){void audio.play();btn.textContent='⏸';}else{audio.pause();btn.textContent='▶';}});
    });
    const fotoEl = app.querySelector<HTMLInputElement>('#c52-foto');
    fotoEl?.addEventListener('change', async () => {
      const f = fotoEl.files?.[0]; if (!f) return;
      anexoFoto = (await uploadLive(f, 'jpg')) ?? await lerArquivo(f); render(true);
    });
    const audioEl = app.querySelector<HTMLInputElement>('#c52-audio-file');
    audioEl?.addEventListener('change', async () => {
      const f = audioEl.files?.[0]; if (!f) return;
      anexoAudio = (await uploadLive(f, 'mp3')) ?? await lerArquivo(f); render(true);
    });
    const perfilFoto = app.querySelector<HTMLInputElement>('#c52-perfil-foto');
    perfilFoto?.addEventListener('change', async () => {
      const f = perfilFoto.files?.[0]; if (!f) return;
      estado.perfil.foto = (await uploadLive(f, 'jpg')) ?? await lerArquivo(f); salvar(); render(true);
    });
    app.querySelector('#c52-perfil-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const dados = new FormData(e.target as HTMLFormElement);
      Object.assign(estado.perfil, {
        nome: String(dados.get('nome') ?? '').trim(), status: String(dados.get('status') ?? '').trim(),
        empresa: String(dados.get('empresa') ?? '').trim(), cidade: String(dados.get('cidade') ?? '').trim(),
        uf: String(dados.get('uf') ?? '').trim().toUpperCase().slice(0, 2),
        codigoEmpresa: String(dados.get('codigo') ?? '').trim(),
        presenca: dados.get('presenca') ? 'online' : 'ausente',
        reciboLeitura: Boolean(dados.get('recibo')), configurado: true,
      });
      salvar();
      if (live && supabase) {
        try {
          await supabase.from('chat_perfis').upsert({
            user_id: meuId, nome: estado.perfil.nome, status: estado.perfil.status,
            empresa: estado.perfil.empresa, cidade: estado.perfil.cidade, uf: estado.perfil.uf,
            foto_url: estado.perfil.foto || null, presenca: estado.perfil.presenca,
            recibo_leitura: estado.perfil.reciboLeitura,
          });
        } catch { /* demo local segue */ }
      }
      vista = 'chat'; mostrarToast('Perfil salvo. Você já aparece identificado no chat.');
    });
    app.querySelectorAll<HTMLElement>('[data-acao]').forEach((b) => b.addEventListener('click', () => void acao(b)));
  }

  async function acao(b: HTMLElement) {
    const tipo = b.dataset.acao; const id = b.dataset.id ?? '';
    if (tipo === 'voltar') { canalRt?.unsubscribe(); ctx.voltar(); }
    else if (tipo === 'abrir-drawer') { drawerAberto = true; render(true); }
    else if (tipo === 'fechar-drawer') { drawerAberto = false; render(true); }
    else if (tipo === 'regras') sheetRegras();
    else if (tipo === 'emoji') { emojiAberto=!emojiAberto; render(true); }
    else if (tipo === 'pular-perfil') { vista = 'chat'; render(); }
    else if (tipo === 'entrar-empresa') { vista = 'perfil'; drawerAberto = false; mostrarToast('Informe o código da empresa no perfil. O admin aprova a entrada.'); }
    else if (tipo === 'dm') { conversaId = `dm:${id}`; estado.naoLidas[conversaId] = 0; vista = 'chat'; salvar(); render(); }
    else if (tipo === 'remover-anexo') { anexoFoto = ''; anexoAudio = ''; render(true); }
    else if (tipo === 'apagar-msg') { estado.mensagens = estado.mensagens.filter((m) => m.id !== id); salvar(); render(true); }
    else if (tipo === 'denunciar-msg') {
      const m = estado.mensagens.find((x) => x.id === id);
      estado.denuncias.unshift({ id: `den-${Date.now()}`, alvo: `Mensagem de ${m?.nome ?? 'colega'} em ${tituloConversa()}`, motivo: 'Denúncia pelo chat', ts: Date.now() });
      salvar(); mostrarToast('Denúncia enviada para a moderação.');
    } else if (tipo === 'bloquear') { estado.bloqueados.push(id); salvar(); mostrarToast('Pessoa bloqueada. Você não vê mais as mensagens dela.'); }
    else if (tipo === 'desbloquear') { estado.bloqueados = estado.bloqueados.filter((x) => x !== id); salvar(); render(true); }
    else if (tipo === 'aprovar-pedido' || tipo === 'recusar-pedido') {
      estado.pedidos = estado.pedidos.filter((p) => p.id !== id); salvar();
      mostrarToast(tipo === 'aprovar-pedido' ? 'Entrada aprovada.' : 'Pedido recusado.');
    } else if (tipo === 'resolver-denuncia') {
      const d = estado.denuncias.find((x) => x.id === id); if (d) d.resolvida = true; salvar(); render(true);
    } else if (tipo === 'gravar') {
      if (gravando && recorder) { recorder.stop(); return; }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const partes: Blob[] = [];
        recorder = new MediaRecorder(stream);
        recorder.ondataavailable = (e) => partes.push(e.data);
        recorder.onstop = async () => {
          stream.getTracks().forEach((t) => t.stop()); gravando = false;
          const blob = new Blob(partes, { type: recorder?.mimeType || 'audio/webm' });
          anexoAudio = (await uploadLive(blob, 'webm')) ?? await lerArquivo(new File([blob], 'audio.webm'));
          render(true);
        };
        recorder.start(); gravando = true; render(true);
      } catch {
        mostrarToast('Microfone não permitido aqui. Anexe um arquivo de áudio no botão 🎵.');
      }
    }
  }

  if (live && supabase) {
    canalRt = supabase.channel('chat-clt-geral', { config: { presence: { key: meuId } } });
    canalRt
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_mensagens' }, (payload) => {
        const r = payload.new as Record<string, unknown>;
        if (r.autor_id === meuId) return;
        const conversa = (r.canal_slug as string) ?? `dm:${r.autor_id as string}`;
        estado.mensagens.push({
          id: String(r.id), conversa, autorId: String(r.autor_id), nome: String(r.autor_nome ?? 'Colega'),
          empresa: String(r.autor_empresa ?? ''), cidade: String(r.autor_cidade ?? ''), uf: String(r.autor_uf ?? ''),
          foto: String(r.autor_foto ?? ''), texto: String(r.texto ?? ''),
          imagem: (r.imagem_url as string) || undefined, audio: (r.audio_url as string) || undefined,
          ts: Date.now(), lida: true,
        });
        if (conversa !== conversaId || vista !== 'chat') {
          estado.naoLidas[conversa] = (estado.naoLidas[conversa] ?? 0) + 1;
          toast = 'Nova mensagem no Chat CLT';
        }
        salvar(); render(true);
      })
      .on('presence', { event: 'sync' }, () => { presencasLive = new Set(Object.keys(canalRt?.presenceState() ?? {})); })
      .on('broadcast', { event: 'digitando' }, ({ payload }) => {
        digitando = `${String((payload as { nome?: string }).nome ?? 'Alguém')} está digitando…`;
        render(true);
        window.setTimeout(() => { digitando = ''; render(true); }, 2500);
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') await canalRt?.track({ nome: estado.perfil.nome, presenca: estado.perfil.presenca });
      });
    void presencasLive;
  } else {
    // Notificação dentro do app (demo): mensagem em outro canal gera badge.
    window.setTimeout(() => {
      if (!app.querySelector('.c52')) return;
      estado.naoLidas['reg-ni-geral'] = (estado.naoLidas['reg-ni-geral'] ?? 0) + 1;
      estado.mensagens.push({
        id: `m-notif-${Date.now()}`, conversa: 'reg-ni-geral', autorId: PESSOAS[5].id, nome: PESSOAS[5].nome,
        empresa: PESSOAS[5].empresa, cidade: PESSOAS[5].cidade, uf: PESSOAS[5].uf, foto: '',
        texto: 'Alguém sabe se o ônibus 431 já voltou ao normal?', ts: Date.now(), lida: true,
      });
      salvar(); mostrarToast('Nova mensagem em #geral-regional');
    }, 45000);
  }

  render();
}
