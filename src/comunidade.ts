// Chat CLT — somente chat (decisão Geovane 31/12/2026): rede social/feed/
// status/trocas REMOVIDOS. Servidores e canais estilo Discord (empresa +
// regional da cidade) + conversas diretas, perfil estilo WhatsApp
// (foto, nome, status curto, empresa, cidade/UF).
// Rollout silencioso: só admin entra; módulo lazy, colegas não baixam nada.
// Prévia exclusivamente local: nenhuma RPC de chat, upload ou realtime.
import './comunidade.css';
import type { Escala } from './escala';
import type { Session } from '@supabase/supabase-js';

export const VERSAO_COMUNIDADE = 'chat-clt-admin-preview-v59';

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
  audio?: string; duracaoAudio?: number; ts: number; lida?: boolean; enviando?: boolean;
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


export async function telaComunidade(app: HTMLElement, ctx: ContextoComunidade): Promise<void> {
  if (!ctx.souAdmin) return;
  const meuId = ctx.session.user.id;
  const CHAVE = 'chat-clt-v54-preview:' + meuId;
  let root: HTMLElement | null = null;
  let encerrado = false;
  const urlsAudio = new Set<string>();
  const limparAudio = () => { urlsAudio.forEach(url => URL.revokeObjectURL(url)); urlsAudio.clear(); };
  const ativo = () => !encerrado && (!root || app.firstElementChild === root);
  // Android/PWA: o teclado reduz a área VISÍVEL, não necessariamente 100dvh.
  // A camada segue essa área e mantém a rolagem confinada ao histórico.
  const visual = window.visualViewport;
  let observador: MutationObserver | null = null;
  let viewportFrame = 0;
  function sincronizarViewport() {
    if (!ativo() || !root) return;
    const msgs = root.querySelector<HTMLElement>('#c52-msgs');
    const noFim = !!msgs && msgs.scrollHeight - msgs.clientHeight - msgs.scrollTop < 56;
    const altura = Math.round(visual?.height ?? window.innerHeight);
    const topo = Math.round(visual?.offsetTop ?? 0);
    root.style.setProperty('--c52-vh', altura + 'px');
    root.style.setProperty('--c52-vtop', topo + 'px');
    root.scrollTop = 0;
    root.classList.toggle('c52-teclado', !!visual && window.innerHeight - visual.height > 100);
    const campo = root.querySelector<HTMLTextAreaElement>('#c52-texto');
    if (campo) ajustarCampo(campo);
    if (noFim && msgs) msgs.scrollTop = msgs.scrollHeight;
  }
  function agendarViewport() {
    if (viewportFrame) window.cancelAnimationFrame(viewportFrame);
    viewportFrame = window.requestAnimationFrame(() => { viewportFrame = 0; sincronizarViewport(); });
  }
  function pararViewport() {
    if (viewportFrame) window.cancelAnimationFrame(viewportFrame);
    viewportFrame = 0;
    visual?.removeEventListener('resize', agendarViewport);
    visual?.removeEventListener('scroll', agendarViewport);
    window.removeEventListener('resize', agendarViewport);
    observador?.disconnect();
    cancelarCaptura();
    limparPreviaAudio();
    window.removeEventListener('pagehide', aoOcultar);
    document.removeEventListener('visibilitychange', aoOcultar);
    limparAudio();
    // Não destravar uma instância nova que já tenha assumido a tela.
    if (!document.querySelector('.c52') || app.firstElementChild === root)
      document.documentElement.classList.remove('c52-scroll-lock');
  }
  function iniciarViewport() {
    document.documentElement.classList.add('c52-scroll-lock');
    visual?.addEventListener('resize', agendarViewport);
    visual?.addEventListener('scroll', agendarViewport);
    window.addEventListener('resize', agendarViewport);
    window.addEventListener('pagehide', aoOcultar);
    document.addEventListener('visibilitychange', aoOcultar);
    observador = new MutationObserver(() => { if (!ativo()) pararViewport(); });
    observador.observe(app, { childList: true });
    sincronizarViewport();
  }
  function ajustarCampo(campo: HTMLTextAreaElement) {
    const limite = Math.min(120, Math.max(44, Math.floor((visual?.height ?? window.innerHeight) * .24)));
    campo.style.height = 'auto';
    const borda = campo.offsetHeight - campo.clientHeight;
    const necessario = Math.max(44, campo.scrollHeight + borda);
    campo.style.height = Math.min(necessario, limite) + 'px';
    campo.style.overflowY = necessario > limite ? 'auto' : 'hidden';
  }
  const depois = (fn: () => void, ms: number) => window.setTimeout(() => { if (ativo()) fn(); }, ms);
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

  let vista: 'chat' | 'pessoas' | 'perfil' | 'moderacao' = 'chat';
  let conversaAberta = false;
  let scrollLista = 0;
  let filtro: 'todos' | 'diretos' | 'grupos' = 'todos';
  const rascunhos = new Map<string, string>();
  let conversaId = SERVIDORES[0].canais[0].id;

  let busca = '';
  let digitando = '';
  let toast = '';


  let anexoFoto = '';
  let anexoAudio = '';
  let previaAudioUrl = '';
  let anexoAudioDuracao=0;
  let inicioGravacao=0;
  let anexosAbertos=false;
  let gravacao: 'idle'|'requesting'|'recording'|'stopping'='idle';
  let modoGravacao: 'segurar'|'travada'='segurar';
  let gestoAudio: {id:number;x:number;y:number}|null=null;
  let ignorarCliqueAte=0;
  let geracaoAudio=0;
  let streamAudio: MediaStream|null=null;
  let recorderAudio: MediaRecorder|null=null;
  let tempoGravacao=0;
  let intervaloGravacao=0;
  const MAX_AUDIO_BYTES=2*1024*1024;
  const MAX_AUDIO_SEGUNDOS=60;
  const formatarTempo=(t:number)=>`${Math.floor(t/60)}:${String(Math.floor(t%60)).padStart(2,'0')}`;
  const estaNaConversa=(id:string)=>ativo()&&vista==='chat'&&conversaAberta&&conversaId===id;
  function limparPreviaAudio(){
    if(previaAudioUrl)URL.revokeObjectURL(previaAudioUrl);
    previaAudioUrl='';
  }
  function liberarMicrofone(){
    window.clearInterval(intervaloGravacao);intervaloGravacao=0;
    streamAudio?.getTracks().forEach(track=>track.stop());streamAudio=null;
  }
  function cancelarCaptura(){
    geracaoAudio++;
    const recorder=recorderAudio;recorderAudio=null;
    if(recorder && recorder.state!=='inactive')try{recorder.stop();}catch{/* já encerrado */}
    liberarMicrofone();
    gravacao='idle';tempoGravacao=0;gestoAudio=null;modoGravacao='segurar';
  }
  function aoOcultar(e:Event){
    if(e.type==='pagehide'||document.hidden){
      if(gravacao!=='idle'){cancelarCaptura();if(ativo())atualizarBarraGravacao();}
    }
  }
  function prepararAnexoAudio(dados:string,duracao=0){
    const blob=decodificarAudio(dados);
    if(!blob)return false;
    limparPreviaAudio();anexoAudio=dados;anexoAudioDuracao=duracao;previaAudioUrl=URL.createObjectURL(blob);return true;
  }
  function decodificarAudio(dados:string):Blob|null{
    const partes=/^data:(audio\/[a-z0-9.+-]+)(?:;codecs=[a-z0-9.,+_ -]+)?;base64,(.*)$/i.exec(dados);
    if(!partes)return null;
    try{
      const bytes=Uint8Array.from(atob(partes[2]),c=>c.charCodeAt(0));
      return new Blob([bytes],{type:partes[1]});
    }catch{return null;}
  }
  function lerBlob(blob:Blob):Promise<string>{
    return new Promise(resolve=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>resolve('');reader.readAsDataURL(blob);});
  }
  function atualizarBarraGravacao(){
    const form=app.querySelector<HTMLElement>('#c52-form');
    if(!form)return;
    const ativa=gravacao!=='idle';
    const travada=modoGravacao==='travada';
    const campo=form.querySelector<HTMLTextAreaElement>('#c52-texto');
    const mic=form.querySelector<HTMLButtonElement>('.c52-microfone');
    const send=form.querySelector<HTMLButtonElement>('.c52-enviar');
    const linha=form.querySelector<HTMLElement>('.c52-rec-inline');
    const trava=form.querySelector<HTMLButtonElement>('.c52-rec-lock');
    const temConteudo=!!(campo?.value.trim()||anexoFoto||anexoAudio);
    form.classList.toggle('c52-composer-recording',ativa);
    form.classList.toggle('c52-composer-locked',ativa&&travada);
    if(linha)linha.hidden=!ativa;
    if(trava)trava.hidden=!ativa||travada||gravacao==='stopping';
    const hint=form.querySelector<HTMLElement>('.c52-rec-hint');
    if(hint)hint.textContent=gravacao==='requesting'?'Aguardando microfone…':gravacao==='stopping'?'Enviando áudio…':travada?'Gravação travada':'‹ Deslize para cancelar';
    const contador=form.querySelector('#c52-rec-tempo');
    if(contador)contador.textContent=formatarTempo(tempoGravacao);
    if(mic){
      mic.hidden=!ativa&&temConteudo;
      mic.disabled=gravacao==='stopping'||(!ativa&&enviando);
      mic.classList.toggle('gravando',ativa&&!travada);
      mic.classList.toggle('c52-mic-send',ativa&&travada);
      const label=ativa?(travada?'Enviar áudio':'Solte para enviar áudio'):'Segure para gravar áudio';
      mic.setAttribute('aria-label',label);mic.title=label;
      // Não recriar o SVG continuamente nem o próprio botão durante o gesto.
      const vis=ativa&&travada?'send':'mic';
      if(mic.dataset.visual!==vis){mic.innerHTML=vis==='send'?icons.send:icons.audio;mic.dataset.visual=vis;}
    }
    if(send){send.hidden=ativa||!temConteudo;send.disabled=enviando||ativa;}
  }
  function travarGravacao(){
    if(gravacao!=='recording'&&gravacao!=='requesting')return;
    modoGravacao='travada';ignorarCliqueAte=performance.now()+250;
    atualizarBarraGravacao();
  }
  function ligarMicrofone(mic: HTMLButtonElement){
    mic.addEventListener('contextmenu',e=>e.preventDefault());
    mic.addEventListener('pointerdown',e=>{
      if(!e.isPrimary||e.button!==0||gravacao!=='idle'||enviando)return;
      e.preventDefault();
      gestoAudio={id:e.pointerId,x:e.clientX,y:e.clientY};
      try{mic.setPointerCapture(e.pointerId);}catch{/* pointer pode ter terminado */}
      void iniciarGravacao('segurar');
    });
    mic.addEventListener('pointermove',e=>{
      const gesto=gestoAudio;
      if(!gesto||gesto.id!==e.pointerId||modoGravacao==='travada')return;
      const dx=e.clientX-gesto.x,dy=e.clientY-gesto.y;
      if(dy < -68 && Math.abs(dy)>Math.abs(dx)){travarGravacao();return;}
      if(dx < -76 && Math.abs(dx)>Math.abs(dy)){
        ignorarCliqueAte=performance.now()+300;
        cancelarCaptura();atualizarBarraGravacao();
      }
    });
    mic.addEventListener('pointerup',e=>{
      if(!gestoAudio||gestoAudio.id!==e.pointerId)return;
      gestoAudio=null;ignorarCliqueAte=performance.now()+250;
      if(modoGravacao==='travada')return;
      if(gravacao==='recording')finalizarGravacao();
      else if(gravacao==='requesting'){cancelarCaptura();atualizarBarraGravacao();}
    });
    const cancelarGesto=(e:PointerEvent)=>{
      if(gestoAudio?.id!==e.pointerId)return;
      gestoAudio=null;
      if(modoGravacao!=='travada'){cancelarCaptura();atualizarBarraGravacao();}
    };
    mic.addEventListener('pointercancel',cancelarGesto);
    mic.addEventListener('lostpointercapture',cancelarGesto);
    mic.addEventListener('click',e=>{
      if(performance.now()<ignorarCliqueAte)return;
      // Teclado e tecnologias assistivas podem usar um clique sem pointerdown.
      if(modoGravacao==='travada'&&gravacao==='recording'){finalizarGravacao();return;}
      if(gravacao==='idle'&&e.detail===0)void iniciarGravacao('travada');
    });
  }
  async function iniciarGravacao(modo:'segurar'|'travada'='segurar'){
    if(gravacao!=='idle'||enviando||!conversaAberta)return;
    if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==='undefined'){
      mostrarToast('Gravação indisponível neste navegador. Use + para anexar um áudio.');return;
    }
    const destino=conversaId,token=++geracaoAudio;
    modoGravacao=modo;
    alternarAnexos(false);alternarEmoji(false);
    app.querySelector<HTMLTextAreaElement>('#c52-texto')?.blur();
    gravacao='requesting';atualizarBarraGravacao();
    try{
      const stream=await navigator.mediaDevices.getUserMedia({audio:true});
      if(token!==geracaoAudio||!estaNaConversa(destino)){
        stream.getTracks().forEach(t=>t.stop());return;
      }
      streamAudio=stream;
      const mime=['audio/webm;codecs=opus','audio/mp4','audio/ogg;codecs=opus'].find(x=>MediaRecorder.isTypeSupported(x));
      const recorder=new MediaRecorder(stream,{...(mime?{mimeType:mime}:{}),audioBitsPerSecond:32000});
      recorderAudio=recorder;
      const partes:Blob[]=[];let bytes=0;
      recorder.ondataavailable=e=>{
        if(token!==geracaoAudio)return;
        if(e.data.size){partes.push(e.data);bytes+=e.data.size;}
        if(bytes>MAX_AUDIO_BYTES&&recorder.state==='recording')finalizarGravacao();
      };
      recorder.onerror=()=>{
        if(token!==geracaoAudio)return;
        cancelarCaptura();if(estaNaConversa(destino))mostrarToast('Não foi possível gravar. Tente novamente.');
      };
      recorder.onstop=async()=>{
        if(token!==geracaoAudio){stream.getTracks().forEach(t=>t.stop());return;}
        liberarMicrofone();recorderAudio=null;
        const tipo=(recorder.mimeType||partes[0]?.type||'').split(';')[0];
        const blob=new Blob(partes,{type:tipo});
        if(!blob.size||blob.size>MAX_AUDIO_BYTES||!/^audio\/[a-z0-9.+-]+$/i.test(tipo)){
          gravacao='idle';atualizarBarraGravacao();if(estaNaConversa(destino))mostrarToast('Áudio inválido ou maior que 2 MB. Grave novamente.');return;
        }
        const duracao=Math.max(1,Math.round((Date.now()-inicioGravacao)/1000));
        const dados=await lerBlob(blob);
        if(token!==geracaoAudio||!estaNaConversa(destino))return;
        gravacao='idle';gestoAudio=null;modoGravacao='segurar';
        if(!dados||!decodificarAudio(dados)){atualizarBarraGravacao();mostrarToast('Não foi possível preparar o áudio.');return;}
        // A gravação de voz é enviada diretamente ao soltar ou tocar em enviar.
        // Não abre o cartão de prévia (arquivos escolhidos pelo + continuam com prévia).
        anexoAudio=dados;anexoAudioDuracao=duracao;
        atualizarBarraGravacao();
        void enviar('');
      };
      recorder.start(250);
      gravacao='recording';tempoGravacao=0;
      const inicio=Date.now();inicioGravacao=inicio;
      atualizarBarraGravacao();
      intervaloGravacao=window.setInterval(()=>{
        tempoGravacao=Math.floor((Date.now()-inicio)/1000);
        const contador=app.querySelector('#c52-rec-tempo');
        if(contador)contador.textContent=formatarTempo(tempoGravacao);
        if(tempoGravacao>=MAX_AUDIO_SEGUNDOS){modoGravacao='travada';gestoAudio=null;finalizarGravacao();}
      },250);
    }catch(e){
      if(token!==geracaoAudio)return;
      cancelarCaptura();atualizarBarraGravacao();
      if(estaNaConversa(destino)){
        const nome=e instanceof DOMException?e.name:'';
        mostrarToast(nome==='NotAllowedError'||nome==='SecurityError'?'Permita o microfone nas configurações do navegador ou anexe um áudio pelo +.':'Microfone indisponível. Tente novamente ou anexe um áudio pelo +.');
      }
    }
  }
  function finalizarGravacao(){
    if(gravacao!=='recording'||!recorderAudio)return;
    if(Date.now()-inicioGravacao<250){cancelarCaptura();atualizarBarraGravacao();return;}
    gravacao='stopping';gestoAudio=null;window.clearInterval(intervaloGravacao);intervaloGravacao=0;
    try{recorderAudio.stop();}catch{cancelarCaptura();mostrarToast('Não foi possível finalizar a gravação.');return;}
    atualizarBarraGravacao();
  }
  function limparAnexos(){
    cancelarCaptura();limparPreviaAudio();anexoAudio='';anexoAudioDuracao=0;anexoFoto='';anexosAbertos=false;emojiAberto=false;
  }


  let buscaConv=''; let emojiAberto=false; let enviando=false;

  const canalAtual = (): Canal | null => SERVIDORES.flatMap(s=>s.canais).find(c=>c.id===conversaId) ?? null;
  const pessoaDM = (): Pessoa | null => conversaId.startsWith('dm:') ? PESSOAS.find((p) => p.id === conversaId.slice(3)) ?? null : null;
  const tituloConversa = () => pessoaDM()?.nome ?? (canalAtual()?.nome ?? 'geral').replace(/-/g,' ');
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

  const icon = (path: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
  const icons = {
    back: icon('<path d="m15 18-6-6 6-6"/>'),
    chat: icon('<path d="M20 11.5a8 8 0 0 1-8 8H4l1.8-4A8 8 0 1 1 20 11.5Z"/>'),
    people: icon('<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2M17 5a3 3 0 0 1 0 6m1 3a5 5 0 0 1 3 4v2"/>'),
    profile: icon('<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>'),
    shield: icon('<path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6Z"/><path d="m9 12 2 2 4-4"/>'),
    plus: icon('<path d="M12 5v14M5 12h14"/>'),
    smile: icon('<circle cx="12" cy="12" r="9"/><path d="M8 14s1.5 3 4 3 4-3 4-3M9 9h.01M15 9h.01"/>'),
    send: icon('<path d="m22 2-7 20-4-9-9-4 20-7ZM11 13 22 2"/>'),
    more: icon('<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>'),
    audio: icon('<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-4 0h8"/>'),
    play: icon('<path d="M8 5.5 19 12 8 18.5Z" fill="currentColor" stroke="none"/>'),
    pause: icon('<rect x="6.5" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none"/><rect x="13.5" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none"/>'),
    stop: icon('<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none"/>'),
    camera: icon('<path d="M4 7h4l2-3h4l2 3h4a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z"/><circle cx="12" cy="13" r="3.5"/>'),
    pin: icon('<path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>'),
    work: icon('<rect x="3" y="7" width="18" height="14" rx="3"/><path d="M9 7V4h6v3M3 13h18m-11 0v2h4v-2"/>'),
    check: icon('<path d="m5 12 4 4L19 6"/>'),
    image: icon('<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>'),
    fileaudio: icon('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6M10 16v-3l5-1v4"/><circle cx="9" cy="16" r="1"/><circle cx="14" cy="16" r="1"/>'),
    cancel: icon('<path d="m6 6 12 12M18 6 6 18"/>'),
    lock: icon('<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V6a4 4 0 0 1 8 0v4"/>'),
    trash: icon('<path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6m4-6v6"/>'),
    search: icon('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>'),
  };
  function drawerHTML(): string {
    const q=buscaConv.toLowerCase().trim();
    const grupos = SERVIDORES.flatMap(sv => sv.canais.map(c => ({id:c.id,nome:c.nome.replace(/-/g,' '),sub:sv.nome,avatar:`<span class="c52-avatar grupo" style="--h:${matiz(c.nome)}">${esc(iniciais(sv.nome))}</span>`,grupo:true})));
    const diretos = PESSOAS.filter(p=>estado.mensagens.some(m=>m.conversa===`dm:${p.id}`)).map(p=>({id:`dm:${p.id}`,nome:p.nome,sub:p.empresa,avatar:avatarHTML(p.nome,p.foto,p.presenca),grupo:false}));
    const lista = [...(filtro==='diretos'?[]:grupos), ...(filtro==='grupos'?[]:diretos)]
      .filter(x=>!q||`${x.nome} ${x.sub} ${previa(x.id)}`.toLowerCase().includes(q))
      .sort((a,b)=>(ultimaMsg(b.id)?.ts??0)-(ultimaMsg(a.id)?.ts??0));
    const saudacao = Number(new Intl.DateTimeFormat('pt-BR',{hour:'numeric',hourCycle:'h23',timeZone:'America/Sao_Paulo'}).format(new Date()));
    return `<aside class="c52-drawer" aria-label="Conversas">
      <div class="c52-lista-topo"><div><h1>${saudacao<12?'Bom dia':saudacao<18?'Boa tarde':'Boa noite'}, ${esc((estado.perfil.nome||ctx.nome).split(' ')[0])}</h1></div>
      <button type="button" class="c52-icone-btn" data-vista="perfil" aria-label="Meu perfil">${avatarHTML(estado.perfil.nome,estado.perfil.foto)}</button></div>
      <label class="c52-busca-conv">${icons.search}<input id="c52-busca-conv" type="search" placeholder="Buscar conversas" value="${esc(buscaConv)}"></label>
      <div class="c52-contacts"><div class="c52-heading"><h2>Colegas</h2><button type="button" data-vista="pessoas">Ver todos</button></div>
      <div class="c52-people-rail"><button type="button" class="c52-contact" data-vista="pessoas"><span class="c52-add-avatar">${icons.plus}</span><span>Nova conversa</span></button>
      ${PESSOAS.map(p=>`<button type="button" class="c52-contact" data-acao="dm" data-id="${p.id}">${avatarHTML(p.nome,p.foto,p.presenca)}<span>${esc(p.nome.split(' ')[0])}</span></button>`).join('')}</div></div>
      <div class="c52-heading c52-recent"><h2>Conversas recentes</h2><button type="button" class="c52-icone-btn" data-acao="entrar-empresa" aria-label="Entrar em empresa">${icons.plus}</button></div>
      <div class="c52-filters" role="group" aria-label="Filtrar conversas">${([['todos','Todas'],['diretos','Pessoais'],['grupos','Grupos']] as const).map(([id,label])=>`<button type="button" data-filtro="${id}" aria-pressed="${filtro===id}">${label}</button>`).join('')}</div>
      <div class="c52-lista-scroll">${lista.map(x=>{const u=ultimaMsg(x.id);return `<button type="button" class="c52-conv ${conversaAberta&&x.id===conversaId?'ativo':''}" data-conversa="${x.id}">
      ${x.avatar}<span class="c52-conv-info"><span class="c52-conv-topo"><strong>${esc(x.nome)}</strong><time>${quando(u?.ts)}</time></span><span class="c52-conv-previa">${x.grupo?'<em>'+esc(x.sub)+' · </em>':''}${esc(previa(x.id))}</span></span>${estado.naoLidas[x.id]?`<span class="c52-badge">${estado.naoLidas[x.id]}</span>`:''}</button>`;}).join('')||'<p class="c52-vazio-mini">Nenhuma conversa encontrada.</p>'}</div></aside>`;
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
      return `${separador}<article class="c52-msg ${minha?'minha':'deles'} ${agrupada?'agrupada':''}" data-msg="${esc(m.id)}">
        ${!minha&&!agrupada&&!pessoaDM()?avatarHTML(m.nome,m.foto):'<span class="c52-avatar-espaco"></span>'}
        <div class="c52-bolha-wrap">
          ${!minha&&!agrupada&&!pessoaDM()?`<div class="c52-msg-autor"><strong>${esc(m.nome)}</strong><span>${esc(m.empresa)} · ${esc(m.cidade)}/${esc(m.uf)}</span></div>`:''}
          <div class="c52-bolha ${m.imagem?'com-foto':''}">
            ${m.imagem?`<img class="c52-msg-foto" src="${esc(m.imagem)}" alt="Foto enviada">`:''}
            ${m.texto?`<p>${esc(m.texto)}</p>`:''}
            ${m.audio?`<div class="c52-audio"><button type="button" class="c52-audio-play" data-audio-play aria-label="Ouvir áudio" aria-pressed="false">${icons.play}</button><span class="c52-onda">${barras}</span><span class="c52-audio-tempo">${formatarTempo(m.duracaoAudio??0)}</span><audio preload="metadata" data-audio-id="${esc(m.id)}"></audio></div>`:''}
            <span class="c52-msg-hora">${hora(m.ts)} ${recibo}</span>
          </div>
          <details class="c52-msg-menu"><summary aria-label="Ações da mensagem">⋯</summary><div class="c52-msg-acoes">
            ${minha||ctx.souAdmin?`<button type="button" data-acao="apagar-msg" data-id="${esc(m.id)}">Apagar</button>`:''}
            ${!minha?`<button type="button" data-acao="denunciar-msg" data-id="${esc(m.id)}">Denunciar</button><button type="button" data-acao="bloquear" data-id="${esc(m.autorId)}">Bloquear</button>`:''}
          </div></details>
        </div></article>`;}).join('');
  }

  function vistaChatHTML(): string {
    const p=pessoaDM(); const c=canalAtual();
    const subtitulo=p?`${p.presenca==='online'?'Online':'Ausente'} · ${esc(p.empresa)}`:esc(c?.topico??'');
    const avatarTopo=p?avatarHTML(p.nome,p.foto,p.presenca):`<span class="c52-avatar grupo" style="--h:${matiz(c?.nome??'geral')}">#</span>`;
    const emojis=['😀','😂','😍','😊','🥰','😎','❤️','👍','🙏','🔥','👏','🙌','😴','☕','🎉','💪','✅','🤝','🤔','😅','😢','😮','💜','🚀'];
    return `<section class="c52-chat">
      <header class="c52-chat-topo">
        <button type="button" class="c52-icone-btn so-mobile" data-acao="abrir-drawer" aria-label="Conversas">${icons.back}</button>
        ${avatarTopo}
        <div class="c52-chat-titulo"><strong>${esc(tituloConversa())}</strong><span class="${p?.presenca==='online'?'online-txt':''}">${subtitulo}</span></div>
        <button type="button" class="c52-icone-btn" data-acao="regras" aria-label="Regras do canal" title="Regras">${icons.more}</button>
      </header>
      <div class="c52-msgs" id="c52-msgs">${mensagensHTML()}</div>
      <div class="c52-digitando" aria-live="polite">${digitando?esc(digitando):''}</div>
      ${anexoFoto?`<div class="c52-anexo"><img src="${esc(anexoFoto)}" alt="Foto anexada"><span>Foto pronta para enviar</span><button type="button" data-acao="remover-foto" aria-label="Remover foto">${icons.cancel}</button></div>`:''}
      ${anexoAudio?`<div class="c52-anexo c52-previa-audio"><div><strong>Áudio pronto para enviar</strong><audio controls preload="metadata" src="${esc(previaAudioUrl)}" aria-label="Ouvir prévia do áudio"></audio></div><button type="button" data-acao="remover-audio" aria-label="Remover áudio">${icons.cancel}</button></div>`:''}
      <div class="c52-anexos-menu" id="c52-anexos-menu" ${anexosAbertos?'':'hidden'}><button type="button" data-acao="arquivo-foto">${icons.image}<span>Foto</span></button><button type="button" data-acao="arquivo-audio">${icons.fileaudio}<span>Arquivo de áudio</span></button></div>
      <div class="c52-emojis" id="c52-emoji-panel" role="group" aria-label="Emojis" ${emojiAberto?'':'hidden'}>${emojis.map(e=>`<button type="button" data-emoji="${e}" aria-label="Inserir ${e}">${e}</button>`).join('')}</div>
      <form class="c52-composer" id="c52-form">
        <div class="c52-rec-inline" hidden aria-live="off">
          <button type="button" class="c52-rec-cancel" data-acao="cancelar-gravacao" aria-label="Cancelar gravação">${icons.trash}</button>
          <span class="c52-rec-dot" aria-hidden="true"></span><time id="c52-rec-tempo">0:00</time>
          <span class="c52-rec-hint">Deslize para cancelar</span>
        </div>
        <button type="button" class="c52-rec-lock" data-acao="travar-gravacao" aria-label="Travar gravação" hidden>${icons.lock}<span>↑</span></button>
        <button type="button" class="c52-icone-btn c52-mais" data-acao="anexos" aria-label="Anexar" aria-controls="c52-anexos-menu" aria-expanded="${anexosAbertos}" ${gravacao!=='idle'?'disabled':''}>${icons.plus}</button>
        <input type="file" accept="image/*" id="c52-foto" hidden><input type="file" accept="audio/*" id="c52-audio-file" hidden>
        <button type="button" class="c52-icone-btn" data-acao="emoji" aria-label="Emojis" aria-controls="c52-emoji-panel" aria-expanded="${emojiAberto}" ${gravacao!=='idle'?'disabled':''}>${icons.smile}</button>
        <textarea class="c52-campo" id="c52-texto" rows="1" placeholder="Mensagem…" autocomplete="off" enterkeyhint="send" maxlength="2000" aria-label="Mensagem"></textarea>
        <button type="button" class="c52-icone-btn c52-microfone ${gravacao==='recording'?'gravando':''}" aria-label="Segure para gravar áudio" title="Segure para gravar; solte para enviar">${icons.audio}</button>
        <button type="submit" class="c52-enviar" ${enviando||gravacao!=='idle'?'disabled':''} aria-label="Enviar mensagem">${enviando?'…':icons.send}</button>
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
    const local = [pf.cidade,pf.uf].filter(Boolean).join(' / ');
    return `<section class="c52-pagina c52-perfil-page" aria-label="Meu perfil">
      <form id="c52-perfil-form" class="c52-form c52-perfil-form">
        <div class="c52-perfil-hero">
          <div class="c52-perfil-capa"><h2>Meu perfil</h2></div>
          <div class="c52-perfil-identidade">
            <div class="c52-perfil-foto">${avatarHTML(pf.nome || ctx.nome, pf.foto, pf.presenca, 'grande')}
              <label class="c52-perfil-camera" title="Alterar foto" aria-label="Alterar foto">${icons.camera}<input type="file" accept="image/jpeg,image/png,image/webp,image/gif" id="c52-perfil-foto" aria-label="Alterar foto de perfil"></label>
            </div>
            <h3 id="c52-perfil-nome">${esc(pf.nome || ctx.nome)}</h3>
            <span class="c52-perfil-presenca" id="c52-perfil-presenca" data-online="${pf.presenca==='online'}"><i></i><span>${pf.presenca==='online'?'Online':'Ausente'}</span></span>
            <p id="c52-perfil-status" ${pf.status?'':'hidden'}>${esc(pf.status)}</p>
            <div class="c52-perfil-meta" id="c52-perfil-meta" ${pf.empresa||local?'':'hidden'}>
              <span id="c52-perfil-empresa" ${pf.empresa?'':'hidden'}>${icons.work}<span>${esc(pf.empresa)}</span></span>
              <span id="c52-perfil-local" ${local?'':'hidden'}>${icons.pin}<span>${esc(local)}</span></span>
            </div>
            <p class="c52-perfil-erro" id="c52-perfil-erro" role="status" hidden></p>
          </div>
        </div>
        <section class="c52-perfil-card" aria-labelledby="c52-identidade-title">
          <div class="c52-perfil-secao"><span>${icons.profile}</span><h3 id="c52-identidade-title">Informações pessoais</h3></div>
          <label>Nome completo<input name="nome" required maxlength="60" autocomplete="name" value="${esc(pf.nome)}" placeholder="Seu nome"></label>
          <label>Status<input name="status" maxlength="80" value="${esc(pf.status)}" placeholder="Ex.: Turno B · folga no sábado"></label>
        </section>
        <section class="c52-perfil-card" aria-labelledby="c52-trabalho-title">
          <div class="c52-perfil-secao"><span>${icons.work}</span><h3 id="c52-trabalho-title">Empresa e localização</h3></div>
          <label>Empresa<input name="empresa" required maxlength="80" autocomplete="organization" value="${esc(pf.empresa)}" placeholder="Ex.: Logística Serra"></label>
          <div class="c52-dupla"><label>Cidade<input name="cidade" required maxlength="60" autocomplete="address-level2" value="${esc(pf.cidade)}" placeholder="Nova Iguaçu"></label>
          <label>UF<input name="uf" required maxlength="2" autocomplete="address-level1" value="${esc(pf.uf)}" placeholder="RJ"></label></div>
          <label>Código da empresa<input name="codigo" maxlength="40" value="${esc(pf.codigoEmpresa)}" placeholder="Ex.: SERRA-2026"></label>
          <p class="c52-nota">O convite precisa da aprovação do administrador da empresa.</p>
        </section>
        <section class="c52-perfil-card c52-privacidade" aria-labelledby="c52-privacidade-title">
          <div class="c52-perfil-secao"><span>${icons.shield}</span><h3 id="c52-privacidade-title">Privacidade</h3></div>
          <label class="c52-perfil-opcao"><span><strong>Mostrar online</strong><small>Exibir sua disponibilidade aos colegas.</small></span><input type="checkbox" role="switch" name="presenca" ${pf.presenca === 'online' ? 'checked' : ''}></label>
          <label class="c52-perfil-opcao"><span><strong>Confirmação de leitura</strong><small>Mostrar quando você leu uma mensagem.</small></span><input type="checkbox" role="switch" name="recibo" ${pf.reciboLeitura ? 'checked' : ''}></label>
        </section>
        <div class="c52-perfil-acoes"><button type="submit" class="c52-btn largo">${icons.check} Salvar perfil</button>
        ${!pf.configurado ? '<button type="button" class="c52-btn-sec largo" data-acao="pular-perfil">Ver o chat primeiro</button>' : ''}</div>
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
    const telaAntiga = app.querySelector<HTMLElement>('.c52-screen');
    const paginaAntiga = app.querySelector<HTMLElement>('.c52-pagina');
    const scrollPagina = telaAntiga?.scrollTop || paginaAntiga?.scrollTop || 0;
    const mesmaVista = root?.dataset.vistaAtual === vista;
    if (root?.classList.contains('c52-list-open')) {
      scrollLista = telaAntiga?.scrollTop || app.querySelector<HTMLElement>('.c52-drawer')?.scrollTop || 0;
    }
    const msgsEl = app.querySelector<HTMLElement>('#c52-msgs');
    const scrollAntigo = msgsEl ? msgsEl.scrollTop : 0;
    const noFim = !msgsEl || msgsEl.scrollHeight - msgsEl.clientHeight - scrollAntigo < 56;
    if (!ativo()) return;
    limparAudio();
    const textoAntigo = rascunhos.get(conversaId) ?? '';
    const campoAntigo=app.querySelector<HTMLTextAreaElement>('#c52-texto');
    const focoTexto = document.activeElement === campoAntigo && !!campoAntigo;
    const selecao = campoAntigo ? [campoAntigo.selectionStart, campoAntigo.selectionEnd] : null;
    const corpo = vista === 'chat' ? (conversaAberta ? vistaChatHTML() : '<section class="c52-empty-chat"><div>✳</div><h2>Suas conversas</h2><p>Escolha um colega ou grupo para começar.</p></section>') : vista === 'pessoas' ? vistaPessoasHTML() : vista === 'perfil' ? vistaPerfilHTML() : vistaModeracaoHTML();
    app.innerHTML = `<div class="c52 ${vista==='chat'?(conversaAberta?'c52-conversation-open':'c52-list-open'):'c52-page-open'}" data-versao="${VERSAO_COMUNIDADE}" data-vista-atual="${vista}">
      <div class="c52-screen"><header class="c52-topo">
        <button type="button" class="c52-icone-btn" data-acao="voltar" aria-label="Voltar ao Escala Fácil">${icons.back}</button>
        <div class="c52-topo-titulo"><strong>Chat CLT</strong><span>Prévia privada · dados fictícios</span></div>
        ${avatarHTML(estado.perfil.nome, estado.perfil.foto, estado.perfil.presenca)}
      </header>
      <div class="c52-corpo">${drawerHTML()}<main class="c52-main">${corpo}</main></div></div>
      <nav class="c52-nav" aria-label="Chat CLT">
        <button type="button" class="${vista === 'chat' ? 'ativo' : ''}" data-vista="chat">${icons.chat}<span>Conversas</span>${totalNaoLidas() ? `<span class="c52-badge">${totalNaoLidas()}</span>` : ''}</button>
        <button type="button" class="${vista === 'pessoas' ? 'ativo' : ''}" data-vista="pessoas">${icons.people}<span>Pessoas</span></button>
        <button type="button" class="${vista === 'perfil' ? 'ativo' : ''}" data-vista="perfil">${icons.profile}<span>Perfil</span></button>
        <button type="button" class="${vista === 'moderacao' ? 'ativo' : ''}" data-vista="moderacao">${icons.shield}<span>Moderação</span>${estado.pedidos.length + estado.denuncias.filter((d) => !d.resolvida).length ? `<span class="c52-badge">${estado.pedidos.length + estado.denuncias.filter((d) => !d.resolvida).length}</span>` : ''}</button>
      </nav>
      ${toast ? `<div class="c52-toast" role="status">${esc(toast)}</div>` : ''}
      <div id="c52-sheet"></div>
    </div>`;
    root = app.firstElementChild as HTMLElement;
    sincronizarViewport();
    const novoMsgs = app.querySelector<HTMLElement>('#c52-msgs');
    
    const campo = app.querySelector<HTMLTextAreaElement>('#c52-texto');
    if (campo && textoAntigo) campo.value = textoAntigo;
    ligar();
    atualizarBarraGravacao();
    if (campo && focoTexto && !emojiAberto) {
      campo.focus({preventScroll:true});
      if(selecao) campo.setSelectionRange(selecao[0],selecao[1]);
    }
    const telaNova = app.querySelector<HTMLElement>('.c52-screen');
    if (vista==='chat' && !conversaAberta) {
      const alvo = matchMedia('(max-width:899px)').matches ? telaNova : app.querySelector<HTMLElement>('.c52-drawer');
      if (alvo) alvo.scrollTop = scrollLista;
    } else if (vista!=='chat' && manterScroll && mesmaVista) {
      const alvo = matchMedia('(max-width:899px)').matches ? telaNova : app.querySelector<HTMLElement>('.c52-pagina');
      if (alvo) alvo.scrollTop = scrollPagina;
    }
    if (novoMsgs) novoMsgs.scrollTop = manterScroll && !noFim ? scrollAntigo : novoMsgs.scrollHeight;
  }

  function atualizarConversa(irAoFim = false) {
    if (!ativo()) return;
    const msgs = app.querySelector<HTMLElement>('#c52-msgs');
    if (!msgs || !conversaAberta || vista !== 'chat') { render(true); return; }
    const topo = msgs.scrollTop;
    const noFim = msgs.scrollHeight - msgs.clientHeight - topo < 56;
    // Reconciliar mensagens sem desmontar o áudio em reprodução.
    const modelo=document.createElement('template');modelo.innerHTML=mensagensHTML();
    let cursor=msgs.firstElementChild;
    for(const novo of Array.from(modelo.content.children)){
      const id=(novo as HTMLElement).dataset.msg;
      const igual=cursor && (id ? (cursor as HTMLElement).dataset.msg===id :
        !((cursor as HTMLElement).dataset.msg) && cursor.className===novo.className&&cursor.textContent===novo.textContent);
      if(igual&&cursor){
        const horaNova=novo.querySelector('.c52-msg-hora');const horaAtual=cursor.querySelector('.c52-msg-hora');
        if(horaNova&&horaAtual)horaAtual.innerHTML=horaNova.innerHTML;
        cursor=cursor.nextElementSibling;
      }else{
        msgs.insertBefore(novo,cursor);
        ligarMensagens(novo);
      }
    }
    while(cursor){const proximo=cursor.nextElementSibling;cursor.remove();cursor=proximo;}
    const indicador = app.querySelector<HTMLElement>('.c52-digitando');
    if (indicador) indicador.textContent = digitando;
    const enviarBtn = app.querySelector<HTMLButtonElement>('.c52-enviar');
    if (enviarBtn) { enviarBtn.disabled = enviando||gravacao!=='idle'; enviarBtn.innerHTML = enviando ? '…' : icons.send; }
    atualizarBarraGravacao();
    // Atualiza a lista em desktop sem desmontar o composer focado.
    const drawer = app.querySelector<HTMLElement>('.c52-drawer');
    if (drawer && !drawer.contains(document.activeElement)) {
      const scroll = drawer.scrollTop;
      drawer.outerHTML = drawerHTML();
      const novo = app.querySelector<HTMLElement>('.c52-drawer');
      if (novo) {
        ligarNavegacao(novo);
        ligarBuscaConversa(novo);
        ligarAcoes(novo);
        novo.scrollTop=scroll;
      }
    }
    msgs.scrollTop = irAoFim || noFim ? msgs.scrollHeight : topo;
  }

  function alternarEmoji(aberto: boolean) {
    if(aberto&&gravacao!=='idle')return;
    if(aberto)alternarAnexos(false);
    emojiAberto=aberto;
    const painel=app.querySelector<HTMLElement>('#c52-emoji-panel');
    const botao=app.querySelector<HTMLButtonElement>('[data-acao="emoji"]');
    const campo=app.querySelector<HTMLTextAreaElement>('#c52-texto');
    const msgs=app.querySelector<HTMLElement>('#c52-msgs');
    const noFim=!!msgs && msgs.scrollHeight-msgs.clientHeight-msgs.scrollTop<56;
    if (aberto && campo && document.activeElement===campo) campo.blur();
    if (painel) painel.hidden=!aberto;
    botao?.setAttribute('aria-expanded',String(aberto));
    if (noFim && msgs) msgs.scrollTop=msgs.scrollHeight;
    agendarViewport();
  }

  function alternarAnexos(aberto:boolean){
    if(aberto&&gravacao!=='idle')return;
    anexosAbertos=aberto;
    if(aberto&&emojiAberto)alternarEmoji(false);
    const menu=app.querySelector<HTMLElement>('#c52-anexos-menu');
    if(menu)menu.hidden=!aberto;
    app.querySelector('[data-acao="anexos"]')?.setAttribute('aria-expanded',String(aberto));
    agendarViewport();
  }

  function mostrarToast(texto: string) {
    toast = texto; render(true);
    depois(() => { if (toast === texto) { toast = ''; app.querySelector('.c52-toast')?.remove(); } }, 3600);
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

  async function lerArquivo(f: File): Promise<string> {
    if (f.size > 2 * 1024 * 1024 || !/^(image\/(jpeg|png|webp|gif)|audio\/[a-z0-9.+-]+)$/i.test(f.type)) {
      mostrarToast('Use imagem ou áudio de até 2 MB.'); return '';
    }
    return new Promise(resolve => {
      const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.onerror=()=>resolve(''); r.readAsDataURL(f);
    });
  }

  async function enviar(texto: string) {
    if (!ativo() || enviando || gravacao!=='idle') return;
    if (!texto.trim() && !anexoFoto && !anexoAudio) return;
    const pf = estado.perfil;
    const msg: Msg = {
      id: crypto.randomUUID(), conversa: conversaId, autorId: meuId, nome: pf.nome || ctx.nome,
      empresa: pf.empresa || 'Minha empresa', cidade: pf.cidade || '—', uf: pf.uf || 'RJ',
      foto: pf.foto, texto: texto.trim(), imagem: anexoFoto || undefined,
      audio: anexoAudio || undefined, duracaoAudio:anexoAudio?anexoAudioDuracao:undefined, ts: Date.now(), lida: false,
    };
    const destino = conversaId; rascunhos.delete(destino);
    msg.enviando=true; enviando=true; estado.mensagens.push(msg); anexoFoto=''; anexoAudio=''; anexoAudioDuracao=0; limparPreviaAudio(); salvar();
    const campo=app.querySelector<HTMLTextAreaElement>('#c52-texto');
    if(campo){campo.value='';ajustarCampo(campo);}
    app.querySelectorAll('.c52-anexo').forEach(el=>el.remove());alternarAnexos(false);
    alternarEmoji(false); atualizarConversa(true);
    depois(()=>{msg.enviando=false;enviando=false;salvar();atualizarConversa();},350);
    const outro = pessoaDM() ?? PESSOAS.find(p=>p.presenca==='online'&&!estado.bloqueados.includes(p.id));
    if (outro && !estado.bloqueados.includes(outro.id)) {
      depois(() => { if(conversaId===destino && conversaAberta) { digitando=`${outro.nome} está digitando…`;const indicador=app.querySelector('.c52-digitando');if(indicador)indicador.textContent=digitando; } },700);
      depois(() => {
        if(conversaId===destino) digitando='';
        if (estado.bloqueados.includes(outro.id)) {atualizarConversa();return;}
        msg.lida=true;
        estado.mensagens.push({id:crypto.randomUUID(), conversa:destino, autorId:outro.id,nome:outro.nome,empresa:outro.empresa,cidade:outro.cidade,uf:outro.uf,foto:outro.foto,texto:'Recebido! (resposta da demonstração)',ts:Date.now(),lida:true});
        if(conversaId!==destino||vista!=='chat'||!conversaAberta) estado.naoLidas[destino]=(estado.naoLidas[destino]??0)+1;
        salvar();atualizarConversa();
      },1800);
    }
  }

  function abrirConversa(id: string) {
    limparAnexos();conversaId=id; conversaAberta=true; vista='chat'; digitando='';
    estado.naoLidas[id]=0;salvar();render();
  }

  function ligarNavegacao(escopo: ParentNode) {
    escopo.querySelectorAll<HTMLElement>('[data-vista]').forEach(b=>b.addEventListener('click',()=>{
      limparAnexos();vista=b.dataset.vista as typeof vista; conversaAberta=false;render();
    }));
    escopo.querySelectorAll<HTMLElement>('[data-filtro]').forEach(b=>b.addEventListener('click',()=>{filtro=b.dataset.filtro as typeof filtro;render(true);}));
    escopo.querySelectorAll<HTMLElement>('[data-conversa]').forEach(b=>b.addEventListener('click',()=>abrirConversa(b.dataset.conversa!)));
  }
  function ligar() {
    ligarNavegacao(app);
    ligarBuscaConversa(app);
    ligarMensagens(app);
    const buscaEl = app.querySelector<HTMLInputElement>('#c52-busca');
    buscaEl?.addEventListener('input', () => {
      busca = buscaEl.value; render();
      const novo = app.querySelector<HTMLInputElement>('#c52-busca');
      novo?.focus({preventScroll:true});
    });
    app.querySelector('#c52-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const campo = app.querySelector<HTMLTextAreaElement>('#c52-texto');
      void enviar(campo?.value ?? '');
    });
    const mic=app.querySelector<HTMLButtonElement>('.c52-microfone');if(mic)ligarMicrofone(mic);
    const campoTxt=app.querySelector<HTMLTextAreaElement>('#c52-texto');
    const ajustar=()=>{if(campoTxt)ajustarCampo(campoTxt);};
    campoTxt?.addEventListener('input',()=>{rascunhos.set(conversaId,campoTxt.value);ajustar();atualizarBarraGravacao();}); ajustar();
    campoTxt?.addEventListener('focus',()=>{if(emojiAberto)alternarEmoji(false);if(anexosAbertos)alternarAnexos(false);agendarViewport();});
    campoTxt?.addEventListener('blur',agendarViewport);
    app.querySelector('.c52-enviar')?.addEventListener('mousedown',e=>{if(document.activeElement===campoTxt)e.preventDefault();});
    campoTxt?.addEventListener('keydown',(e)=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();void enviar(campoTxt.value);}});
    app.querySelectorAll<HTMLElement>('[data-emoji]').forEach(b=>b.addEventListener('click',()=>{
      const campo=app.querySelector<HTMLTextAreaElement>('#c52-texto');
      if(!campo)return;
      const emoji=b.dataset.emoji??'';
      const inicio=campo.selectionStart, fim=campo.selectionEnd;
      if(campo.value.length-(fim-inicio)+emoji.length>campo.maxLength)return;
      campo.setRangeText(emoji,inicio,fim,'end');
      campo.dispatchEvent(new Event('input'));
    }));
    app.querySelector<HTMLAudioElement>('.c52-previa-audio audio')?.addEventListener('loadedmetadata',e=>{
      const audio=e.currentTarget as HTMLAudioElement;
      if(Number.isFinite(audio.duration)&&audio.duration>0)anexoAudioDuracao=Math.round(audio.duration);
    });
    const fotoEl = app.querySelector<HTMLInputElement>('#c52-foto');
    fotoEl?.addEventListener('change', async () => {
      const f = fotoEl.files?.[0]; if (!f) return;
      const destino=conversaId; const url=await lerArquivo(f); if(!estaNaConversa(destino)||gravacao!=='idle'||!url)return; anexoFoto=url; anexosAbertos=false;render(true);
    });
    const audioEl = app.querySelector<HTMLInputElement>('#c52-audio-file');
    audioEl?.addEventListener('change', async () => {
      const f = audioEl.files?.[0]; if (!f) return;
      const destino=conversaId; const url=await lerArquivo(f); if(!estaNaConversa(destino)||gravacao!=='idle'||!url)return; if(!prepararAnexoAudio(url)){mostrarToast('Formato de áudio inválido.');return;}anexosAbertos=false;render(true);
    });
    const formPerfil = app.querySelector<HTMLFormElement>('#c52-perfil-form');
    const atualizarPerfilVisual = () => {
      if (!formPerfil) return;
      const dados = new FormData(formPerfil);
      const nome = String(dados.get('nome')||'').trim() || ctx.nome;
      const status = String(dados.get('status')||'').trim();
      const empresa = String(dados.get('empresa')||'').trim();
      const local = [String(dados.get('cidade')||'').trim(),String(dados.get('uf')||'').trim().toUpperCase()].filter(Boolean).join(' / ');
      const online = dados.has('presenca');
      const nomeEl = formPerfil.querySelector<HTMLElement>('#c52-perfil-nome');
      if(nomeEl)nomeEl.textContent=nome;
      const avatar = formPerfil.querySelector('.c52-perfil-foto .c52-avatar');
      if(avatar)avatar.outerHTML=avatarHTML(nome,estado.perfil.foto,online?'online':'ausente','grande');
      const statusEl=formPerfil.querySelector<HTMLElement>('#c52-perfil-status');
      if(statusEl){statusEl.textContent=status;statusEl.hidden=!status;}
      const presencaEl=formPerfil.querySelector<HTMLElement>('#c52-perfil-presenca');
      if(presencaEl){presencaEl.dataset.online=String(online);presencaEl.querySelector('span')!.textContent=online?'Online':'Ausente';}
      for(const [id,valor] of [['c52-perfil-empresa',empresa],['c52-perfil-local',local]]){
        const el=formPerfil.querySelector<HTMLElement>('#'+id);
        if(el){el.hidden=!valor;el.querySelector('span')!.textContent=valor;}
      }
      const meta=formPerfil.querySelector<HTMLElement>('#c52-perfil-meta');if(meta)meta.hidden=!empresa&&!local;
    };
    formPerfil?.addEventListener('input', e=>{if((e.target as HTMLInputElement).type!=='file')atualizarPerfilVisual();});
    const perfilFoto = app.querySelector<HTMLInputElement>('#c52-perfil-foto');
    perfilFoto?.addEventListener('change', async () => {
      const f = perfilFoto.files?.[0]; if (!f) return;
      const erro=formPerfil?.querySelector<HTMLElement>('#c52-perfil-erro');
      if(!/^image\/(jpeg|png|webp|gif)$/i.test(f.type)||f.size>2*1024*1024){
        if(erro){erro.textContent='Escolha uma imagem JPG, PNG, WebP ou GIF de até 2 MB.';erro.hidden=false;}
        perfilFoto.value='';return;
      }
      const url=await lerArquivo(f);
      if(!ativo()||vista!=='perfil'||!formPerfil?.isConnected||!url)return;
      estado.perfil.foto=url;salvar();atualizarPerfilVisual();if(erro)erro.hidden=true;perfilFoto.value='';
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
      vista = 'chat'; mostrarToast('Perfil salvo. Você já aparece identificado no chat.');
    });
    ligarAcoes(app);
  }
  function ligarAcoes(escopo: ParentNode) {
    escopo.querySelectorAll<HTMLElement>('[data-acao]').forEach((b) => b.addEventListener('click', () => void acao(b)));
  }
  function ligarBuscaConversa(escopo: ParentNode) {
    const buscaConvEl=escopo.querySelector<HTMLInputElement>('#c52-busca-conv');
    buscaConvEl?.addEventListener('input',()=>{buscaConv=buscaConvEl.value;render(true);
      const novo=app.querySelector<HTMLInputElement>('#c52-busca-conv');novo?.focus({preventScroll:true});});
  }
  function ligarMensagens(escopo: ParentNode) {
    escopo.querySelectorAll<HTMLButtonElement>('[data-audio-play]').forEach(btn=>{
      const audio=btn.parentElement?.querySelector('audio');
      const mensagem=estado.mensagens.find(m=>m.id===audio?.dataset.audioId);
      const dados=mensagem?.audio;
      if(audio && dados) {
        const blob=decodificarAudio(dados);
        if(blob){const url=URL.createObjectURL(blob);urlsAudio.add(url);audio.src=url;}
      }
      const tempo=btn.parentElement?.querySelector('.c52-audio-tempo');
      const fmt=(t:number)=>`${Math.floor(t/60)}:${String(Math.floor(t%60)).padStart(2,'0')}`;
      audio?.addEventListener('loadedmetadata',()=>{if(tempo&&isFinite(audio.duration))tempo.textContent=fmt(audio.duration);});
      audio?.addEventListener('timeupdate',()=>{if(tempo)tempo.textContent=fmt(audio.currentTime);
        const barras=btn.parentElement?.querySelectorAll('.c52-onda i'); const duracao=Number.isFinite(audio.duration)?audio.duration:(mensagem?.duracaoAudio??0);const frac=duracao?audio.currentTime/duracao:0;
        barras?.forEach((bar,i)=>bar.classList.toggle('tocada',i/barras.length<=frac));});
      const atualizarPlayer=(tocando:boolean)=>{
        btn.innerHTML=tocando?icons.pause:icons.play;
        btn.setAttribute('aria-label',tocando?'Pausar áudio':'Ouvir áudio');
        btn.setAttribute('aria-pressed',String(tocando));
      };
      audio?.addEventListener('playing',()=>atualizarPlayer(true));
      audio?.addEventListener('ended',()=>atualizarPlayer(false));
      audio?.addEventListener('pause',()=>atualizarPlayer(false));
      audio?.addEventListener('error',()=>atualizarPlayer(false));
      btn.addEventListener('click',()=>{if(!audio)return;
        app.querySelectorAll('audio').forEach(a=>{if(a!==audio)a.pause();});
        if(audio.paused){void audio.play().catch(()=>{atualizarPlayer(false);mostrarToast('Não foi possível reproduzir o áudio.');});}else{audio.pause();}});
    });
    if(escopo!==app)ligarAcoes(escopo);
  }

  async function acao(b: HTMLElement) {
    const tipo = b.dataset.acao; const id = b.dataset.id ?? '';
    if (tipo === 'voltar') { encerrado=true; pararViewport(); ctx.voltar(); }
    else if (tipo === 'abrir-drawer') { limparAnexos();conversaAberta=false; render(true); }
    else if (tipo === 'fechar-drawer') { limparAnexos();conversaAberta=false; render(true); }
    else if (tipo === 'regras') sheetRegras();
    else if (tipo === 'emoji') { alternarEmoji(!emojiAberto); }
    else if (tipo === 'pular-perfil') { vista = 'chat'; render(); }
    else if (tipo === 'entrar-empresa') { limparAnexos();vista = 'perfil'; conversaAberta=false; mostrarToast('Informe o código da empresa no perfil. O admin aprova a entrada.'); }
    else if (tipo === 'dm') { abrirConversa(`dm:${id}`); }
    else if (tipo === 'anexos') { alternarAnexos(!anexosAbertos); }
    else if (tipo === 'arquivo-foto') { alternarAnexos(false);app.querySelector<HTMLInputElement>('#c52-foto')?.click(); }
    else if (tipo === 'arquivo-audio') { alternarAnexos(false);app.querySelector<HTMLInputElement>('#c52-audio-file')?.click(); }
    else if (tipo === 'travar-gravacao') { travarGravacao(); }
    else if (tipo === 'cancelar-gravacao') { cancelarCaptura();atualizarBarraGravacao(); }
    else if (tipo === 'remover-foto') { anexoFoto='';render(true); }
    else if (tipo === 'remover-audio') { anexoAudio='';limparPreviaAudio();render(true); }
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
    }
  }

  render();
  iniciarViewport();
}
