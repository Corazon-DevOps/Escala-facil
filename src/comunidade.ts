// Comunidade CLT — área social do Escala Fácil (rollout silencioso, só admin
// por enquanto). Feed, bate-papo em tempo real e quadro de trocas & caronas.
//
// Degradação graciosa: na entrada sondamos `comunidade_posts`. Se a tabela
// ainda não existe (migração não aplicada) ou o Supabase não está
// configurado, a tela roda em modo DEMONSTRAÇÃO com colegas fictícios
// rotulados, tudo funcionando localmente (localStorage). Com as tabelas
// vivas, vira LIVE: CRUD + realtime (postgres_changes, Presence, Broadcast).
import './comunidade.css';
import { supabase } from './supabase';
import {
  infoDoDia,
  diasAteFolga,
  hoje,
  formatarDia,
  parseData,
  type Escala,
} from './escala';
import type { RealtimeChannel, Session } from '@supabase/supabase-js';

export const VERSAO_COMUNIDADE = 'comunidade-v51-compacto-foto-status';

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

// ---------- tipos ----------

type Categoria = 'geral' | 'folga' | 'troca' | 'carona';
type Aba = 'feed' | 'chat' | 'quadro' | 'denuncias';
type Canal = 'geral' | 'A' | 'B' | 'C' | 'ADM';
type AlvoTipo = 'post' | 'mensagem' | 'comentario' | 'perfil';

interface DadosPost {
  tipo?: string;
  opcoes?: string[];
  data?: string;
  turno?: string;
  status?: string;
  aceito_por_nome?: string | null;
  aceito_por_id?: string | null;
  rota?: string;
  horario?: string;
  vagas?: number;
  reservas?: string[];
  imagem?: string;
}

interface Post {
  id: string;
  autor_id: string;
  autor_nome: string;
  autor_turma: string | null;
  categoria: Categoria;
  texto: string;
  dados: DadosPost | null;
  created_at: string;
}

interface Comentario {
  id: string;
  post_id: string;
  autor_id: string;
  autor_nome: string;
  autor_turma: string | null;
  texto: string;
  created_at: string;
}

interface Mensagem {
  id: string;
  canal: Canal;
  autor_id: string;
  autor_nome: string;
  autor_turma: string | null;
  texto: string;
  created_at: string;
}

interface Reacao {
  alvo_tipo: 'post' | 'mensagem';
  alvo_id: string;
  autor_id: string;
  emoji: string;
}

interface Voto {
  post_id: string;
  autor_id: string;
  opcao: number;
}

interface Denuncia {
  id: string;
  autor_id: string;
  alvo_tipo: string;
  alvo_id: string;
  motivo: string;
  created_at: string;
  /** só no demo/local: resumo legível do alvo */
  alvo_resumo?: string;
}

interface Pessoa {
  id: string;
  nome: string;
  turma: string | null;
  folgaHoje: boolean | null;
  proximaFolgaDias: number | null;
  online: boolean;
}

interface StatusItem {
  id: string;
  autor_id: string;
  autor_nome: string;
  autor_turma: string | null;
  texto: string;
  imagem?: string;
  fundo: number;
  created_at: string;
}

interface DadosDemo {
  posts: Post[];
  comentarios: Comentario[];
  mensagens: Mensagem[];
  reacoes: Reacao[];
  votos: Voto[];
  denuncias: Denuncia[];
}

// ---------- helpers puros ----------

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

const EMOJIS = ['❤️', '🔥', '👏', '😂'];
const ROTULO_CATEGORIA: Record<Categoria, string> = {
  geral: 'Geral',
  folga: 'Folga',
  troca: 'Troca de turno',
  carona: 'Carona',
};
const CANAIS: Array<{ id: Canal; rotulo: string }> = [
  { id: 'geral', rotulo: 'Geral' },
  { id: 'A', rotulo: 'Turma A' },
  { id: 'B', rotulo: 'Turma B' },
  { id: 'C', rotulo: 'Turma C' },
  { id: 'ADM', rotulo: 'ADM' },
];

function novoId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `id-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

function iniciais(nome: string): string {
  const partes = nome.trim().split(/\s+/).filter(Boolean);
  if (!partes.length) return '?';
  const primeira = partes[0][0] ?? '?';
  const ultima = partes.length > 1 ? partes[partes.length - 1][0] ?? '' : '';
  return (primeira + ultima).toUpperCase();
}

function gradiente(id: string): number {
  let soma = 0;
  for (let i = 0; i < id.length; i++) soma += id.charCodeAt(i) * (i + 1);
  return soma % 8;
}

function rotuloTurma(turma: string | null): string | null {
  if (!turma) return null;
  return turma === 'ADM' ? 'ADM' : `Turma ${turma}`;
}

function tempoAtras(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  const min = Math.floor(ms / 60_000);
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.floor(h / 24);
  if (d === 1) return 'ontem';
  if (d < 7) return `há ${d} dias`;
  return formatarDia(new Date(iso));
}

function horaFmt(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function dataCurta(isoData: string): string {
  try {
    const d = parseData(isoData);
    const semana = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'][d.getDay()];
    return `${semana}, ${formatarDia(d)}`;
  } catch {
    return isoData;
  }
}

function isoDaqui(dias: number): string {
  const d = new Date();
  d.setDate(d.getDate() + dias);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dia = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${dia}`;
}

function lerJSON<T>(chave: string): T | null {
  try {
    const bruto = localStorage.getItem(chave);
    return bruto ? (JSON.parse(bruto) as T) : null;
  } catch {
    return null;
  }
}

function salvarJSON(chave: string, valor: unknown) {
  try {
    localStorage.setItem(chave, JSON.stringify(valor));
  } catch { /* sem storage: segue só nesta sessão */ }
}

// ---------- massa fictícia (modo demonstração) ----------

const PESSOAS_DEMO: Pessoa[] = [
  { id: 'demo-ana', nome: 'Ana Beatriz', turma: 'A', folgaHoje: true, proximaFolgaDias: 0, online: true },
  { id: 'demo-carlos', nome: 'Carlos Eduardo', turma: 'B', folgaHoje: false, proximaFolgaDias: 2, online: true },
  { id: 'demo-maria', nome: 'Maria Clara', turma: 'C', folgaHoje: true, proximaFolgaDias: 0, online: true },
  { id: 'demo-joao', nome: 'João Pedro', turma: 'A', folgaHoje: false, proximaFolgaDias: 4, online: false },
  { id: 'demo-fernanda', nome: 'Fernanda Lima', turma: 'ADM', folgaHoje: false, proximaFolgaDias: 1, online: true },
  { id: 'demo-rafael', nome: 'Rafael Souza', turma: 'B', folgaHoje: true, proximaFolgaDias: 0, online: true },
  { id: 'demo-juliana', nome: 'Juliana Castro', turma: 'C', folgaHoje: false, proximaFolgaDias: 3, online: false },
  { id: 'demo-marcos', nome: 'Marcos Vinícius', turma: 'A', folgaHoje: true, proximaFolgaDias: 0, online: false },
];

function semearDemo(): DadosDemo {
  const agora = Date.now();
  const atras = (min: number) => new Date(agora - min * 60_000).toISOString();
  const posts: Post[] = [
    {
      id: 'demo-post-troca-1', autor_id: 'demo-carlos', autor_nome: 'Carlos Eduardo', autor_turma: 'B',
      categoria: 'troca',
      texto: 'Pessoal, preciso trocar meu turno pra acompanhar minha filha numa consulta. Pago a troca na semana seguinte, combinamos direitinho.',
      dados: { tipo: 'troca', data: isoDaqui(3), turno: 'B', status: 'aberta', aceito_por_nome: null },
      created_at: atras(42),
    },
    {
      id: 'demo-post-enquete-1', autor_id: 'demo-ana', autor_nome: 'Ana Beatriz', autor_turma: 'A',
      categoria: 'geral',
      texto: 'Pra fechar a semana: qual é o melhor programa de folga?',
      dados: { tipo: 'enquete', opcoes: ['Churrasco com a família', 'Praia / piscina', 'Dormir até tarde', 'Futebol com a turma'] },
      created_at: atras(95),
    },
    {
      id: 'demo-post-folga-1', autor_id: 'demo-maria', autor_nome: 'Maria Clara', autor_turma: 'C',
      categoria: 'folga',
      texto: 'Primeiro dia de folga depois da sequência longa. Café sem pressa, celular no silencioso e zero despertador. Quem mais tá de folga hoje?',
      dados: { imagem: '/media/folga-cartoon-poster.jpg' },
      created_at: atras(160),
    },
    {
      id: 'demo-post-carona-1', autor_id: 'demo-rafael', autor_nome: 'Rafael Souza', autor_turma: 'B',
      categoria: 'carona',
      texto: 'Saio de carro amanhã cedinho e tenho lugar sobrando. Quem quiser, só reservar aqui que a gente combina o ponto.',
      dados: { tipo: 'carona', rota: 'Centro → Portaria principal', horario: '05:40', vagas: 3, status: 'aberta', reservas: ['Juliana Castro'] },
      created_at: atras(230),
    },
    {
      id: 'demo-post-geral-1', autor_id: 'demo-fernanda', autor_nome: 'Fernanda Lima', autor_turma: 'ADM',
      categoria: 'geral',
      texto: 'Dica de quem já sofreu: deixem a marmita pronta na véspera. Acordar no turno da madrugada e só pegar a bolsa muda o dia inteiro.',
      dados: null,
      created_at: atras(320),
    },
    {
      id: 'demo-post-troca-2', autor_id: 'demo-joao', autor_nome: 'João Pedro', autor_turma: 'A',
      categoria: 'troca',
      texto: 'Alguém da turma A topa trocar comigo? Preciso resolver um documento no centro e o horário só tem nesse dia.',
      dados: { tipo: 'troca', data: isoDaqui(5), turno: 'A', status: 'aceita', aceito_por_nome: 'Marcos Vinícius' },
      created_at: atras(520),
    },
    {
      id: 'demo-post-carona-2', autor_id: 'demo-juliana', autor_nome: 'Juliana Castro', autor_turma: 'C',
      categoria: 'carona',
      texto: 'Volta do turno da noite: saio da portaria e passo pelo bairro alto. Duas vagas.',
      dados: { tipo: 'carona', rota: 'Portaria principal → Bairro Alto', horario: '23:45', vagas: 2, status: 'aberta', reservas: [] },
      created_at: atras(700),
    },
    {
      id: 'demo-post-folga-2', autor_id: 'demo-marcos', autor_nome: 'Marcos Vinícius', autor_turma: 'A',
      categoria: 'folga',
      texto: 'Folga emendada é outro nível de felicidade. Três dias pra recarregar e voltar zerado.',
      dados: null,
      created_at: atras(900),
    },
  ];
  const comentarios: Comentario[] = [
    { id: 'demo-com-1', post_id: 'demo-post-troca-1', autor_id: 'demo-ana', autor_nome: 'Ana Beatriz', autor_turma: 'A', texto: 'Carlos, se ninguém da B puder, me chama que a gente vê um jeito.', created_at: atras(30) },
    { id: 'demo-com-2', post_id: 'demo-post-troca-1', autor_id: 'demo-carlos', autor_nome: 'Carlos Eduardo', autor_turma: 'B', texto: 'Valeu, Ana! Te aviso até amanhã.', created_at: atras(25) },
    { id: 'demo-com-3', post_id: 'demo-post-folga-1', autor_id: 'demo-rafael', autor_nome: 'Rafael Souza', autor_turma: 'B', texto: 'Eu também! Hoje é dia de não fazer absolutamente nada.', created_at: atras(140) },
    { id: 'demo-com-4', post_id: 'demo-post-geral-1', autor_id: 'demo-maria', autor_nome: 'Maria Clara', autor_turma: 'C', texto: 'Assino embaixo. Marmita pronta = manhã em paz.', created_at: atras(300) },
  ];
  const mensagens: Mensagem[] = [
    { id: 'demo-msg-1', canal: 'geral', autor_id: 'demo-fernanda', autor_nome: 'Fernanda Lima', autor_turma: 'ADM', texto: 'Bom dia, pessoal! Semana nova, escala nova. Como tá a energia aí?', created_at: atras(58) },
    { id: 'demo-msg-2', canal: 'geral', autor_id: 'demo-carlos', autor_nome: 'Carlos Eduardo', autor_turma: 'B', texto: 'Bom dia! Aqui a turma B tá firme, faltam dois dias pra folga.', created_at: atras(55) },
    { id: 'demo-msg-3', canal: 'geral', autor_id: 'demo-ana', autor_nome: 'Ana Beatriz', autor_turma: 'A', texto: 'Eu tô de folga hoje e já votei na enquete do feed 😄', created_at: atras(50) },
    { id: 'demo-msg-4', canal: 'geral', autor_id: 'demo-maria', autor_nome: 'Maria Clara', autor_turma: 'C', texto: 'Quem for de carona amanhã cedinho, o Rafael abriu vagas no quadro de trocas & caronas.', created_at: atras(44) },
    { id: 'demo-msg-5', canal: 'A', autor_id: 'demo-ana', autor_nome: 'Ana Beatriz', autor_turma: 'A', texto: 'Turma A, alguém confirma o horário do ônibus de amanhã?', created_at: atras(120) },
    { id: 'demo-msg-6', canal: 'A', autor_id: 'demo-marcos', autor_nome: 'Marcos Vinícius', autor_turma: 'A', texto: 'Mesmo horário de sempre. Eu pego no ponto da praça.', created_at: atras(115) },
    { id: 'demo-msg-7', canal: 'B', autor_id: 'demo-rafael', autor_nome: 'Rafael Souza', autor_turma: 'B', texto: 'B, amanhã eu levo o café da garrafa grande. Quem traz o bolo?', created_at: atras(90) },
    { id: 'demo-msg-8', canal: 'B', autor_id: 'demo-carlos', autor_nome: 'Carlos Eduardo', autor_turma: 'B', texto: 'Eu levo. Cenoura com chocolate, como sempre.', created_at: atras(86) },
    { id: 'demo-msg-9', canal: 'C', autor_id: 'demo-maria', autor_nome: 'Maria Clara', autor_turma: 'C', texto: 'C, madrugada tranquila por aqui. Boa folga pra quem sai hoje!', created_at: atras(200) },
    { id: 'demo-msg-10', canal: 'ADM', autor_id: 'demo-fernanda', autor_nome: 'Fernanda Lima', autor_turma: 'ADM', texto: 'Pessoal do ADM, reunião rápida amanhã depois do almoço.', created_at: atras(400) },
  ];
  const reacoes: Reacao[] = [
    { alvo_tipo: 'post', alvo_id: 'demo-post-folga-1', autor_id: 'demo-ana', emoji: '❤️' },
    { alvo_tipo: 'post', alvo_id: 'demo-post-folga-1', autor_id: 'demo-rafael', emoji: '❤️' },
    { alvo_tipo: 'post', alvo_id: 'demo-post-folga-1', autor_id: 'demo-marcos', emoji: '🔥' },
    { alvo_tipo: 'post', alvo_id: 'demo-post-geral-1', autor_id: 'demo-maria', emoji: '👏' },
    { alvo_tipo: 'post', alvo_id: 'demo-post-geral-1', autor_id: 'demo-joao', emoji: '👏' },
    { alvo_tipo: 'post', alvo_id: 'demo-post-geral-1', autor_id: 'demo-ana', emoji: '❤️' },
    { alvo_tipo: 'post', alvo_id: 'demo-post-enquete-1', autor_id: 'demo-carlos', emoji: '😂' },
    { alvo_tipo: 'mensagem', alvo_id: 'demo-msg-3', autor_id: 'demo-maria', emoji: '😂' },
    { alvo_tipo: 'mensagem', alvo_id: 'demo-msg-8', autor_id: 'demo-rafael', emoji: '🔥' },
  ];
  const votos: Voto[] = [
    { post_id: 'demo-post-enquete-1', autor_id: 'demo-ana', opcao: 0 },
    { post_id: 'demo-post-enquete-1', autor_id: 'demo-carlos', opcao: 2 },
    { post_id: 'demo-post-enquete-1', autor_id: 'demo-maria', opcao: 1 },
    { post_id: 'demo-post-enquete-1', autor_id: 'demo-rafael', opcao: 3 },
    { post_id: 'demo-post-enquete-1', autor_id: 'demo-fernanda', opcao: 0 },
    { post_id: 'demo-post-enquete-1', autor_id: 'demo-joao', opcao: 2 },
  ];
  const denuncias: Denuncia[] = [
    {
      id: 'demo-den-1', autor_id: 'demo-juliana', alvo_tipo: 'post', alvo_id: 'demo-post-geral-1',
      motivo: 'Outro', created_at: atras(180),
      alvo_resumo: 'Post de Fernanda Lima: “Dica de quem já sofreu: deixem a marmita pronta…”',
    },
  ];
  return { posts, comentarios, mensagens, reacoes, votos, denuncias };
}

function semearStatusDemo(): StatusItem[] {
  const agora = Date.now();
  const atras = (min: number) => new Date(agora - min * 60_000).toISOString();
  return [
    { id: 'status-ana-1', autor_id: 'demo-ana', autor_nome: 'Ana Beatriz', autor_turma: 'A', texto: 'Folga hoje ☀️ café sem pressa e zero despertador', fundo: 0, created_at: atras(38) },
    { id: 'status-ana-2', autor_id: 'demo-ana', autor_nome: 'Ana Beatriz', autor_turma: 'A', texto: 'Quem mais tá de folga? Bora marcar alguma coisa', fundo: 3, created_at: atras(36) },
    { id: 'status-maria-1', autor_id: 'demo-maria', autor_nome: 'Maria Clara', autor_turma: 'C', texto: 'Primeiro dia de folga depois da sequência longa 🙌', imagem: '/media/folga-cartoon-poster.jpg', fundo: 1, created_at: atras(95) },
    { id: 'status-rafael-1', autor_id: 'demo-rafael', autor_nome: 'Rafael Souza', autor_turma: 'B', texto: 'Amanhã cedinho tenho vaga de carona 🚗 chama no feed', fundo: 2, created_at: atras(150) },
    { id: 'status-carlos-1', autor_id: 'demo-carlos', autor_nome: 'Carlos Eduardo', autor_turma: 'B', texto: 'Faltam 2 dias pra folga. Contando as horas 😅', fundo: 4, created_at: atras(210) },
    { id: 'status-fernanda-1', autor_id: 'demo-fernanda', autor_nome: 'Fernanda Lima', autor_turma: 'ADM', texto: 'Marmita pronta na véspera = manhã em paz 🍱', fundo: 5, created_at: atras(300) },
    { id: 'status-marcos-1', autor_id: 'demo-marcos', autor_nome: 'Marcos Vinícius', autor_turma: 'A', texto: 'Folga emendada é outro nível de felicidade', fundo: 6, created_at: atras(420) },
  ];
}

const RESPOSTAS_DEMO = [
  'Boa! Aqui também tá tranquilo hoje.',
  'Verdade, concordo demais.',
  'Haha, bem isso mesmo.',
  'Alguém mais de folga amanhã?',
  'Valeu por avisar, pessoal!',
  'Depois me conta como foi.',
  'Aqui faltam dois dias pra folga, contando as horas.',
  'Isso aí, um dia de cada vez.',
];

// ---------- tela ----------

export async function telaComunidade(app: HTMLElement, ctx: ContextoComunidade): Promise<void> {
  const meuId = ctx.session.user.id;
  const meuNome = ctx.nome?.trim() || 'Você';
  const minhaTurma = ctx.turma;
  const infoHoje = ctx.escala ? infoDoDia(ctx.escala, hoje()) : null;
  const minhaFolgaHoje: boolean | null = infoHoje ? !infoHoje.trabalhando : null;
  const diasPraFolga: number | null = ctx.escala ? diasAteFolga(ctx.escala) : null;

  const chaveRegras = `escala-facil:comunidade-regras:${meuId}`;
  const chaveDemo = `escala-facil:comunidade-demo:${meuId}`;
  const chaveBloqueios = `escala-facil:comunidade-bloqueios:${meuId}`;
  const chaveStatus = `escala-facil:comunidade-status:${meuId}`;

  const estado = {
    ativo: true,
    carregando: true,
    modo: 'demo' as 'demo' | 'live',
    aceitou: false,
    suspenso: false,
    aba: 'feed' as Aba,
    filtro: 'tudo' as 'tudo' | Categoria,
    canal: (minhaTurma === 'A' || minhaTurma === 'B' || minhaTurma === 'C' || minhaTurma === 'ADM'
      ? minhaTurma
      : 'geral') as Canal,
    posts: [] as Post[],
    comentarios: [] as Comentario[],
    mensagens: [] as Mensagem[],
    reacoes: [] as Reacao[],
    votos: [] as Voto[],
    denuncias: [] as Denuncia[],
    bloqueados: new Set<string>(lerJSON<string[]>(chaveBloqueios) ?? []),
    presenca: new Map<string, Pessoa>(),
    mostrarStatus: lerJSON<boolean>(chaveStatus) ?? true,
    compCategoria: 'geral' as Categoria | 'enquete',
    compTurno: (minhaTurma === 'A' || minhaTurma === 'B' || minhaTurma === 'C' ? minhaTurma : 'A') as string,
    compVagas: 2,
    compOpcoesQtd: 2,
    rascunhos: {} as Record<string, string>,
    comentariosAbertos: new Set<string>(),
    menuAberto: null as string | null,
    pickerMsg: null as string | null,
    confirmarApagar: null as string | null,
    perfilAberto: null as Pessoa | null,
    denunciaAlvo: null as { tipo: AlvoTipo; id: string; resumo: string } | null,
    denunciaMotivo: 'Ofensa ou desrespeito',
    digitando: null as string | null,
    toast: null as string | null,
    rolarChat: false,
    publicando: false,
    compAberto: false,
    chatEntrando: false,
    salvos: new Set<string>(lerJSON<string[]>(`escala-facil:comunidade-salvos:${meuId}`) ?? []),
    compImagem: null as string | null,
    compImagemBlob: null as Blob | null,
    statusItens: [] as StatusItem[],
    statusVistos: new Set<string>(lerJSON<string[]>(`escala-facil:comunidade-status-vistos:${meuId}`) ?? []),
    statusViewer: null as { autorId: string; indice: number; pausado: boolean } | null,
    statusSheet: false,
    statusImagem: null as string | null,
    statusImagemBlob: null as Blob | null,
  };

  let canalRealtime: RealtimeChannel | null = null;
  const timers: number[] = [];
  let timerToast = 0;
  let timerDigitando = 0;
  let timerRecarregar = 0;
  let ultimoBroadcastDigitando = 0;
  let historicoChat = false; // empurramos #comunidade/bate-papo no history
  let historicoStatus = false;
  let timerStatus = 0;
  let statusInicio = 0;
  let statusRestante = 5000;

  const depois = (ms: number, fn: () => void) => {
    const t = window.setTimeout(() => { if (estado.ativo) fn(); }, ms);
    timers.push(t);
    return t;
  };

  function limpar() {
    estado.ativo = false;
    timers.forEach((t) => window.clearTimeout(t));
    window.clearTimeout(timerToast);
    window.clearTimeout(timerDigitando);
    window.clearTimeout(timerRecarregar);
    window.removeEventListener('beforeunload', limpar);
    window.removeEventListener('popstate', aoVoltarHistorico);
    document.body.classList.remove('comu-chat-aberto');
    document.body.classList.remove('comu-status-aberto');
    window.clearTimeout(timerStatus);
    if (canalRealtime && supabase) {
      const canal = canalRealtime;
      canalRealtime = null;
      try { void supabase.removeChannel(canal); } catch { /* já fechado */ }
    }
  }
  window.addEventListener('beforeunload', limpar);

  function toast(texto: string) {
    estado.toast = texto;
    render();
    window.clearTimeout(timerToast);
    timerToast = window.setTimeout(() => { estado.toast = null; render(); }, 3400);
  }

  function persistirDemo() {
    if (estado.modo !== 'demo') return;
    salvarJSON(chaveDemo, {
      posts: estado.posts,
      comentarios: estado.comentarios,
      mensagens: estado.mensagens,
      reacoes: estado.reacoes,
      votos: estado.votos,
      denuncias: estado.denuncias,
    } satisfies DadosDemo);
  }

  function persistirBloqueios() {
    salvarJSON(chaveBloqueios, [...estado.bloqueados]);
  }

  // ----- pessoas / presença -----

  function euPessoa(): Pessoa {
    return {
      id: meuId, nome: meuNome, turma: minhaTurma,
      folgaHoje: minhaFolgaHoje, proximaFolgaDias: diasPraFolga, online: true,
    };
  }

  function pessoaDe(id: string, nomeFallback: string, turmaFallback: string | null): Pessoa {
    if (id === meuId) return euPessoa();
    const demo = PESSOAS_DEMO.find((p) => p.id === id);
    if (demo && estado.modo === 'demo') return demo;
    const presente = estado.presenca.get(id);
    if (presente) return presente;
    return { id, nome: nomeFallback, turma: turmaFallback, folgaHoje: null, proximaFolgaDias: null, online: false };
  }

  function pessoasOnline(): Pessoa[] {
    if (estado.modo === 'demo') {
      return [euPessoa(), ...PESSOAS_DEMO.filter((p) => p.online && !estado.bloqueados.has(p.id))];
    }
    const lista = [...estado.presenca.values()].filter((p) => !estado.bloqueados.has(p.id));
    if (!lista.some((p) => p.id === meuId)) lista.unshift(euPessoa());
    return lista;
  }

  function totalOnline(): number {
    if (estado.modo === 'demo') return PESSOAS_DEMO.filter((p) => p.online).length + 1;
    return Math.max(1, estado.presenca.size);
  }

  function pessoasDeFolgaHoje(): Pessoa[] {
    const vistos = new Set<string>();
    const lista: Pessoa[] = [];
    const candidatas: Pessoa[] = estado.modo === 'demo'
      ? [euPessoa(), ...PESSOAS_DEMO]
      : [euPessoa(), ...estado.presenca.values()];
    for (const p of candidatas) {
      if (p.folgaHoje !== true || vistos.has(p.id) || estado.bloqueados.has(p.id)) continue;
      if (p.id === meuId && !estado.mostrarStatus) continue;
      vistos.add(p.id);
      lista.push(p);
    }
    return lista;
  }

  // ----- carga inicial / sonda -----

  async function sondarECarregar() {
    estado.aceitou = Boolean(lerJSON<string>(chaveRegras));
    if (!supabase) { entrarDemo(); return; }
    try {
      const sonda = await supabase.from('comunidade_posts').select('id').limit(1);
      if (sonda.error) { entrarDemo(); return; }
    } catch {
      entrarDemo();
      return;
    }
    estado.modo = 'live';
    await carregarLive();
    if (!estado.ativo) return;
    // perfil próprio: aceite prévio, suspensão e opt-in de status
    try {
      const { data } = await supabase
        .from('comunidade_perfis')
        .select('aceitou_regras_em, mostrar_status, suspenso')
        .eq('user_id', meuId)
        .maybeSingle();
      if (data) {
        const perfil = data as { aceitou_regras_em: string | null; mostrar_status: boolean | null; suspenso: boolean | null };
        if (perfil.aceitou_regras_em) estado.aceitou = true;
        if (typeof perfil.mostrar_status === 'boolean') estado.mostrarStatus = perfil.mostrar_status;
        estado.suspenso = Boolean(perfil.suspenso);
      }
    } catch { /* perfil ainda não existe: segue com o local */ }
    if (estado.aceitou && !estado.suspenso) {
      void sincronizarPerfil();
      ligarRealtime();
    }
    estado.carregando = false;
    render();
  }

  function entrarDemo() {
    estado.modo = 'demo';
    const salvo = lerJSON<DadosDemo>(chaveDemo);
    const dados = salvo && Array.isArray(salvo.posts) && Array.isArray(salvo.mensagens)
      ? salvo
      : semearDemo();
    estado.posts = dados.posts ?? [];
    estado.comentarios = dados.comentarios ?? [];
    estado.mensagens = dados.mensagens ?? [];
    estado.reacoes = dados.reacoes ?? [];
    estado.votos = dados.votos ?? [];
    estado.denuncias = dados.denuncias ?? [];
    // demo salvo antigo: garante um post com foto pra mostrar o formato
    const postFolga = estado.posts.find((post) => post.id === 'demo-post-folga-1');
    if (postFolga && !postFolga.dados?.imagem) {
      postFolga.dados = { ...(postFolga.dados ?? {}), imagem: '/media/folga-cartoon-poster.jpg' };
    }
    estado.statusItens = [
      ...(lerJSON<StatusItem[]>(`escala-facil:comunidade-meu-status:${meuId}`) ?? []),
      ...semearStatusDemo(),
    ];
    persistirDemo();
    estado.carregando = false;
    render();
    agendarDigitandoDemo();
  }


  /** RPCs gravam status 'aceito', aceito_nome/aceito_por e reservas como
   *  objetos {user_id,nome}; a UI usa 'aceita', aceito_por_* e nomes. */
  function normalizarDados(d: DadosPost | null | undefined): DadosPost {
    const dados = { ...(d ?? {}) } as DadosPost & Record<string, unknown>;
    if (dados.status === 'aceito') dados.status = 'aceita';
    if (!dados.aceito_por_nome && typeof dados.aceito_nome === 'string') dados.aceito_por_nome = dados.aceito_nome;
    if (!dados.aceito_por_id && typeof dados.aceito_por === 'string') dados.aceito_por_id = dados.aceito_por;
    if (Array.isArray(dados.reservas)) {
      dados.reservas = (dados.reservas as unknown[]).map((r) =>
        typeof r === 'string' ? r : String((r as { nome?: string })?.nome ?? 'Colega'));
    }
    return dados;
  }

  async function carregarLive() {
    if (!supabase) return;
    try {
      const [posts, comentarios, mensagens, reacoes, votos, bloqueios] = await Promise.all([
        supabase.from('comunidade_posts').select('*').order('created_at', { ascending: false }).limit(100),
        supabase.from('comunidade_comentarios').select('*').order('created_at', { ascending: true }).limit(500),
        supabase.from('comunidade_mensagens').select('*').order('created_at', { ascending: false }).limit(300),
        supabase.from('comunidade_reacoes').select('*').limit(1000),
        supabase.from('comunidade_votos').select('*').limit(1000),
        supabase.from('comunidade_bloqueios').select('bloqueado_id').eq('autor_id', meuId),
      ]);
      if (!estado.ativo) return;
      if (!posts.error && posts.data) {
        estado.posts = (posts.data as unknown as Post[]).map((post) => ({ ...post, dados: normalizarDados(post.dados) }));
      }
      if (!comentarios.error && comentarios.data) estado.comentarios = comentarios.data as unknown as Comentario[];
      if (!mensagens.error && mensagens.data) {
        estado.mensagens = (mensagens.data as unknown as Mensagem[]).slice().reverse();
      }
      if (!reacoes.error && reacoes.data) estado.reacoes = reacoes.data as unknown as Reacao[];
      if (!votos.error && votos.data) estado.votos = votos.data as unknown as Voto[];
      if (!bloqueios.error && bloqueios.data) {
        for (const b of bloqueios.data as unknown as Array<{ bloqueado_id: string }>) {
          estado.bloqueados.add(b.bloqueado_id);
        }
        persistirBloqueios();
      }
      try {
        const st = await supabase.from('comunidade_status').select('*')
          .order('created_at', { ascending: false }).limit(200);
        if (!st.error && st.data) {
          const limite = Date.now() - 24 * 3600_000;
          estado.statusItens = (st.data as unknown as StatusItem[])
            .filter((i) => new Date(i.created_at).getTime() > limite);
        }
      } catch { /* tabela de status ainda não existe: segue sem */ }
      if (ctx.souAdmin) {
        const den = await supabase
          .from('comunidade_denuncias')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(100);
        if (!den.error && den.data) estado.denuncias = den.data as unknown as Denuncia[];
      }
    } catch { /* rede instável: mantém o que já tem na tela */ }
  }

  async function sincronizarPerfil() {
    if (!supabase || estado.modo !== 'live') return;
    try {
      await supabase.from('comunidade_perfis').upsert({
        user_id: meuId,
        nome: meuNome,
        turma: minhaTurma,
        aceitou_regras_em: new Date().toISOString(),
        mostrar_status: estado.mostrarStatus,
      });
    } catch { /* tenta de novo na próxima entrada */ }
  }

  function payloadPresenca(): Record<string, unknown> {
    return {
      user_id: meuId,
      nome: meuNome,
      turma: minhaTurma,
      folga_hoje: estado.mostrarStatus ? minhaFolgaHoje : null,
      proxima_folga_dias: estado.mostrarStatus ? diasPraFolga : null,
    };
  }

  function ligarRealtime() {
    if (!supabase || canalRealtime) return;
    try {
      const canal = supabase.channel('comunidade-clt', {
        config: { presence: { key: meuId } },
      });
      const recarregar = () => {
        window.clearTimeout(timerRecarregar);
        timerRecarregar = window.setTimeout(() => {
          if (!estado.ativo) return;
          void carregarLive().then(() => render());
        }, 350);
      };
      for (const tabela of ['comunidade_posts', 'comunidade_mensagens', 'comunidade_comentarios', 'comunidade_reacoes', 'comunidade_votos']) {
        canal.on(
          'postgres_changes',
          { event: '*', schema: 'public', table: tabela },
          recarregar,
        );
      }
      canal.on('presence', { event: 'sync' }, () => {
        try {
          const bruto = canal.presenceState() as unknown as Record<string, Array<Record<string, unknown>>>;
          const mapa = new Map<string, Pessoa>();
          for (const entradas of Object.values(bruto)) {
            for (const e of entradas) {
              const id = String(e.user_id ?? '');
              if (!id) continue;
              mapa.set(id, {
                id,
                nome: String(e.nome ?? 'Colega'),
                turma: typeof e.turma === 'string' ? e.turma : null,
                folgaHoje: typeof e.folga_hoje === 'boolean' ? e.folga_hoje : null,
                proximaFolgaDias: typeof e.proxima_folga_dias === 'number' ? e.proxima_folga_dias : null,
                online: true,
              });
            }
          }
          estado.presenca = mapa;
          render();
        } catch { /* presença é enfeite: nunca quebra a tela */ }
      });
      canal.on('broadcast', { event: 'digitando' }, (msg: { payload?: Record<string, unknown> }) => {
        const p = msg.payload ?? {};
        if (p.user_id === meuId || p.canal !== estado.canal) return;
        estado.digitando = String(p.nome ?? 'Alguém');
        render();
        window.clearTimeout(timerDigitando);
        timerDigitando = window.setTimeout(() => { estado.digitando = null; render(); }, 3200);
      });
      canal.subscribe((status: string) => {
        if (status === 'SUBSCRIBED') {
          try { void canal.track(payloadPresenca()); } catch { /* idem */ }
        }
      });
      canalRealtime = canal;
    } catch {
      canalRealtime = null; // sem realtime a tela continua funcionando no CRUD
    }
  }

  function avisarDigitando() {
    if (estado.modo !== 'live' || !canalRealtime) return;
    const agora = Date.now();
    if (agora - ultimoBroadcastDigitando < 1800) return;
    ultimoBroadcastDigitando = agora;
    try {
      void canalRealtime.send({
        type: 'broadcast',
        event: 'digitando',
        payload: { user_id: meuId, nome: meuNome, canal: estado.canal },
      });
    } catch { /* idem */ }
  }

  // ----- simulação do demo -----

  function agendarDigitandoDemo() {
    depois(16000 + Math.random() * 14000, () => {
      if (estado.modo !== 'demo' || !estado.aceitou) { agendarDigitandoDemo(); return; }
      if (estado.aba === 'chat' && !estado.digitando && Math.random() < 0.75) {
        const online = PESSOAS_DEMO.filter((p) => p.online && !estado.bloqueados.has(p.id));
        const pessoa = online[Math.floor(Math.random() * online.length)];
        if (pessoa) {
          estado.digitando = pessoa.nome;
          render();
          depois(2800, () => { estado.digitando = null; render(); });
        }
      }
      agendarDigitandoDemo();
    });
  }

  function respostaDemo(canal: Canal) {
    const online = PESSOAS_DEMO.filter((p) => p.online && !estado.bloqueados.has(p.id));
    const pessoa = online[Math.floor(Math.random() * online.length)];
    if (!pessoa) return;
    depois(1400 + Math.random() * 1200, () => {
      if (estado.aba === 'chat' && estado.canal === canal) {
        estado.digitando = pessoa.nome;
        render();
      }
      depois(1800 + Math.random() * 1400, () => {
        estado.digitando = null;
        estado.mensagens.push({
          id: novoId(), canal,
          autor_id: pessoa.id, autor_nome: pessoa.nome, autor_turma: pessoa.turma,
          texto: RESPOSTAS_DEMO[Math.floor(Math.random() * RESPOSTAS_DEMO.length)],
          created_at: new Date().toISOString(),
        });
        persistirDemo();
        if (estado.aba === 'chat' && estado.canal === canal) estado.rolarChat = true;
        render();
      });
    });
  }

  // ----- ações -----

  async function aceitarRegras() {
    estado.aceitou = true;
    salvarJSON(chaveRegras, new Date().toISOString());
    if (estado.modo === 'live') {
      await sincronizarPerfil();
      ligarRealtime();
    }
    render();
    toast('Bem-vindo(a) à Comunidade CLT 💬');
  }

  async function alternarMostrarStatus() {
    estado.mostrarStatus = !estado.mostrarStatus;
    salvarJSON(chaveStatus, estado.mostrarStatus);
    if (estado.modo === 'live') {
      await sincronizarPerfil();
      try { void canalRealtime?.track(payloadPresenca()); } catch { /* presença é enfeite */ }
    }
    render();
  }

  // ----- imagem (post e status) -----

  async function processarImagem(arquivo: File): Promise<{ dataUrl: string; blob: Blob } | null> {
    if (!arquivo.type.startsWith('image/')) { toast('Escolha um arquivo de imagem.'); return null; }
    if (arquivo.size > 12 * 1024 * 1024) { toast('Imagem muito grande (máx. 12 MB).'); return null; }
    try {
      const bitmap = await createImageBitmap(arquivo);
      const max = 1280;
      const escala = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * escala));
      canvas.height = Math.max(1, Math.round(bitmap.height * escala));
      const ctx2d = canvas.getContext('2d');
      if (!ctx2d) throw new Error('sem canvas');
      ctx2d.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      let qualidade = 0.82;
      let dataUrl = canvas.toDataURL('image/jpeg', qualidade);
      while (dataUrl.length > 850_000 && qualidade > 0.45) {
        qualidade -= 0.12;
        dataUrl = canvas.toDataURL('image/jpeg', qualidade);
      }
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', qualidade));
      return { dataUrl, blob: blob ?? arquivo };
    } catch {
      toast('Não consegui ler essa imagem. Tente outra.');
      return null;
    }
  }

  async function subirImagem(blob: Blob, dataUrl: string): Promise<string> {
    // Live: Supabase Storage (bucket "comunidade"). Se o bucket ainda não
    // existe (SQL não rodado), cai pra imagem embutida reduzida — funciona,
    // só fica mais pesado; o SQL atualizado cria o bucket.
    if (estado.modo === 'live' && supabase) {
      try {
        const caminho = `${meuId}/${novoId()}.jpg`;
        const { error } = await supabase.storage.from('comunidade')
          .upload(caminho, blob, { contentType: 'image/jpeg' });
        if (!error) {
          const { data } = supabase.storage.from('comunidade').getPublicUrl(caminho);
          if (data?.publicUrl) return data.publicUrl;
        }
      } catch { /* fallback abaixo */ }
    }
    return dataUrl;
  }

  // ----- status (stories) -----

  function autoresStatus(): Array<{ pessoa: Pessoa; itens: StatusItem[]; visto: boolean }> {
    const porAutor = new Map<string, StatusItem[]>();
    for (const item of estado.statusItens) {
      if (estado.bloqueados.has(item.autor_id)) continue;
      const lista = porAutor.get(item.autor_id) ?? [];
      lista.push(item);
      porAutor.set(item.autor_id, lista);
    }
    return [...porAutor.entries()].map(([autorId, itens]) => {
      const ordenados = [...itens].sort((a, b) => a.created_at.localeCompare(b.created_at));
      return {
        pessoa: pessoaDe(autorId, ordenados[0].autor_nome, ordenados[0].autor_turma),
        itens: ordenados,
        visto: ordenados.every((i) => estado.statusVistos.has(i.id)),
      };
    }).sort((a, b) => Number(a.visto) - Number(b.visto));
  }

  function temStatus(autorId: string): boolean {
    return estado.statusItens.some((i) => i.autor_id === autorId);
  }

  function marcarStatusVisto(item: StatusItem) {
    estado.statusVistos.add(item.id);
    salvarJSON(`escala-facil:comunidade-status-vistos:${meuId}`, [...estado.statusVistos]);
  }

  function agendarAvancoStatus() {
    window.clearTimeout(timerStatus);
    statusInicio = Date.now();
    timerStatus = window.setTimeout(() => avancarStatus(1), statusRestante);
  }

  function abrirStatus(autorId: string) {
    const autor = autoresStatus().find((a) => a.pessoa.id === autorId);
    if (!autor) return;
    const primeiroNaoVisto = autor.itens.findIndex((i) => !estado.statusVistos.has(i.id));
    estado.statusViewer = { autorId, indice: primeiroNaoVisto >= 0 ? primeiroNaoVisto : 0, pausado: false };
    estado.menuAberto = null;
    estado.perfilAberto = null;
    marcarStatusVisto(autor.itens[estado.statusViewer.indice]);
    statusRestante = 5000;
    if (location.hash !== '#comunidade/status') {
      history.pushState(null, '', '#comunidade/status');
      historicoStatus = true;
    }
    render();
    agendarAvancoStatus();
  }

  function fecharStatus(voltarHistorico = true) {
    window.clearTimeout(timerStatus);
    estado.statusViewer = null;
    if (voltarHistorico && historicoStatus) {
      historicoStatus = false;
      history.back();
    } else if (location.hash === '#comunidade/status') {
      history.replaceState(null, '', estado.aba === 'chat' ? '#comunidade/bate-papo' : '#comunidade');
    }
    render();
  }

  function avancarStatus(direcao: 1 | -1) {
    const viewer = estado.statusViewer;
    if (!viewer) return;
    const autores = autoresStatus();
    const pos = autores.findIndex((a) => a.pessoa.id === viewer.autorId);
    if (pos < 0) { fecharStatus(); return; }
    const autor = autores[pos];
    const novoIndice = viewer.indice + direcao;
    if (novoIndice >= 0 && novoIndice < autor.itens.length) {
      viewer.indice = novoIndice;
      viewer.pausado = false;
      marcarStatusVisto(autor.itens[novoIndice]);
    } else {
      const proximo = autores[pos + direcao];
      if (!proximo) { fecharStatus(); return; }
      viewer.autorId = proximo.pessoa.id;
      viewer.indice = direcao === 1 ? 0 : proximo.itens.length - 1;
      viewer.pausado = false;
      marcarStatusVisto(proximo.itens[viewer.indice]);
    }
    statusRestante = 5000;
    render();
    agendarAvancoStatus();
  }

  function pausarStatus(pausar: boolean) {
    const viewer = estado.statusViewer;
    if (!viewer || viewer.pausado === pausar) return;
    viewer.pausado = pausar;
    if (pausar) {
      window.clearTimeout(timerStatus);
      statusRestante = Math.max(400, statusRestante - (Date.now() - statusInicio));
    } else {
      agendarAvancoStatus();
    }
    render();
  }

  async function publicarStatus() {
    const texto = (estado.rascunhos['status-texto'] ?? '').trim();
    if (!texto && !estado.statusImagem) { toast('Escreva algo ou anexe uma foto pro status.'); return; }
    let imagem: string | undefined;
    if (estado.statusImagem && estado.statusImagemBlob) {
      imagem = await subirImagem(estado.statusImagemBlob, estado.statusImagem);
    }
    const item: StatusItem = {
      id: novoId(), autor_id: meuId, autor_nome: meuNome, autor_turma: minhaTurma,
      texto, imagem, fundo: Math.floor(Math.random() * 8),
      created_at: new Date().toISOString(),
    };
    estado.statusItens.unshift(item);
    estado.statusSheet = false;
    estado.statusImagem = null;
    estado.statusImagemBlob = null;
    estado.rascunhos['status-texto'] = '';
    if (estado.modo === 'live' && supabase) {
      try {
        const { error } = await supabase.from('comunidade_status').insert({
          autor_id: meuId, autor_nome: meuNome, autor_turma: minhaTurma,
          texto, imagem: imagem ?? null, fundo: item.fundo,
        });
        if (error) throw error;
      } catch {
        salvarJSON(`escala-facil:comunidade-meu-status:${meuId}`,
          estado.statusItens.filter((i) => i.autor_id === meuId));
        toast('Status publicado neste aparelho (ative o SQL pra todo mundo ver).');
        render();
        return;
      }
    } else {
      salvarJSON(`escala-facil:comunidade-meu-status:${meuId}`,
        estado.statusItens.filter((i) => i.autor_id === meuId));
    }
    toast('Status publicado ✓ Fica visível por 24h.');
    render();
  }

  async function publicar() {
    if (estado.publicando) return;
    const texto = (estado.rascunhos['composer'] ?? '').trim();
    const tipo = estado.compCategoria;
    let categoria: Categoria = tipo === 'enquete' ? 'geral' : tipo;
    let dados: DadosPost | null = null;
    let textoFinal = texto;

    if (tipo === 'enquete') {
      const opcoes: string[] = [];
      for (let i = 0; i < estado.compOpcoesQtd; i++) {
        const op = (estado.rascunhos[`opcao-${i}`] ?? '').trim();
        if (op) opcoes.push(op);
      }
      if (!texto) { toast('Escreva a pergunta da enquete.'); return; }
      if (opcoes.length < 2) { toast('A enquete precisa de pelo menos 2 opções.'); return; }
      dados = { tipo: 'enquete', opcoes };
    } else if (tipo === 'troca') {
      const data = (estado.rascunhos['troca-data'] ?? '').trim();
      if (!data) { toast('Escolha a data do turno que você quer trocar.'); return; }
      dados = { tipo: 'troca', data, turno: estado.compTurno, status: 'aberta', aceito_por_nome: null };
      if (!textoFinal) textoFinal = `Preciso trocar meu turno ${estado.compTurno} do dia ${dataCurta(data)}. Alguém topa?`;
    } else if (tipo === 'carona') {
      const rota = (estado.rascunhos['carona-rota'] ?? '').trim();
      const horario = (estado.rascunhos['carona-horario'] ?? '').trim();
      if (!rota) { toast('Informe a rota da carona (de onde pra onde).'); return; }
      if (!horario) { toast('Informe o horário de saída.'); return; }
      dados = { tipo: 'carona', rota, horario, vagas: estado.compVagas, status: 'aberta', reservas: [] };
      if (!textoFinal) textoFinal = `Tenho ${estado.compVagas} ${estado.compVagas === 1 ? 'vaga' : 'vagas'} de carona: ${rota}, saindo às ${horario}.`;
    } else if (!texto && !estado.compImagem) {
      toast('Escreva alguma coisa ou anexe uma foto antes de publicar.');
      return;
    }
    categoria = tipo === 'enquete' ? 'geral' : tipo;

    estado.publicando = true;
    render();
    try {
      if (estado.compImagem && estado.compImagemBlob) {
        const url = await subirImagem(estado.compImagemBlob, estado.compImagem);
        dados = { ...(dados ?? {}), imagem: url };
      }
      if (estado.modo === 'live' && supabase) {
        const { data, error } = await supabase
          .from('comunidade_posts')
          .insert({
            autor_id: meuId, autor_nome: meuNome, autor_turma: minhaTurma,
            categoria, texto: textoFinal, dados,
          })
          .select('*')
          .single();
        if (error || !data) { toast('Não consegui publicar agora. Tente de novo.'); return; }
        estado.posts.unshift(data as unknown as Post);
      } else {
        estado.posts.unshift({
          id: novoId(), autor_id: meuId, autor_nome: meuNome, autor_turma: minhaTurma,
          categoria, texto: textoFinal, dados, created_at: new Date().toISOString(),
        });
        persistirDemo();
      }
      estado.compImagem = null;
      estado.compImagemBlob = null;
      estado.rascunhos['composer'] = '';
      for (let i = 0; i < 4; i++) estado.rascunhos[`opcao-${i}`] = '';
      estado.rascunhos['carona-rota'] = '';
      estado.filtro = 'tudo';
      estado.compAberto = false;
      toast('Publicado na comunidade ✓');
    } finally {
      estado.publicando = false;
      render();
    }
  }

  async function reagir(alvoTipo: 'post' | 'mensagem', alvoId: string, emoji: string) {
    const idx = estado.reacoes.findIndex(
      (r) => r.alvo_tipo === alvoTipo && r.alvo_id === alvoId && r.autor_id === meuId && r.emoji === emoji,
    );
    const jaTinha = idx >= 0;
    if (jaTinha) estado.reacoes.splice(idx, 1);
    else estado.reacoes.push({ alvo_tipo: alvoTipo, alvo_id: alvoId, autor_id: meuId, emoji });
    estado.pickerMsg = null;
    render();
    if (estado.modo === 'demo') { persistirDemo(); return; }
    if (!supabase) return;
    try {
      if (jaTinha) {
        await supabase.from('comunidade_reacoes').delete()
          .eq('alvo_tipo', alvoTipo).eq('alvo_id', alvoId).eq('autor_id', meuId).eq('emoji', emoji);
      } else {
        await supabase.from('comunidade_reacoes').insert({
          alvo_tipo: alvoTipo, alvo_id: alvoId, autor_id: meuId, emoji,
        });
      }
    } catch { /* realtime/recarga reconcilia */ }
  }

  async function comentar(postId: string) {
    const chave = `comentario-${postId}`;
    const texto = (estado.rascunhos[chave] ?? '').trim();
    if (!texto) return;
    estado.rascunhos[chave] = '';
    if (estado.modo === 'live' && supabase) {
      const { data, error } = await supabase
        .from('comunidade_comentarios')
        .insert({ post_id: postId, autor_id: meuId, autor_nome: meuNome, autor_turma: minhaTurma, texto })
        .select('*')
        .single();
      if (error || !data) { toast('Não consegui comentar agora.'); render(); return; }
      estado.comentarios.push(data as unknown as Comentario);
    } else {
      estado.comentarios.push({
        id: novoId(), post_id: postId, autor_id: meuId, autor_nome: meuNome,
        autor_turma: minhaTurma, texto, created_at: new Date().toISOString(),
      });
      persistirDemo();
    }
    render();
  }

  async function votar(postId: string, opcao: number) {
    const existente = estado.votos.find((v) => v.post_id === postId && v.autor_id === meuId);
    if (existente) existente.opcao = opcao;
    else estado.votos.push({ post_id: postId, autor_id: meuId, opcao });
    render();
    if (estado.modo === 'demo') { persistirDemo(); return; }
    if (!supabase) return;
    try {
      await supabase.from('comunidade_votos').upsert(
        { post_id: postId, autor_id: meuId, opcao },
        { onConflict: 'post_id,autor_id' },
      );
    } catch { /* idem */ }
  }

  async function atualizarDadosPost(post: Post, dados: DadosPost, sucesso: string) {
    const anterior = post.dados;
    post.dados = dados;
    render();
    if (estado.modo === 'demo') { persistirDemo(); toast(sucesso); return; }
    if (!supabase) return;
    try {
      if (post.autor_id === meuId) {
        const { error } = await supabase.from('comunidade_posts').update({ dados }).eq('id', post.id);
        if (error) throw error;
      } else {
        // Post de outro colega: RLS não deixa UPDATE direto; vai pela RPC
        // security definer (aceitar/reservar/cancelar com trava no banco).
        const cancelando = dados.status === 'aberta'
          && (anterior?.status === 'aceita' || anterior?.status === 'lotada'
            || (anterior?.reservas?.length ?? 0) > (dados.reservas?.length ?? 0));
        const rpc = cancelando ? 'comunidade_cancelar'
          : dados.tipo === 'carona' ? 'comunidade_reservar_carona' : 'comunidade_aceitar';
        const { data, error } = await supabase.rpc(rpc, { post_id: post.id, nome: meuNome });
        if (error) throw error;
        if (data) post.dados = normalizarDados(data as DadosPost);
        render();
      }
      toast(sucesso);
    } catch {
      post.dados = anterior;
      toast('Não consegui atualizar agora. Tente de novo.');
      render();
    }
  }

  function aceitarTroca(post: Post) {
    const dados = post.dados;
    if (!dados || dados.tipo !== 'troca') return;
    if (dados.status === 'aceita' && dados.aceito_por_id === meuId) {
      void atualizarDadosPost(post, { ...dados, status: 'aberta', aceito_por_nome: null, aceito_por_id: null },
        'Aceite cancelado. A troca voltou a ficar aberta.');
      return;
    }
    if (dados.status === 'aceita') return;
    void atualizarDadosPost(post, { ...dados, status: 'aceita', aceito_por_nome: meuNome, aceito_por_id: meuId },
      `Troca aceita! Combine os detalhes com ${post.autor_nome} no bate-papo. Lembre: a troca combinada não altera a escala oficial.`);
  }

  function reservarCarona(post: Post) {
    const dados = post.dados;
    if (!dados || dados.tipo !== 'carona') return;
    const reservas = [...(dados.reservas ?? [])];
    const minha = reservas.indexOf(meuNome);
    if (minha >= 0) {
      reservas.splice(minha, 1);
      void atualizarDadosPost(post, { ...dados, reservas, status: 'aberta' }, 'Reserva cancelada.');
      return;
    }
    if (reservas.length >= (dados.vagas ?? 0)) { toast('Essa carona já lotou.'); return; }
    reservas.push(meuNome);
    const status = reservas.length >= (dados.vagas ?? 0) ? 'lotada' : 'aberta';
    void atualizarDadosPost(post, { ...dados, reservas, status },
      `Vaga reservada! Combine o ponto com ${post.autor_nome} no bate-papo.`);
  }

  async function apagar(tipo: AlvoTipo, id: string) {
    estado.confirmarApagar = null;
    estado.menuAberto = null;
    if (tipo === 'post') {
      estado.posts = estado.posts.filter((p) => p.id !== id);
      estado.comentarios = estado.comentarios.filter((c) => c.post_id !== id);
    } else if (tipo === 'mensagem') {
      estado.mensagens = estado.mensagens.filter((m) => m.id !== id);
    } else if (tipo === 'comentario') {
      estado.comentarios = estado.comentarios.filter((c) => c.id !== id);
    }
    render();
    if (estado.modo === 'demo') { persistirDemo(); toast('Apagado.'); return; }
    if (!supabase) return;
    const tabela = tipo === 'post' ? 'comunidade_posts'
      : tipo === 'mensagem' ? 'comunidade_mensagens' : 'comunidade_comentarios';
    try {
      const { error } = await supabase.from(tabela).delete().eq('id', id);
      if (error) throw error;
      toast('Apagado.');
    } catch {
      toast('Não consegui apagar agora.');
      void carregarLive().then(() => render());
    }
  }

  async function enviarDenuncia() {
    const alvo = estado.denunciaAlvo;
    if (!alvo) return;
    const motivo = estado.denunciaMotivo;
    estado.denunciaAlvo = null;
    estado.menuAberto = null;
    if (estado.modo === 'live' && supabase) {
      try {
        const { error } = await supabase.from('comunidade_denuncias').insert({
          autor_id: meuId, alvo_tipo: alvo.tipo, alvo_id: alvo.id, motivo,
        });
        if (error) throw error;
      } catch {
        toast('Não consegui enviar a denúncia agora.');
        render();
        return;
      }
    } else {
      estado.denuncias.unshift({
        id: novoId(), autor_id: meuId, alvo_tipo: alvo.tipo, alvo_id: alvo.id,
        motivo, created_at: new Date().toISOString(), alvo_resumo: alvo.resumo,
      });
      persistirDemo();
    }
    toast('Denúncia enviada. Obrigado por cuidar da comunidade.');
    render();
  }

  async function resolverDenuncia(id: string) {
    estado.denuncias = estado.denuncias.filter((d) => d.id !== id);
    render();
    if (estado.modo === 'demo') { persistirDemo(); return; }
    if (!supabase) return;
    try { await supabase.from('comunidade_denuncias').delete().eq('id', id); } catch { /* recarrega depois */ }
  }

  async function alternarBloqueio(pessoa: Pessoa) {
    if (pessoa.id === meuId) return;
    const bloqueado = estado.bloqueados.has(pessoa.id);
    if (bloqueado) estado.bloqueados.delete(pessoa.id);
    else estado.bloqueados.add(pessoa.id);
    persistirBloqueios();
    estado.menuAberto = null;
    estado.perfilAberto = null;
    render();
    toast(bloqueado
      ? `${pessoa.nome} desbloqueado(a). O conteúdo volta a aparecer.`
      : `${pessoa.nome} bloqueado(a). Você não verá mais o conteúdo dessa pessoa.`);
    if (estado.modo === 'live' && supabase) {
      try {
        if (bloqueado) {
          await supabase.from('comunidade_bloqueios').delete()
            .eq('autor_id', meuId).eq('bloqueado_id', pessoa.id);
        } else {
          await supabase.from('comunidade_bloqueios').insert({ autor_id: meuId, bloqueado_id: pessoa.id });
        }
      } catch { /* bloqueio local já vale */ }
    }
  }

  async function enviarMensagem() {
    const texto = (estado.rascunhos['chat'] ?? '').trim();
    if (!texto) return;
    estado.rascunhos['chat'] = '';
    const canal = estado.canal;
    if (estado.modo === 'live' && supabase) {
      const { data, error } = await supabase
        .from('comunidade_mensagens')
        .insert({ canal, autor_id: meuId, autor_nome: meuNome, autor_turma: minhaTurma, texto })
        .select('*')
        .single();
      if (error || !data) { toast('Não consegui enviar agora.'); render(); return; }
      const msg = data as unknown as Mensagem;
      if (!estado.mensagens.some((m) => m.id === msg.id)) estado.mensagens.push(msg);
    } else {
      estado.mensagens.push({
        id: novoId(), canal, autor_id: meuId, autor_nome: meuNome,
        autor_turma: minhaTurma, texto, created_at: new Date().toISOString(),
      });
      persistirDemo();
      respostaDemo(canal);
    }
    estado.rolarChat = true;
    render();
  }

  // ----- HTML: peças -----

  const avatarHTML = (pessoa: Pessoa, tamanho: 'sm' | 'md' | 'lg' = 'md', anel = false) => {
    const comStatus = anel && temStatus(pessoa.id);
    const visto = comStatus && autoresStatus().find((a) => a.pessoa.id === pessoa.id)?.visto;
    const classes = `comu-avatar comu-avatar-${tamanho} comu-grad-${gradiente(pessoa.id)}`
      + (comStatus ? ` comu-avatar-status${visto ? ' comu-avatar-status-visto' : ''}` : anel ? ' comu-avatar-anel' : '');
    return `
    <button type="button" class="${classes}"
      data-acao="${comStatus ? 'abrir-status' : 'perfil'}" data-id="${esc(pessoa.id)}" data-nome="${esc(pessoa.nome)}" data-turma="${esc(pessoa.turma ?? '')}"
      aria-label="${comStatus ? `Ver status de ${esc(pessoa.nome)}` : `Ver perfil de ${esc(pessoa.nome)}`}">${esc(iniciais(pessoa.nome))}${pessoa.online && !comStatus ? '<i class="comu-online-ponto" aria-hidden="true"></i>' : ''}</button>`;
  };

  const seloTurmaHTML = (turma: string | null) => {
    const rotulo = rotuloTurma(turma);
    return rotulo ? `<span class="comu-selo-turma comu-selo-${esc(turma ?? '')}">${esc(rotulo)}</span>` : '';
  };

  const chipStatusHTML = (pessoa: Pessoa) => {
    if (pessoa.folgaHoje === null) return '';
    if (pessoa.id === meuId && !estado.mostrarStatus) return '';
    return pessoa.folgaHoje
      ? '<span class="comu-chip-status comu-chip-folga">De folga hoje</span>'
      : '<span class="comu-chip-status comu-chip-trabalho">Trabalhando hoje</span>';
  };

  function reacoesDe(alvoTipo: 'post' | 'mensagem', alvoId: string) {
    return EMOJIS.map((emoji) => {
      const lista = estado.reacoes.filter(
        (r) => r.alvo_tipo === alvoTipo && r.alvo_id === alvoId && r.emoji === emoji,
      );
      return { emoji, total: lista.length, minha: lista.some((r) => r.autor_id === meuId) };
    });
  }

  function menuHTML(chave: string, tipo: AlvoTipo, id: string, autorId: string, autorNome: string, resumo: string) {
    if (estado.menuAberto !== chave) return '';
    const meu = autorId === meuId;
    const podeApagar = meu || ctx.souAdmin;
    const confirmando = estado.confirmarApagar === chave;
    return `
    <div class="comu-menu" role="menu">
      ${!meu ? `<button type="button" data-acao="denunciar" data-tipo="${tipo}" data-id="${esc(id)}" data-resumo="${esc(resumo)}">Denunciar</button>` : ''}
      ${!meu ? `<button type="button" data-acao="bloquear" data-id="${esc(autorId)}" data-nome="${esc(autorNome)}">${estado.bloqueados.has(autorId) ? 'Desbloquear autor' : 'Bloquear autor'}</button>` : ''}
      ${podeApagar ? (confirmando
        ? `<button type="button" class="comu-menu-perigo" data-acao="apagar" data-tipo="${tipo}" data-id="${esc(id)}">Confirmar exclusão</button>`
        : `<button type="button" class="comu-menu-perigo" data-acao="confirmar-apagar" data-chave="${esc(chave)}">Apagar${!meu && ctx.souAdmin ? ' (admin)' : ''}</button>`)
      : ''}
    </div>`;
  }

  const botaoMenuHTML = (chave: string) => `
    <button type="button" class="comu-icone-btn" data-acao="menu" data-chave="${esc(chave)}"
      aria-label="Mais opções" aria-haspopup="menu" aria-expanded="${estado.menuAberto === chave}">
      <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>
    </button>`;

  function enqueteHTML(post: Post) {
    const opcoes = post.dados?.opcoes ?? [];
    const votosPost = estado.votos.filter((v) => v.post_id === post.id);
    const meuVoto = votosPost.find((v) => v.autor_id === meuId)?.opcao;
    const total = votosPost.length;
    return `
    <div class="comu-enquete" role="group" aria-label="Enquete">
      ${opcoes.map((opcao, i) => {
        const qtd = votosPost.filter((v) => v.opcao === i).length;
        const pct = total ? Math.round((qtd / total) * 100) : 0;
        const votada = meuVoto === i;
        return `
        <button type="button" class="comu-enquete-opcao${votada ? ' comu-enquete-votada' : ''}"
          data-acao="votar" data-id="${esc(post.id)}" data-opcao="${i}" aria-pressed="${votada}">
          <span class="comu-enquete-barra" style="width:${meuVoto === undefined ? 0 : pct}%"></span>
          <span class="comu-enquete-rotulo">${esc(opcao)}${votada ? ' ✓' : ''}</span>
          <span class="comu-enquete-pct">${meuVoto === undefined ? '' : `${pct}%`}</span>
        </button>`;
      }).join('')}
      <p class="comu-enquete-total">${total} ${total === 1 ? 'voto' : 'votos'}${meuVoto === undefined ? ' · toque para votar' : ''}</p>
    </div>`;
  }

  function estruturadoHTML(post: Post) {
    const dados = post.dados;
    if (!dados) return '';
    if (dados.tipo === 'troca') {
      const aceita = dados.status === 'aceita';
      const euAceitei = aceita && dados.aceito_por_id === meuId;
      const meuPost = post.autor_id === meuId;
      return `
      <div class="comu-estruturado comu-estruturado-troca">
        <div class="comu-estruturado-linhas">
          <span><small>Data</small><strong>${esc(dados.data ? dataCurta(dados.data) : '—')}</strong></span>
          <span><small>Turno</small><strong>Turno ${esc(dados.turno ?? '—')}</strong></span>
          <span><small>Status</small><strong class="${aceita ? 'comu-status-ok' : 'comu-status-aberta'}">${aceita ? 'Aceita' : 'Aberta'}</strong></span>
        </div>
        ${aceita
          ? `<p class="comu-estruturado-nota">Aceita por <strong>${esc(dados.aceito_por_nome ?? 'um colega')}</strong>. Combinem os detalhes e lembrem: a troca combinada não altera a escala oficial.</p>`
          : '<p class="comu-estruturado-nota">Troca combinada entre colegas — não altera a escala oficial.</p>'}
        ${meuPost
          ? '<p class="comu-estruturado-meu">Seu pedido de troca</p>'
          : euAceitei
            ? `<button type="button" class="comu-btn comu-btn-suave comu-btn-acao-post" data-acao="aceitar-troca" data-id="${esc(post.id)}">Cancelar meu aceite</button>`
            : aceita
              ? '<p class="comu-estruturado-meu">Troca já aceita</p>'
              : `<button type="button" class="comu-btn comu-btn-primario comu-btn-acao-post" data-acao="aceitar-troca" data-id="${esc(post.id)}">Aceitar troca</button>`}
      </div>`;
    }
    if (dados.tipo === 'carona') {
      const reservas = dados.reservas ?? [];
      const vagas = dados.vagas ?? 0;
      const restantes = Math.max(0, vagas - reservas.length);
      const euReservei = reservas.includes(meuNome);
      const meuPost = post.autor_id === meuId;
      return `
      <div class="comu-estruturado comu-estruturado-carona">
        <div class="comu-estruturado-linhas">
          <span><small>Rota</small><strong>${esc(dados.rota ?? '—')}</strong></span>
          <span><small>Saída</small><strong>${esc(dados.horario ?? '—')}</strong></span>
          <span><small>Vagas</small><strong class="${restantes ? 'comu-status-aberta' : 'comu-status-ok'}">${restantes} de ${vagas} livres</strong></span>
        </div>
        ${reservas.length ? `<p class="comu-estruturado-nota">Reservado: ${reservas.map((n) => esc(n)).join(', ')}</p>` : ''}
        ${meuPost
          ? '<p class="comu-estruturado-meu">Sua carona</p>'
          : euReservei
            ? `<button type="button" class="comu-btn comu-btn-suave comu-btn-acao-post" data-acao="reservar-carona" data-id="${esc(post.id)}">Cancelar minha reserva</button>`
            : restantes === 0
              ? '<p class="comu-estruturado-meu">Carona lotada</p>'
              : `<button type="button" class="comu-btn comu-btn-primario comu-btn-acao-post" data-acao="reservar-carona" data-id="${esc(post.id)}">Quero carona</button>`}
      </div>`;
    }
    return '';
  }

  function comentariosHTML(post: Post) {
    if (!estado.comentariosAbertos.has(post.id)) {
      const todos = estado.comentarios.filter(
        (c) => c.post_id === post.id && !estado.bloqueados.has(c.autor_id),
      );
      if (!todos.length) return '';
      const ultimos = todos.slice(-2);
      return `
      <div class="comu-preview-comentarios">
        ${todos.length > 2 ? `<button type="button" class="comu-ver-comentarios" data-acao="alternar-comentarios" data-id="${esc(post.id)}">Ver todos os ${todos.length} comentários</button>` : ''}
        ${ultimos.map((c) => `<p class="comu-preview-linha"><strong>${esc(c.autor_nome.split(' ')[0])}</strong> ${esc(c.texto)}</p>`).join('')}
      </div>`;
    }
    const lista = estado.comentarios.filter(
      (c) => c.post_id === post.id && !estado.bloqueados.has(c.autor_id),
    );
    return `
    <div class="comu-comentarios">
      ${lista.length ? lista.map((c) => {
        const pessoa = pessoaDe(c.autor_id, c.autor_nome, c.autor_turma);
        const chave = `comentario:${c.id}`;
        return `
        <div class="comu-comentario">
          ${avatarHTML(pessoa, 'sm')}
          <div class="comu-comentario-corpo">
            <p class="comu-comentario-meta"><strong>${esc(c.autor_nome)}</strong> ${seloTurmaHTML(c.autor_turma)}
              <span class="comu-tempo">${esc(tempoAtras(c.created_at))}</span></p>
            <p class="comu-comentario-texto">${esc(c.texto)}</p>
          </div>
          <div class="comu-menu-ancora">${botaoMenuHTML(chave)}${menuHTML(chave, 'comentario', c.id, c.autor_id, c.autor_nome, `Comentário de ${c.autor_nome}: “${c.texto.slice(0, 80)}”`)}</div>
        </div>`;
      }).join('') : '<p class="comu-vazio-inline">Nenhum comentário ainda. Seja o primeiro a responder.</p>'}
      <div class="comu-comentar">
        ${avatarHTML(euPessoa(), 'sm')}
        <input type="text" class="comu-campo" placeholder="Escreva um comentário…"
          data-rascunho="comentario-${esc(post.id)}" data-foco="comentario-${esc(post.id)}"
          data-enter="comentar" data-id="${esc(post.id)}"
          value="${esc(estado.rascunhos[`comentario-${post.id}`] ?? '')}" maxlength="500"
          aria-label="Escrever comentário" />
        <button type="button" class="comu-btn comu-btn-primario comu-btn-pequeno" data-acao="comentar" data-id="${esc(post.id)}">Enviar</button>
      </div>
    </div>`;
  }

  function postHTML(post: Post) {
    const pessoa = pessoaDe(post.autor_id, post.autor_nome, post.autor_turma);
    const chave = `post:${post.id}`;
    const ehEnquete = post.dados?.tipo === 'enquete';
    const reacoes = reacoesDe('post', post.id);
    const totalReacoes = reacoes.reduce((n, r) => n + r.total, 0);
    const meuCoracao = reacoes.find((r) => r.emoji === '❤️')?.minha ?? false;
    const salvo = estado.salvos.has(post.id);
    const rotulo = ehEnquete ? 'Enquete' : ROTULO_CATEGORIA[post.categoria];
    const meta = [rotuloTurma(post.autor_turma), rotulo]
      .filter(Boolean).join(' · ');
    return `
    <article class="comu-post">
      <header class="comu-post-topo">
        ${avatarHTML(pessoa, 'md', true)}
        <div class="comu-post-quem">
          <button type="button" class="comu-nome-btn comu-post-nome-btn" data-acao="perfil" data-id="${esc(post.autor_id)}"
            data-nome="${esc(post.autor_nome)}" data-turma="${esc(post.autor_turma ?? '')}">${esc(post.autor_nome)}</button>
          <p class="comu-post-meta">${esc(meta)}</p>
        </div>
        <div class="comu-menu-ancora">${botaoMenuHTML(chave)}${menuHTML(chave, 'post', post.id, post.autor_id, post.autor_nome, `Post de ${post.autor_nome}: “${post.texto.slice(0, 80)}”`)}</div>
      </header>
      ${post.dados?.imagem
        ? `<div class="comu-post-foto"><img src="${esc(post.dados.imagem)}" alt="Foto publicada por ${esc(post.autor_nome)}" loading="lazy" /></div>`
        : `<div class="comu-post-midia comu-midia-${ehEnquete ? 'enquete' : post.categoria}">
            ${post.texto ? `<p class="comu-post-texto">${esc(post.texto)}</p>` : ''}
            ${ehEnquete ? enqueteHTML(post) : estruturadoHTML(post)}
          </div>`}
      <footer class="comu-post-acoes">
        <button type="button" class="comu-acao-icone${meuCoracao ? ' comu-acao-ativa' : ''}"
          data-acao="reagir-post" data-id="${esc(post.id)}" data-emoji="❤️"
          aria-pressed="${meuCoracao}" aria-label="${meuCoracao ? 'Remover coração' : 'Curtir com coração'}">
          <svg viewBox="0 0 24 24" width="26" height="26" fill="${meuCoracao ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20.7C6.4 17 3 13.6 3 9.9 3 7.2 5 5 7.6 5c1.7 0 3.3.9 4.4 2.4C13.1 5.9 14.7 5 16.4 5 19 5 21 7.2 21 9.9c0 3.7-3.4 7.1-9 10.8z"/></svg>
        </button>
        <button type="button" class="comu-acao-icone" data-acao="alternar-comentarios" data-id="${esc(post.id)}"
          aria-expanded="${estado.comentariosAbertos.has(post.id)}" aria-label="Comentar">
          <svg viewBox="0 0 24 24" width="25" height="25" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>
        </button>
        <button type="button" class="comu-acao-icone" data-acao="compartilhar-post" data-id="${esc(post.id)}"
          aria-label="Compartilhar">
          <svg viewBox="0 0 24 24" width="25" height="25" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4z"/></svg>
        </button>
        <button type="button" class="comu-acao-icone comu-acao-salvar${salvo ? ' comu-acao-salva' : ''}"
          data-acao="salvar-post" data-id="${esc(post.id)}" aria-pressed="${salvo}"
          aria-label="${salvo ? 'Remover dos salvos' : 'Salvar publicação'}">
          <svg viewBox="0 0 24 24" width="24" height="24" fill="${salvo ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4.2L5 21V4a1 1 0 0 1 1-1z"/></svg>
        </button>
      </footer>
      ${totalReacoes ? `<p class="comu-post-curtidas">${totalReacoes} ${totalReacoes === 1 ? 'reação' : 'reações'}</p>` : ''}
      ${post.dados?.imagem && post.texto
        ? `<p class="comu-post-legenda"><strong>${esc(post.autor_nome.split(' ')[0])}</strong> ${esc(post.texto)}</p>` : ''}
      ${post.dados?.imagem && !ehEnquete ? `<div class="comu-post-extra">${estruturadoHTML(post)}</div>` : ''}
      <p class="comu-post-tempo">${esc(tempoAtras(post.created_at))}</p>
      ${comentariosHTML(post)}
    </article>`;
  }

  function postsVisiveis(): Post[] {
    return estado.posts.filter((p) => !estado.bloqueados.has(p.autor_id));
  }

  function composerHTML() {
    const tipo = estado.compCategoria;
    const chips: Array<{ id: Categoria | 'enquete'; rotulo: string }> = [
      { id: 'geral', rotulo: 'Geral' },
      { id: 'folga', rotulo: 'Folga' },
      { id: 'troca', rotulo: 'Troca de turno' },
      { id: 'carona', rotulo: 'Carona' },
      { id: 'enquete', rotulo: 'Enquete' },
    ];
    const placeholder = tipo === 'enquete' ? 'Qual é a pergunta da enquete?'
      : tipo === 'troca' ? 'Conte o motivo da troca (opcional)…'
      : tipo === 'carona' ? 'Detalhes da carona: ponto de encontro, volta… (opcional)'
      : tipo === 'folga' ? 'Como tá sendo sua folga?'
      : 'Compartilhe com a turma…';
    let extras = '';
    if (tipo === 'troca') {
      extras = `
      <div class="comu-comp-extras">
        <label class="comu-comp-campo"><span>Data do turno</span>
          <input type="date" class="comu-campo" data-rascunho="troca-data" data-foco="troca-data"
            value="${esc(estado.rascunhos['troca-data'] ?? '')}" min="${isoDaqui(0)}" /></label>
        <div class="comu-comp-campo"><span>Seu turno</span>
          <div class="comu-chips" role="group" aria-label="Turno">
            ${['A', 'B', 'C'].map((t) => `<button type="button" class="comu-chip${estado.compTurno === t ? ' comu-chip-ativo' : ''}" data-acao="comp-turno" data-valor="${t}" aria-pressed="${estado.compTurno === t}">Turno ${t}</button>`).join('')}
          </div>
        </div>
      </div>`;
    } else if (tipo === 'carona') {
      extras = `
      <div class="comu-comp-extras">
        <label class="comu-comp-campo comu-comp-largo"><span>Rota</span>
          <input type="text" class="comu-campo" data-rascunho="carona-rota" data-foco="carona-rota"
            placeholder="Ex.: Centro → Portaria principal" maxlength="80"
            value="${esc(estado.rascunhos['carona-rota'] ?? '')}" /></label>
        <label class="comu-comp-campo"><span>Saída</span>
          <input type="time" class="comu-campo" data-rascunho="carona-horario" data-foco="carona-horario"
            value="${esc(estado.rascunhos['carona-horario'] ?? '')}" /></label>
        <div class="comu-comp-campo"><span>Vagas</span>
          <div class="comu-chips" role="group" aria-label="Vagas">
            ${[1, 2, 3, 4].map((v) => `<button type="button" class="comu-chip${estado.compVagas === v ? ' comu-chip-ativo' : ''}" data-acao="comp-vagas" data-valor="${v}" aria-pressed="${estado.compVagas === v}">${v}</button>`).join('')}
          </div>
        </div>
      </div>`;
    } else if (tipo === 'enquete') {
      extras = `
      <div class="comu-comp-extras comu-comp-enquete">
        ${Array.from({ length: estado.compOpcoesQtd }, (_, i) => `
          <label class="comu-comp-campo comu-comp-largo"><span>Opção ${i + 1}</span>
            <input type="text" class="comu-campo" data-rascunho="opcao-${i}" data-foco="opcao-${i}"
              placeholder="Escreva a opção ${i + 1}" maxlength="60"
              value="${esc(estado.rascunhos[`opcao-${i}`] ?? '')}" /></label>`).join('')}
        ${estado.compOpcoesQtd < 4
          ? '<button type="button" class="comu-btn comu-btn-suave comu-btn-pequeno" data-acao="comp-mais-opcao">+ Adicionar opção</button>'
          : ''}
      </div>`;
    }
    if (!estado.compAberto) {
      return `
      <button type="button" class="comu-composer-pill" data-acao="abrir-composer"
        aria-label="Criar nova publicação">
        ${avatarHTML(euPessoa(), 'sm')}
        <span>Compartilhe com a turma…</span>
        <span class="comu-composer-pill-mais" aria-hidden="true">＋</span>
      </button>`;
    }
    return `
    <section class="comu-composer" aria-label="Nova publicação">
      <div class="comu-composer-topo">
        ${avatarHTML(euPessoa())}
        <textarea class="comu-composer-texto" rows="2" maxlength="800" placeholder="${esc(placeholder)}"
          data-rascunho="composer" data-foco="composer" aria-label="Texto da publicação">${esc(estado.rascunhos['composer'] ?? '')}</textarea>
      </div>
      <div class="comu-chips comu-composer-chips" role="group" aria-label="Categoria da publicação">
        ${chips.map((c) => `<button type="button" class="comu-chip${tipo === c.id ? ' comu-chip-ativo' : ''}" data-acao="comp-categoria" data-valor="${c.id}" aria-pressed="${tipo === c.id}">${c.rotulo}</button>`).join('')}
      </div>
      ${extras}
      ${estado.compImagem ? `
      <div class="comu-comp-foto">
        <img src="${esc(estado.compImagem)}" alt="Foto anexada à publicação" />
        <button type="button" class="comu-comp-foto-remover" data-acao="remover-foto-post"
          aria-label="Remover foto anexada">✕</button>
      </div>` : ''}
      <div class="comu-composer-rodape">
        <label class="comu-btn-foto">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="8.5" cy="8.5" r="1.6"/><path d="m21 15-4.5-4.5L6 21"/></svg>
          <span>${estado.compImagem ? 'Trocar foto' : 'Foto'}</span>
          <input type="file" accept="image/*" data-arquivo="post" hidden />
        </label>
        <span class="comu-composer-dica">${tipo === 'troca' ? 'A troca combinada não altera a escala oficial.' : 'Seja gentil: do outro lado tem um colega de turno.'}</span>
        <button type="button" class="comu-btn comu-btn-primario" data-acao="publicar" ${estado.publicando ? 'disabled' : ''}>
          ${estado.publicando ? 'Publicando…' : 'Publicar'}</button>
      </div>
    </section>`;
  }

  function feedHTML() {
    const filtros: Array<{ id: 'tudo' | Categoria; rotulo: string }> = [
      { id: 'tudo', rotulo: 'Tudo' },
      { id: 'geral', rotulo: 'Geral' },
      { id: 'folga', rotulo: 'Folga' },
      { id: 'troca', rotulo: 'Troca de turno' },
      { id: 'carona', rotulo: 'Carona' },
    ];
    const lista = postsVisiveis().filter((p) => estado.filtro === 'tudo' || p.categoria === estado.filtro);
    return `
    ${composerHTML()}
    <div class="comu-chips comu-filtros" role="group" aria-label="Filtrar o feed">
      ${filtros.map((f) => `<button type="button" class="comu-chip${estado.filtro === f.id ? ' comu-chip-ativo' : ''}" data-acao="filtro" data-valor="${f.id}" aria-pressed="${estado.filtro === f.id}">${f.rotulo}</button>`).join('')}
    </div>
    <div class="comu-lista">
      ${lista.length ? lista.map(postHTML).join('')
        : `<div class="comu-vazio"><p class="comu-vazio-titulo">Nada por aqui ainda</p>
           <p>Seja o primeiro a publicar nesta categoria.</p></div>`}
    </div>`;
  }

  function mensagemHTML(msg: Mensagem, anterior: Mensagem | undefined) {
    const minha = msg.autor_id === meuId;
    const pessoa = pessoaDe(msg.autor_id, msg.autor_nome, msg.autor_turma);
    const chave = `mensagem:${msg.id}`;
    const agrupada = anterior && anterior.autor_id === msg.autor_id
      && new Date(msg.created_at).getTime() - new Date(anterior.created_at).getTime() < 5 * 60_000;
    const reacoes = reacoesDe('mensagem', msg.id).filter((r) => r.total > 0);
    return `
    <div class="comu-msg-linha${minha ? ' comu-msg-minha' : ''}${agrupada ? ' comu-msg-agrupada' : ''}">
      ${minha ? '' : (agrupada ? '<span class="comu-msg-espaco"></span>' : avatarHTML(pessoa, 'sm'))}
      <div class="comu-msg-coluna">
        ${!minha && !agrupada ? `<p class="comu-msg-meta">
          <button type="button" class="comu-nome-btn" data-acao="perfil" data-id="${esc(msg.autor_id)}"
            data-nome="${esc(msg.autor_nome)}" data-turma="${esc(msg.autor_turma ?? '')}">${esc(msg.autor_nome)}</button>
          ${seloTurmaHTML(msg.autor_turma)}</p>` : ''}
        <div class="comu-msg-bolha-linha">
          <div class="comu-msg-bolha">
            <p>${esc(msg.texto)}</p>
            <span class="comu-msg-hora">${esc(horaFmt(msg.created_at))}</span>
          </div>
          <div class="comu-msg-acoes">
            <button type="button" class="comu-icone-btn comu-icone-mini" data-acao="picker-msg" data-id="${esc(msg.id)}"
              aria-label="Reagir à mensagem" aria-expanded="${estado.pickerMsg === msg.id}">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8.5 14.5c.8 1.2 2 1.8 3.5 1.8s2.7-.6 3.5-1.8"/><circle cx="9" cy="9.5" r=".6" fill="currentColor"/><circle cx="15" cy="9.5" r=".6" fill="currentColor"/></svg>
            </button>
            <div class="comu-menu-ancora">${botaoMenuHTML(chave)}${menuHTML(chave, 'mensagem', msg.id, msg.autor_id, msg.autor_nome, `Mensagem de ${msg.autor_nome}: “${msg.texto.slice(0, 80)}”`)}</div>
          </div>
        </div>
        ${estado.pickerMsg === msg.id ? `
          <div class="comu-picker" role="group" aria-label="Escolher reação">
            ${EMOJIS.map((e) => `<button type="button" data-acao="reagir-msg" data-id="${esc(msg.id)}" data-emoji="${esc(e)}" aria-label="Reagir com ${esc(e)}">${e}</button>`).join('')}
          </div>` : ''}
        ${reacoes.length ? `<div class="comu-msg-reacoes">
          ${reacoes.map((r) => `<button type="button" class="comu-reacao comu-reacao-mini${r.minha ? ' comu-reacao-minha' : ''}"
            data-acao="reagir-msg" data-id="${esc(msg.id)}" data-emoji="${esc(r.emoji)}" aria-pressed="${r.minha}">${r.emoji}<span>${r.total}</span></button>`).join('')}
        </div>` : ''}
      </div>
    </div>`;
  }

  function chatHTML() {
    const lista = estado.mensagens.filter(
      (m) => m.canal === estado.canal && !estado.bloqueados.has(m.autor_id),
    );
    const online = pessoasOnline();
    let corpo = '';
    let diaAnterior = '';
    lista.forEach((msg, i) => {
      const dia = msg.created_at.slice(0, 10);
      if (dia !== diaAnterior) {
        diaAnterior = dia;
        const rotulo = dia === isoDaqui(0) ? 'Hoje' : dia === isoDaqui(-1) ? 'Ontem' : dataCurta(dia);
        corpo += `<p class="comu-chat-dia"><span>${esc(rotulo)}</span></p>`;
      }
      corpo += mensagemHTML(msg, lista[i - 1]);
    });
    const canalAtual = CANAIS.find((c) => c.id === estado.canal);
    return `
    <section class="comu-chat-pagina${estado.chatEntrando ? ' comu-chat-entrando' : ''}" aria-label="Bate-papo da Comunidade CLT">
      <header class="comu-chat-topo">
        <button type="button" class="comu-voltar-btn" data-acao="fechar-chat" aria-label="Voltar para o feed">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>
          <span>Voltar</span>
        </button>
        <div class="comu-chat-titulo">
          <h2>Bate-papo</h2>
          <p><span class="comu-presenca-ponto" aria-hidden="true"></span>${totalOnline()} online agora${estado.modo === 'demo' ? ' · demonstração' : ''}</p>
        </div>
        <span class="comu-chat-canal-atual">${esc(canalAtual?.rotulo ?? 'Geral')}</span>
      </header>
      <div class="comu-chips comu-canais" role="group" aria-label="Canal do bate-papo">
        ${CANAIS.map((c) => `<button type="button" class="comu-chip${estado.canal === c.id ? ' comu-chip-ativo' : ''}" data-acao="canal" data-valor="${c.id}" aria-pressed="${estado.canal === c.id}">${c.rotulo}</button>`).join('')}
      </div>
      <div class="comu-presenca">
        <span class="comu-presenca-ponto" aria-hidden="true"></span>
        <strong>${totalOnline()} online agora</strong>
        <span class="comu-presenca-nomes">${online.slice(0, 6).map((p) => esc(p.id === meuId ? 'Você' : p.nome.split(' ')[0])).join(' · ')}${online.length > 6 ? ` · +${online.length - 6}` : ''}</span>
      </div>
      <div class="comu-chat-corpo" id="comu-chat-corpo">
        ${lista.length ? corpo : `<div class="comu-vazio"><p class="comu-vazio-titulo">Silêncio por aqui…</p>
          <p>Mande a primeira mensagem deste canal.</p></div>`}
        ${estado.digitando ? `<div class="comu-digitando" aria-live="polite">
          <span class="comu-digitando-pontos"><i></i><i></i><i></i></span>
          ${esc(estado.digitando.split(' ')[0])} está digitando…</div>` : ''}
      </div>
      <div class="comu-chat-rodape"><div class="comu-chat-enviar">
        <input type="text" class="comu-campo" placeholder="Mensagem para ${esc(CANAIS.find((c) => c.id === estado.canal)?.rotulo ?? 'o canal')}…"
          data-rascunho="chat" data-foco="chat" data-enter="enviar-msg" maxlength="800"
          value="${esc(estado.rascunhos['chat'] ?? '')}" aria-label="Escrever mensagem" autocomplete="off" />
        <button type="button" class="comu-btn comu-btn-primario comu-enviar-btn" data-acao="enviar-msg">Enviar</button>
      </div></div>
    </section>`;
  }

  function quadroHTML() {
    const trocas = postsVisiveis().filter((p) => p.categoria === 'troca');
    const caronas = postsVisiveis().filter((p) => p.categoria === 'carona');
    const abertas = trocas.filter((p) => p.dados?.status !== 'aceita').length;
    const comVaga = caronas.filter((p) => (p.dados?.reservas?.length ?? 0) < (p.dados?.vagas ?? 0)).length;
    return `
    <section aria-label="Trocas e caronas">
      <div class="comu-quadro-resumo">
        <div><strong>${abertas}</strong><span>${abertas === 1 ? 'troca aberta' : 'trocas abertas'}</span></div>
        <div><strong>${comVaga}</strong><span>${comVaga === 1 ? 'carona com vaga' : 'caronas com vaga'}</span></div>
      </div>
      <h3 class="comu-secao-titulo">Trocas de turno</h3>
      <div class="comu-lista">
        ${trocas.length ? trocas.map(postHTML).join('')
          : '<div class="comu-vazio"><p class="comu-vazio-titulo">Nenhum pedido de troca</p><p>Publique no feed escolhendo “Troca de turno”.</p></div>'}
      </div>
      <h3 class="comu-secao-titulo">Caronas</h3>
      <div class="comu-lista">
        ${caronas.length ? caronas.map(postHTML).join('')
          : '<div class="comu-vazio"><p class="comu-vazio-titulo">Nenhuma carona oferecida</p><p>Publique no feed escolhendo “Carona”.</p></div>'}
      </div>
    </section>`;
  }

  function denunciasHTML() {
    if (!ctx.souAdmin) return '';
    const lista = estado.denuncias;
    return `
    <section aria-label="Denúncias">
      <h3 class="comu-secao-titulo">Denúncias recebidas</h3>
      <p class="comu-denuncias-dica">Área do admin: revise, apague o conteúdo se for o caso e resolva a denúncia.</p>
      <div class="comu-lista">
        ${lista.length ? lista.map((d) => {
          const alvoExiste = d.alvo_tipo === 'post'
            ? estado.posts.some((p) => p.id === d.alvo_id)
            : d.alvo_tipo === 'mensagem'
              ? estado.mensagens.some((m) => m.id === d.alvo_id)
              : d.alvo_tipo === 'comentario'
                ? estado.comentarios.some((c) => c.id === d.alvo_id)
                : false;
          const tipoRotulo = d.alvo_tipo === 'post' ? 'Post'
            : d.alvo_tipo === 'mensagem' ? 'Mensagem'
            : d.alvo_tipo === 'comentario' ? 'Comentário' : 'Perfil';
          return `
          <article class="comu-denuncia">
            <header>
              <span class="comu-tag comu-tag-denuncia">${esc(tipoRotulo)}</span>
              <span class="comu-tempo">${esc(tempoAtras(d.created_at))}</span>
            </header>
            <p><strong>Motivo:</strong> ${esc(d.motivo)}</p>
            ${d.alvo_resumo ? `<p class="comu-denuncia-resumo">${esc(d.alvo_resumo)}</p>` : ''}
            <div class="comu-denuncia-acoes">
              ${alvoExiste && d.alvo_tipo !== 'perfil'
                ? `<button type="button" class="comu-btn comu-btn-perigo comu-btn-pequeno" data-acao="apagar-alvo-denuncia" data-tipo="${esc(d.alvo_tipo)}" data-id="${esc(d.alvo_id)}">Apagar conteúdo</button>`
                : '<span class="comu-tempo">Conteúdo já removido ou perfil</span>'}
              <button type="button" class="comu-btn comu-btn-suave comu-btn-pequeno" data-acao="resolver-denuncia" data-id="${esc(d.id)}">Marcar como resolvida</button>
            </div>
          </article>`;
        }).join('')
        : '<div class="comu-vazio"><p class="comu-vazio-titulo">Nenhuma denúncia</p><p>A comunidade está em paz por aqui.</p></div>'}
      </div>
    </section>`;
  }

  function perfilSheetHTML() {
    const pessoa = estado.perfilAberto;
    if (!pessoa) return '';
    const souEu = pessoa.id === meuId;
    const bloqueado = estado.bloqueados.has(pessoa.id);
    const proxima = pessoa.proximaFolgaDias === null ? null
      : pessoa.proximaFolgaDias === 0 ? 'De folga hoje'
      : pessoa.proximaFolgaDias === 1 ? 'Folga amanhã'
      : `Folga em ${pessoa.proximaFolgaDias} dias`;
    return `
    <div class="comu-overlay" data-acao="fechar-overlay">
      <div class="comu-sheet" role="dialog" aria-modal="true" aria-label="Perfil de ${esc(pessoa.nome)}">
        <span class="comu-sheet-alca" aria-hidden="true"></span>
        <div class="comu-perfil-topo">
          <span class="comu-avatar comu-avatar-lg comu-grad-${gradiente(pessoa.id)}" aria-hidden="true">${esc(iniciais(pessoa.nome))}${pessoa.online ? '<i class="comu-online-ponto"></i>' : ''}</span>
          <div>
            <h3>${esc(pessoa.nome)}${souEu ? ' (você)' : ''}</h3>
            <p class="comu-perfil-meta">${seloTurmaHTML(pessoa.turma)} ${chipStatusHTML(pessoa)}
              ${pessoa.online ? '<span class="comu-chip-status comu-chip-online">Online agora</span>' : ''}</p>
          </div>
        </div>
        <div class="comu-perfil-grade">
          <div><small>Turma</small><strong>${esc(rotuloTurma(pessoa.turma) ?? 'Não informada')}</strong></div>
          <div><small>Hoje</small><strong>${pessoa.folgaHoje === null ? 'Status privado' : pessoa.folgaHoje ? 'De folga' : 'Trabalhando'}</strong></div>
          <div><small>Próxima folga</small><strong>${esc(proxima ?? '—')}</strong></div>
        </div>
        ${souEu ? `
        <label class="comu-toggle-linha">
          <span><strong>Mostrar se estou trabalhando/de folga</strong>
          <small>Os colegas veem seu status de hoje e a contagem pra próxima folga.</small></span>
          <button type="button" class="comu-toggle${estado.mostrarStatus ? ' comu-toggle-ligado' : ''}"
            data-acao="alternar-status" role="switch" aria-checked="${estado.mostrarStatus}"
            aria-label="Mostrar se estou trabalhando ou de folga"><i></i></button>
        </label>` : `
        <div class="comu-perfil-acoes">
          <button type="button" class="comu-btn ${bloqueado ? 'comu-btn-suave' : 'comu-btn-perigo'}"
            data-acao="bloquear" data-id="${esc(pessoa.id)}" data-nome="${esc(pessoa.nome)}">
            ${bloqueado ? 'Desbloquear' : 'Bloquear'}</button>
          <button type="button" class="comu-btn comu-btn-suave"
            data-acao="denunciar" data-tipo="perfil" data-id="${esc(pessoa.id)}"
            data-resumo="Perfil de ${esc(pessoa.nome)}">Denunciar</button>
        </div>`}
        <button type="button" class="comu-btn comu-btn-suave comu-btn-largo" data-acao="fechar-sheet">Fechar</button>
      </div>
    </div>`;
  }

  function denunciaSheetHTML() {
    const alvo = estado.denunciaAlvo;
    if (!alvo) return '';
    const motivos = ['Ofensa ou desrespeito', 'Spam ou propaganda', 'Exposição de dados pessoais', 'Conteúdo impróprio', 'Outro'];
    return `
    <div class="comu-overlay" data-acao="fechar-overlay">
      <div class="comu-sheet" role="dialog" aria-modal="true" aria-label="Denunciar conteúdo">
        <span class="comu-sheet-alca" aria-hidden="true"></span>
        <h3 class="comu-sheet-titulo">Denunciar</h3>
        <p class="comu-sheet-texto">${esc(alvo.resumo)}</p>
        <div class="comu-motivos" role="radiogroup" aria-label="Motivo da denúncia">
          ${motivos.map((m) => `<button type="button" class="comu-motivo${estado.denunciaMotivo === m ? ' comu-motivo-ativo' : ''}"
            data-acao="denuncia-motivo" data-valor="${esc(m)}" role="radio" aria-checked="${estado.denunciaMotivo === m}">${esc(m)}</button>`).join('')}
        </div>
        <div class="comu-perfil-acoes">
          <button type="button" class="comu-btn comu-btn-suave" data-acao="fechar-sheet">Cancelar</button>
          <button type="button" class="comu-btn comu-btn-perigo" data-acao="enviar-denuncia">Enviar denúncia</button>
        </div>
      </div>
    </div>`;
  }

  function regrasHTML() {
    const regras = [
      ['Respeito acima de tudo', 'Aqui é papo de colega pra colega. Sem ofensas, deboche ou perseguição — discordar pode, desrespeitar não.'],
      ['Nada de expor chefia ou empresa', 'Não poste nomes de chefes, documentos internos, fotos de áreas restritas nem informações da empresa. A comunidade é dos colegas, não um mural de denúncias.'],
      ['Print é possível', 'Tudo que você escrever pode ser fotografado e compartilhado fora daqui. Pense antes de postar algo que você não falaria no vestiário.'],
      ['Troca combinada não muda a escala oficial', 'Aceitar uma troca aqui é só um combinado entre colegas. A escala oficial continua valendo até a empresa confirmar a mudança pelos canais dela.'],
      ['Espaço de adultos', 'A comunidade é para maiores de idade, colegas de turno. Conteúdo impróprio é removido e pode gerar suspensão.'],
    ];
    return `
    <section class="comu-regras" aria-label="Regras da comunidade">
      <p class="comu-kicker">Antes de entrar</p>
      <h2 class="comu-titulo">Comunidade <em>CLT</em></h2>
      <p class="comu-regras-sub">Um espaço só dos colegas de turno: feed, bate-papo, trocas e caronas.
        Pra manter o clima bom, todo mundo aceita as mesmas regras.</p>
      ${estado.modo === 'demo' ? '<p class="comu-demo-banner">Demonstração · dados fictícios — aguardando ativação</p>' : ''}
      <ol class="comu-regras-lista">
        ${regras.map(([titulo, texto], i) => `
          <li><span class="comu-regras-num">${i + 1}</span>
            <div><strong>${esc(titulo)}</strong><p>${esc(texto)}</p></div></li>`).join('')}
      </ol>
      <button type="button" class="comu-btn comu-btn-primario comu-btn-largo comu-btn-grande" data-acao="aceitar-regras">
        Li e aceito as regras — entrar</button>
      <button type="button" class="comu-btn comu-btn-suave comu-btn-largo" data-acao="voltar">Agora não, voltar</button>
    </section>`;
  }

  function cabecalhoComunidadeHTML() {
    const folga = pessoasDeFolgaHoje();
    const chipMeu = minhaFolgaHoje === null ? ''
      : minhaFolgaHoje
        ? '<span class="comu-chip-status comu-chip-folga">Você está de folga hoje</span>'
        : '<span class="comu-chip-status comu-chip-trabalho">Você está trabalhando hoje</span>';
    const chipContagem = diasPraFolga === null || diasPraFolga === 0 ? ''
      : `<span class="comu-chip-status comu-chip-contagem">${diasPraFolga === 1 ? 'Folga amanhã' : `Folga em ${diasPraFolga} dias`}</span>`;
    return `
    <div class="comu-topo">
      <button type="button" class="comu-btn comu-btn-suave comu-btn-pequeno" data-acao="voltar">← Voltar</button>
      <span class="comu-modo-selo ${estado.modo === 'demo' ? 'comu-modo-demo' : 'comu-modo-live'}">
        ${estado.modo === 'demo' ? 'Demonstração' : '● Ao vivo'}</span>
    </div>
    <header class="comu-cabecalho">
      <p class="comu-kicker">Colegas de turno, um só lugar</p>
      <h2 class="comu-titulo">Comunidade <em>CLT</em></h2>
      <p class="comu-presenca-linha"><span class="comu-presenca-ponto" aria-hidden="true"></span>
        <strong>${totalOnline()} online agora</strong>
        <span class="comu-tempo">· feed, bate-papo, trocas &amp; caronas</span></p>
      <p class="comu-meus-chips">${chipMeu}${chipContagem}</p>
      ${estado.modo === 'demo'
        ? '<p class="comu-demo-banner">Demonstração · dados fictícios — aguardando ativação</p>' : ''}
    </header>
    <section class="comu-stories" aria-label="Status dos colegas">
      <div class="comu-stories-trilho">
        <div class="comu-story">
          <span class="comu-story-meu">
            ${temStatus(meuId)
              ? avatarHTML(euPessoa(), 'lg', true)
              : `<button type="button" class="comu-avatar comu-avatar-lg comu-grad-${gradiente(meuId)}"
                  data-acao="novo-status" aria-label="Adicionar seu status">${esc(iniciais(meuNome))}</button>`}
            <button type="button" class="comu-story-mais" data-acao="novo-status"
              aria-label="Adicionar ao seu status">+</button>
          </span>
          <span>Seu status</span>
          <small>${minhaFolgaHoje ? 'De folga hoje' : esc(rotuloTurma(minhaTurma) ?? '')}</small>
        </div>
        ${autoresStatus().filter((a) => a.pessoa.id !== meuId).map((a) => `
          <div class="comu-story">
            ${avatarHTML(a.pessoa, 'lg', true)}
            <span>${esc(a.pessoa.nome.split(' ')[0])}</span>
            <small>${a.pessoa.folgaHoje ? 'De folga hoje' : esc(rotuloTurma(a.pessoa.turma) ?? '')}</small>
          </div>`).join('')}
        ${folga.filter((p) => p.id !== meuId && !temStatus(p.id)).map((p) => `
          <div class="comu-story">
            ${avatarHTML(p, 'lg', true)}
            <span>${esc(p.nome.split(' ')[0])}</span>
            <small>De folga hoje</small>
          </div>`).join('')}
      </div>
    </section>`;
  }

  function statusViewerHTML() {
    const viewer = estado.statusViewer;
    if (!viewer) return '';
    const autor = autoresStatus().find((a) => a.pessoa.id === viewer.autorId);
    if (!autor) return '';
    const item = autor.itens[viewer.indice];
    if (!item) return '';
    return `
    <div class="comu-status-viewer" role="dialog" aria-modal="true"
      aria-label="Status de ${esc(autor.pessoa.nome)}">
      <div class="comu-status-fundo comu-status-fundo-${item.fundo % 8}" aria-hidden="true">
        ${item.imagem ? `<img src="${esc(item.imagem)}" alt="" />` : ''}
      </div>
      <div class="comu-status-topo">
        <div class="comu-status-barras" aria-hidden="true">
          ${autor.itens.map((_, i) => `
            <span class="comu-status-barra"><i class="${i < viewer.indice ? 'comu-status-cheia'
              : i === viewer.indice ? `comu-status-rodando${viewer.pausado ? ' comu-status-pausada' : ''}` : ''}"
              ${i === viewer.indice ? `style="animation-duration:${statusRestante}ms"` : ''}></i></span>`).join('')}
        </div>
        <div class="comu-status-quem">
          <span class="comu-avatar comu-avatar-sm comu-grad-${gradiente(autor.pessoa.id)}" aria-hidden="true">${esc(iniciais(autor.pessoa.nome))}</span>
          <strong>${esc(autor.pessoa.id === meuId ? 'Você' : autor.pessoa.nome)}</strong>
          <span>${esc(tempoAtras(item.created_at))}${autor.pessoa.turma ? ` · ${esc(rotuloTurma(autor.pessoa.turma) ?? '')}` : ''}</span>
          <button type="button" class="comu-status-fechar" data-acao="fechar-status"
            aria-label="Fechar status">✕</button>
        </div>
      </div>
      ${item.texto ? `<p class="comu-status-texto${item.imagem ? ' comu-status-texto-foto' : ''}">${esc(item.texto)}</p>` : ''}
      <button type="button" class="comu-status-zona comu-status-zona-esq" data-acao="status-anterior"
        aria-label="Status anterior"></button>
      <button type="button" class="comu-status-zona comu-status-zona-dir" data-acao="status-proximo"
        aria-label="Próximo status"></button>
      <div class="comu-status-rodape">
        ${autor.pessoa.id === meuId
          ? `<button type="button" class="comu-status-add" data-acao="novo-status">+ Adicionar ao status</button>`
          : `<input type="text" class="comu-status-resposta" placeholder="Responder a ${esc(autor.pessoa.nome.split(' ')[0])}…"
              data-rascunho="status-resposta" data-foco="status-resposta" data-enter="responder-status"
              value="${esc(estado.rascunhos['status-resposta'] ?? '')}" maxlength="300"
              aria-label="Responder ao status" />
            <button type="button" class="comu-status-coracao" data-acao="curtir-status"
              aria-label="Curtir status">❤️</button>`}
      </div>
    </div>`;
  }

  function statusSheetHTML() {
    if (!estado.statusSheet) return '';
    return `
    <div class="comu-overlay" data-acao="fechar-overlay-status">
      <section class="comu-sheet comu-status-sheet" role="dialog" aria-modal="true" aria-label="Novo status">
        <h3>Seu status</h3>
        <p class="comu-sheet-sub">Visível por 24h pra quem entrar na comunidade.</p>
        <textarea class="comu-composer-texto" rows="3" maxlength="280"
          placeholder="Como tá seu dia? Folga, turno, carona…"
          data-rascunho="status-texto" data-foco="status-texto"
          aria-label="Texto do status">${esc(estado.rascunhos['status-texto'] ?? '')}</textarea>
        ${estado.statusImagem ? `
        <div class="comu-comp-foto">
          <img src="${esc(estado.statusImagem)}" alt="Foto do status" />
          <button type="button" class="comu-comp-foto-remover" data-acao="remover-foto-status"
            aria-label="Remover foto do status">✕</button>
        </div>` : ''}
        <div class="comu-composer-rodape">
          <label class="comu-btn-foto">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="8.5" cy="8.5" r="1.6"/><path d="m21 15-4.5-4.5L6 21"/></svg>
            <span>${estado.statusImagem ? 'Trocar foto' : 'Foto'}</span>
            <input type="file" accept="image/*" data-arquivo="status" hidden />
          </label>
          <button type="button" class="comu-btn comu-btn-suave" data-acao="fechar-status-sheet">Cancelar</button>
          <button type="button" class="comu-btn comu-btn-primario" data-acao="publicar-status">Publicar status</button>
        </div>
      </section>
    </div>`;
  }

  function tabBarHTML() {
    const abas: Array<{ id: Aba; rotulo: string; icone: string; selo?: number }> = [
      {
        id: 'feed', rotulo: 'Feed',
        icone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><path d="M3 9h18M8 15h5"/></svg>',
      },
      {
        id: 'chat', rotulo: 'Bate-papo',
        icone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>',
      },
      {
        id: 'quadro', rotulo: 'Trocas & Caronas',
        icone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 3l4 4-4 4"/><path d="M21 7H8a4 4 0 0 0-4 4"/><path d="M7 21l-4-4 4-4"/><path d="M3 17h13a4 4 0 0 0 4-4"/></svg>',
      },
    ];
    if (ctx.souAdmin) {
      abas.push({
        id: 'denuncias', rotulo: 'Denúncias', selo: estado.denuncias.length,
        icone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l7 3v5c0 4.6-3 8.4-7 10-4-1.6-7-5.4-7-10V6z"/><path d="M9.5 12l2 2 3.5-4"/></svg>',
      });
    }
    return `
    <nav class="comu-tabbar" role="tablist" aria-label="Áreas da comunidade">
      ${abas.map((a) => `
        <button type="button" role="tab" class="comu-tab${estado.aba === a.id ? ' comu-tab-ativa' : ''}"
          data-acao="aba" data-valor="${a.id}" aria-selected="${estado.aba === a.id}">
          ${a.icone}<span>${a.rotulo}</span>
          ${a.selo ? `<i class="comu-tab-selo">${a.selo}</i>` : ''}
        </button>`).join('')}
    </nav>`;
  }

  // ----- render -----

  function conteudoHTML(): string {
    if (estado.carregando) {
      return `<div class="comu-carregando" aria-live="polite">
        <span class="comu-spinner" aria-hidden="true"></span>
        <p>Abrindo a Comunidade CLT…</p></div>`;
    }
    if (estado.suspenso) {
      return `<section class="comu-regras">
        <p class="comu-kicker">Comunidade CLT</p>
        <h2 class="comu-titulo">Acesso <em>suspenso</em></h2>
        <p class="comu-regras-sub">Seu acesso à comunidade está suspenso no momento.
          Se você acha que foi um engano, fale com a administração do app.</p>
        <button type="button" class="comu-btn comu-btn-suave comu-btn-largo" data-acao="voltar">Voltar</button>
      </section>`;
    }
    if (!estado.aceitou) return regrasHTML();
    if (estado.aba === 'chat') return chatHTML(); // página dedicada tela cheia
    const corpo = estado.aba === 'feed' ? feedHTML()
      : estado.aba === 'quadro' ? quadroHTML()
      : denunciasHTML();
    return `${cabecalhoComunidadeHTML()}${corpo}${tabBarHTML()}`;
  }

  function render() {
    if (!estado.ativo) return;
    const raiz = app.querySelector<HTMLElement>('#comu-conteudo');
    if (!raiz) return;
    // preserva foco/cursor e rolagem entre re-renderizações (realtime, reações…)
    const ativoEl = document.activeElement as HTMLElement | null;
    const foco = ativoEl?.dataset?.foco;
    const selecao = ativoEl instanceof HTMLInputElement || ativoEl instanceof HTMLTextAreaElement
      ? ativoEl.selectionStart : null;
    const rolagemY = window.scrollY;
    const chatAntes = raiz.querySelector<HTMLElement>('#comu-chat-corpo');
    const chatScrollAntes = chatAntes ? chatAntes.scrollTop : null;
    const chatNoFim = chatAntes
      ? chatAntes.scrollHeight - chatAntes.scrollTop - chatAntes.clientHeight < 90 : false;
    document.body.classList.toggle('comu-chat-aberto', estado.aba === 'chat' && estado.aceitou);
    document.body.classList.toggle('comu-status-aberto', Boolean(estado.statusViewer));
    raiz.innerHTML = conteudoHTML()
      + perfilSheetHTML()
      + denunciaSheetHTML()
      + statusSheetHTML()
      + statusViewerHTML()
      + (estado.toast ? `<div class="comu-toast" role="status">${esc(estado.toast)}</div>` : '');
    if (foco) {
      const alvo = raiz.querySelector<HTMLElement>(`[data-foco="${CSS.escape(foco)}"]`);
      if (alvo) {
        alvo.focus();
        if (selecao !== null && (alvo instanceof HTMLInputElement || alvo instanceof HTMLTextAreaElement)) {
          try { alvo.setSelectionRange(selecao, selecao); } catch { /* campo de data/hora */ }
        }
      }
    } else if (estado.aba !== 'chat') {
      window.scrollTo(0, rolagemY);
    }
    if (estado.aba === 'chat') {
      const corpo = raiz.querySelector<HTMLElement>('#comu-chat-corpo');
      if (corpo) {
        if (estado.rolarChat || chatNoFim) corpo.scrollTop = corpo.scrollHeight;
        else if (chatScrollAntes !== null) corpo.scrollTop = chatScrollAntes;
      }
      estado.rolarChat = false;
      estado.chatEntrando = false;
    }
  }

  function abrirChat() {
    estado.aba = 'chat';
    estado.chatEntrando = true;
    estado.menuAberto = null;
    estado.pickerMsg = null;
    estado.rolarChat = true;
    if (location.hash !== '#comunidade/bate-papo') {
      history.pushState(null, '', '#comunidade/bate-papo');
      historicoChat = true;
    }
    render();
  }
  function fecharChat(voltarHistorico = true) {
    estado.aba = 'feed';
    estado.menuAberto = null;
    estado.pickerMsg = null;
    if (voltarHistorico && historicoChat) {
      historicoChat = false;
      history.back(); // popstate confirma; já estamos no feed
    } else if (location.hash === '#comunidade/bate-papo') {
      history.replaceState(null, '', '#comunidade');
    }
    render();
    window.scrollTo(0, 0);
  }
  function aoVoltarHistorico() {
    if (!estado.ativo) return;
    if (estado.statusViewer && location.hash !== '#comunidade/status') {
      historicoStatus = false;
      fecharStatus(false);
      return;
    }
    if (estado.aba === 'chat' && location.hash !== '#comunidade/bate-papo') {
      historicoChat = false;
      fecharChat(false);
    }
  }

  // ----- eventos (delegação) -----

  function aoClicar(evento: Event) {
    const alvo = evento.target as HTMLElement;
    const botao = alvo.closest<HTMLElement>('[data-acao]');
    // clique fora fecha menus abertos
    if (!botao || botao.dataset.acao !== 'menu') {
      if (estado.menuAberto && !alvo.closest('.comu-menu')) {
        estado.menuAberto = null;
        estado.confirmarApagar = null;
        if (!botao) { render(); return; }
      }
    }
    if (!botao) return;
    const acao = botao.dataset.acao ?? '';
    const id = botao.dataset.id ?? '';

    switch (acao) {
      case 'voltar':
        limpar();
        ctx.voltar();
        break;
      case 'aceitar-regras':
        void aceitarRegras();
        break;
      case 'aba': {
        const destino = (botao.dataset.valor ?? 'feed') as Aba;
        if (destino === 'chat') { abrirChat(); break; }
        estado.aba = destino;
        estado.menuAberto = null;
        estado.pickerMsg = null;
        render();
        window.scrollTo(0, 0);
        break;
      }
      case 'fechar-chat':
        fecharChat();
        break;
      case 'abrir-composer':
        estado.compAberto = true;
        render();
        app.querySelector<HTMLElement>('[data-foco="composer"]')?.focus();
        break;
      case 'salvar-post': {
        if (estado.salvos.has(id)) estado.salvos.delete(id);
        else estado.salvos.add(id);
        try {
          localStorage.setItem(`escala-facil:comunidade-salvos:${meuId}`,
            JSON.stringify([...estado.salvos]));
        } catch { /* sem storage, vale na sessao */ }
        render();
        break;
      }
      case 'compartilhar-post': {
        const post = estado.posts.find((p) => p.id === id);
        const texto = post ? `${post.autor_nome} na Comunidade CLT: ${post.texto}` : 'Comunidade CLT';
        if (navigator.share) {
          void navigator.share({ title: 'Comunidade CLT', text: texto }).catch(() => { /* cancelou */ });
        } else if (navigator.clipboard) {
          void navigator.clipboard.writeText(texto)
            .then(() => toast('Texto copiado pra compartilhar ✓'))
            .catch(() => toast('Não consegui copiar agora.'));
        } else {
          toast('Compartilhamento não disponível neste aparelho.');
        }
        break;
      }
      case 'filtro':
        estado.filtro = (botao.dataset.valor ?? 'tudo') as 'tudo' | Categoria;
        render();
        break;
      case 'canal':
        estado.canal = (botao.dataset.valor ?? 'geral') as Canal;
        estado.digitando = null;
        estado.rolarChat = true;
        render();
        break;
      case 'comp-categoria':
        estado.compCategoria = (botao.dataset.valor ?? 'geral') as Categoria | 'enquete';
        render();
        break;
      case 'comp-turno':
        estado.compTurno = botao.dataset.valor ?? 'A';
        render();
        break;
      case 'comp-vagas':
        estado.compVagas = Number(botao.dataset.valor ?? 2);
        render();
        break;
      case 'comp-mais-opcao':
        estado.compOpcoesQtd = Math.min(4, estado.compOpcoesQtd + 1);
        render();
        break;
      case 'publicar':
        void publicar();
        break;
      case 'reagir-post':
        void reagir('post', id, botao.dataset.emoji ?? '❤️');
        break;
      case 'reagir-msg':
        void reagir('mensagem', id, botao.dataset.emoji ?? '❤️');
        break;
      case 'picker-msg':
        estado.pickerMsg = estado.pickerMsg === id ? null : id;
        render();
        break;
      case 'alternar-comentarios':
        if (estado.comentariosAbertos.has(id)) estado.comentariosAbertos.delete(id);
        else estado.comentariosAbertos.add(id);
        render();
        break;
      case 'comentar':
        void comentar(id);
        break;
      case 'votar':
        void votar(id, Number(botao.dataset.opcao ?? 0));
        break;
      case 'aceitar-troca': {
        const post = estado.posts.find((p) => p.id === id);
        if (post) aceitarTroca(post);
        break;
      }
      case 'reservar-carona': {
        const post = estado.posts.find((p) => p.id === id);
        if (post) reservarCarona(post);
        break;
      }
      case 'menu': {
        const chave = botao.dataset.chave ?? '';
        estado.menuAberto = estado.menuAberto === chave ? null : chave;
        estado.confirmarApagar = null;
        render();
        break;
      }
      case 'confirmar-apagar':
        estado.confirmarApagar = botao.dataset.chave ?? null;
        render();
        break;
      case 'apagar':
        void apagar((botao.dataset.tipo ?? 'post') as AlvoTipo, id);
        break;
      case 'apagar-alvo-denuncia':
        void apagar((botao.dataset.tipo ?? 'post') as AlvoTipo, id);
        break;
      case 'denunciar':
        estado.denunciaAlvo = {
          tipo: (botao.dataset.tipo ?? 'post') as AlvoTipo,
          id,
          resumo: botao.dataset.resumo ?? 'Conteúdo denunciado',
        };
        estado.perfilAberto = null;
        estado.menuAberto = null;
        render();
        break;
      case 'denuncia-motivo':
        estado.denunciaMotivo = botao.dataset.valor ?? 'Outro';
        render();
        break;
      case 'enviar-denuncia':
        void enviarDenuncia();
        break;
      case 'resolver-denuncia':
        void resolverDenuncia(id);
        break;
      case 'bloquear': {
        const pessoa = pessoaDe(id, botao.dataset.nome ?? 'Colega', null);
        void alternarBloqueio(pessoa);
        break;
      }
      case 'perfil': {
        const turma = botao.dataset.turma ? botao.dataset.turma : null;
        estado.perfilAberto = pessoaDe(id, botao.dataset.nome ?? 'Colega', turma);
        render();
        break;
      }
      case 'alternar-status':
        void alternarMostrarStatus();
        break;
      case 'abrir-status':
        abrirStatus(id);
        break;
      case 'fechar-status':
        fecharStatus();
        break;
      case 'status-proximo':
        avancarStatus(1);
        break;
      case 'status-anterior':
        avancarStatus(-1);
        break;
      case 'curtir-status':
        toast('Você curtiu esse status ❤️');
        break;
      case 'novo-status':
        window.clearTimeout(timerStatus);
        estado.statusViewer = null;
        estado.statusSheet = true;
        render();
        app.querySelector<HTMLElement>('[data-foco="status-texto"]')?.focus();
        break;
      case 'fechar-status-sheet':
        estado.statusSheet = false;
        render();
        break;
      case 'fechar-overlay-status':
        if (alvo === botao) { estado.statusSheet = false; render(); }
        break;
      case 'publicar-status':
        void publicarStatus();
        break;
      case 'remover-foto-post':
        estado.compImagem = null;
        estado.compImagemBlob = null;
        render();
        break;
      case 'remover-foto-status':
        estado.statusImagem = null;
        estado.statusImagemBlob = null;
        render();
        break;
      case 'enviar-msg':
        void enviarMensagem();
        break;
      case 'fechar-sheet':
        estado.perfilAberto = null;
        estado.denunciaAlvo = null;
        render();
        break;
      case 'fechar-overlay':
        if (alvo === botao) {
          estado.perfilAberto = null;
          estado.denunciaAlvo = null;
          render();
        }
        break;
      default:
        break;
    }
  }

  function aoDigitar(evento: Event) {
    const campo = evento.target as HTMLInputElement | HTMLTextAreaElement;
    const chave = campo.dataset?.rascunho;
    if (!chave) return;
    estado.rascunhos[chave] = campo.value;
    if (chave === 'chat' && campo.value.trim()) avisarDigitando();
  }

  function aoTeclar(evento: KeyboardEvent) {
    const campo = evento.target as HTMLElement;
    if (estado.statusViewer && (evento.key === 'ArrowRight' || evento.key === 'ArrowLeft')) {
      avancarStatus(evento.key === 'ArrowRight' ? 1 : -1);
      return;
    }
    if (evento.key === 'Escape') {
      if (estado.statusViewer) { fecharStatus(); return; }
      if (estado.statusSheet) { estado.statusSheet = false; render(); return; }
      if (estado.aba === 'chat' && !estado.perfilAberto && !estado.denunciaAlvo && !estado.menuAberto) {
        fecharChat();
        return;
      }
      if (estado.perfilAberto || estado.denunciaAlvo || estado.menuAberto) {
        estado.perfilAberto = null;
        estado.denunciaAlvo = null;
        estado.menuAberto = null;
        render();
      }
      return;
    }
    if (evento.key !== 'Enter') return;
    const enter = campo.dataset?.enter;
    if (!enter) return;
    evento.preventDefault();
    if (enter === 'responder-status') {
      const texto = (estado.rascunhos['status-resposta'] ?? '').trim();
      if (texto) {
        estado.rascunhos['status-resposta'] = '';
        toast(estado.modo === 'demo'
          ? 'Resposta enviada (demonstração) ✓'
          : 'Resposta enviada ✓');
        render();
      }
    }
    if (enter === 'enviar-msg') void enviarMensagem();
    if (enter === 'comentar') void comentar(campo.dataset.id ?? '');
  }

  // ----- montagem -----

  app.innerHTML = `${ctx.cabecalho(ctx.botaoSair())}
    <main class="comu" id="comu-conteudo"></main>
    ${ctx.rodape}`;
  ctx.ligarSair();
  const raiz = app.querySelector<HTMLElement>('#comu-conteudo');
  raiz?.addEventListener('click', aoClicar);
  raiz?.addEventListener('input', aoDigitar);
  raiz?.addEventListener('keydown', aoTeclar);
  raiz?.addEventListener('change', (evento) => {
    const campo = evento.target as HTMLInputElement;
    const destino = campo.dataset?.arquivo;
    const arquivo = campo.files?.[0];
    if (!destino || !arquivo) return;
    void processarImagem(arquivo).then((resultado) => {
      if (!resultado || !estado.ativo) return;
      if (destino === 'post') {
        estado.compImagem = resultado.dataUrl;
        estado.compImagemBlob = resultado.blob;
      } else {
        estado.statusImagem = resultado.dataUrl;
        estado.statusImagemBlob = resultado.blob;
      }
      render();
    });
  });
  // segurar o dedo no status pausa (igual WhatsApp/Insta)
  raiz?.addEventListener('pointerdown', (evento) => {
    if (!estado.statusViewer) return;
    const alvo = evento.target as HTMLElement;
    if (alvo.closest('.comu-status-rodape, .comu-status-fechar')) return;
    pausarStatus(true);
  });
  const soltarStatus = () => { if (estado.statusViewer?.pausado) pausarStatus(false); };
  raiz?.addEventListener('pointerup', soltarStatus);
  raiz?.addEventListener('pointercancel', soltarStatus);
  window.addEventListener('popstate', aoVoltarHistorico);
  if (location.hash === '#comunidade/bate-papo') {
    estado.aba = 'chat';
    estado.chatEntrando = true;
    estado.rolarChat = true;
    historicoChat = true;
  }
  render();
  await sondarECarregar();
}
