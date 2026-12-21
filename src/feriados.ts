// Feriados nacionais brasileiros no calendário (v26).
//
// Fixos + móveis calculados pela Páscoa (Carnaval, Sexta-feira Santa,
// Corpus Christi). Cada feriado tem identidade visual própria — cores,
// ícone, partícula animada e texto — e o clique no dia abre um modal
// temático (Natal com neve, Finados em preto elegante com vela, etc.).
//
// Só leitura e cálculo local: nenhum dado do colaborador muda.

import { hoje, isoDe, somarDias, formatarCompleto, type DiaInfo } from './escala';

export const VERSAO_FERIADOS = 'feriados-v28-aviso-conselhos';

export interface Feriado {
  id: string;
  nome: string;
  data: Date;
  iso: string;
  /** 'nacional' = feriado nacional; 'facultativo' = ponto facultativo nacional */
  tipo: 'nacional' | 'facultativo';
  icone: string;
  /** gradiente do topo do modal (fundo escuro, texto claro) */
  gradiente: string;
  /** cor de acento do tema */
  acento: string;
  /** partícula que cai/flutua no modal */
  particula: string;
  /** classe da animação das partículas */
  animacao: 'cai' | 'flutua' | 'brilha';
  significado: string;
  dica: string;
}

interface Definicao {
  id: string;
  nome: string;
  tipo: 'nacional' | 'facultativo';
  icone: string;
  gradiente: string;
  acento: string;
  particula: string;
  animacao: Feriado['animacao'];
  significado: string;
  dica: string;
  /** data no ano: fixa (mês 1-12, dia) ou deslocamento da Páscoa em dias */
  fixa?: [number, number];
  pascoa?: number;
}

const DEFINICOES: Definicao[] = [
  {
    id: 'ano-novo', nome: 'Confraternização Universal', tipo: 'nacional', fixa: [1, 1],
    icone: '🎆', particula: '✦', animacao: 'brilha', acento: '#f2c078',
    gradiente: 'linear-gradient(150deg,#101d42,#1d3a7a 55%,#7a3a8c)',
    significado: 'O primeiro dia do ano, celebrado no mundo inteiro como o começo de um novo ciclo — no Brasil, feriado nacional desde 1935.',
    dica: 'Se for brindar, não dirija depois: combine carona ou aplicativo antes da festa. Durma bem antes do primeiro turno do ano — começar o ciclo descansado faz diferença. 🎆',
  },
  {
    id: 'carnaval', nome: 'Carnaval', tipo: 'facultativo', pascoa: -47,
    icone: '🎭', particula: '🎊', animacao: 'cai', acento: '#ffb03a',
    gradiente: 'linear-gradient(150deg,#5b1160,#a4137c 55%,#e8542f)',
    significado: 'A terça-feira de Carnaval é ponto facultativo nacional — na prática, muita empresa para e a folia toma as ruas do país.',
    dica: 'Sol, multidão e pouca água derrubam qualquer um: hidrate-se, use protetor e coma antes de sair. E se beber, nada de dirigir — volte de aplicativo ou com quem não bebeu. 🎭',
  },
  {
    id: 'sexta-santa', nome: 'Sexta-feira Santa', tipo: 'nacional', pascoa: -2,
    icone: '🕊️', particula: '✦', animacao: 'flutua', acento: '#d9c8a9',
    gradiente: 'linear-gradient(150deg,#2b2118,#57402a 60%,#8a6a44)',
    significado: 'Dia de recolhimento para os cristãos, que lembram a crucificação de Jesus. É feriado nacional e antecede o Domingo de Páscoa.',
    dica: 'Estrada cheia pede paciência: saia sem pressa, pare para descansar a cada duas horas e respeite os limites de velocidade. Chegar bem vale mais que chegar cedo. 🕊️',
  },
  {
    id: 'tiradentes', nome: 'Tiradentes', tipo: 'nacional', fixa: [4, 21],
    icone: '⚖️', particula: '✦', animacao: 'flutua', acento: '#9fd8c9',
    gradiente: 'linear-gradient(150deg,#0c2e2a,#14665a 60%,#2e8b74)',
    significado: 'Homenagem a Joaquim José da Silva Xavier, o Tiradentes, mártir da Inconfidência Mineira, executado em 21 de abril de 1792.',
    dica: 'Aproveite para cuidar da saúde: exame atrasado, caminhada ou só um dia sem tela. Pequenas pausas evitam o cansaço acumulado virar doença. ⚖️',
  },
  {
    id: 'dia-do-trabalho', nome: 'Dia do Trabalhador', tipo: 'nacional', fixa: [5, 1],
    icone: '💪', particula: '✦', animacao: 'brilha', acento: '#ffb03a',
    gradiente: 'linear-gradient(150deg,#4a1408,#9c3410 60%,#e86a2f)',
    significado: 'Celebrado em dezenas de países em memória das lutas por jornada justa e direitos de quem trabalha — como você.',
    dica: 'Seu corpo é sua ferramenta de trabalho: alongue-se, hidrate-se durante o turno e não pule refeições. Cuidar de você também é direito de quem trabalha. 💪',
  },
  {
    id: 'corpus-christi', nome: 'Corpus Christi', tipo: 'facultativo', pascoa: 60,
    icone: '🌾', particula: '✦', animacao: 'flutua', acento: '#f2d492',
    gradiente: 'linear-gradient(150deg,#3a2a08,#8a6414 60%,#c99a2e)',
    significado: 'Celebração católica do Corpo de Cristo, famosa pelos tapetes coloridos de serragem nas ruas. É ponto facultativo nacional.',
    dica: 'Tapetes de serragem atraem multidão e ruas fechadas: se for sair, vá a pé ou de transporte público e leve água. Idosos e crianças pedem sombra e pausa. 🌾',
  },
  {
    id: 'independencia', nome: 'Independência do Brasil', tipo: 'nacional', fixa: [9, 7],
    icone: '🇧🇷', particula: '✦', animacao: 'brilha', acento: '#7fe0a8',
    gradiente: 'linear-gradient(150deg,#06301e,#0c6b3c 55%,#b8912a)',
    significado: 'Em 7 de setembro de 1822, às margens do Ipiranga, foi proclamada a independência do Brasil de Portugal.',
    dica: 'Desfile e aglomeração pedem atenção com crianças e pertences. Se for trabalhar, saia mais cedo e planeje o trajeto para não correr no trânsito. 🇧🇷',
  },
  {
    id: 'aparecida', nome: 'Nossa Senhora Aparecida', tipo: 'nacional', fixa: [10, 12],
    icone: '🙏', particula: '✦', animacao: 'flutua', acento: '#a9c8f2',
    gradiente: 'linear-gradient(150deg,#12264d,#24509e 60%,#5b84c9)',
    significado: 'Dia da padroeira do Brasil, cuja imagem foi encontrada por pescadores no rio Paraíba do Sul em 1717. Também é o Dia das Crianças.',
    dica: 'Romeiros a pé na estrada exigem cuidado redobrado de quem dirige: reduza perto dos grupos e nunca use o celular ao volante. 🙏',
  },
  {
    id: 'finados', nome: 'Dia de Finados', tipo: 'nacional', fixa: [11, 2],
    icone: '🕯️', particula: '✦', animacao: 'flutua', acento: '#c9b896',
    gradiente: 'linear-gradient(160deg,#050505,#141210 60%,#262019)',
    significado: 'Dia de lembrar com carinho quem já partiu: visitar o cemitério, levar flores, acender uma vela e guardar um momento de silêncio e saudade.',
    dica: 'Dia de saudade: vá com calma, leve água e protetor solar para o cemitério. Na estrada, respeito e paciência — muita gente está dirigindo emocionada. 🕯️',
  },
  {
    id: 'proclamacao', nome: 'Proclamação da República', tipo: 'nacional', fixa: [11, 15],
    icone: '🏛️', particula: '✦', animacao: 'flutua', acento: '#9fd8c9',
    gradiente: 'linear-gradient(150deg,#0a2a3a,#14607a 60%,#2e8ba0)',
    significado: 'Em 15 de novembro de 1889, o Brasil deixou de ser monarquia e virou República, com Marechal Deodoro como primeiro presidente.',
    dica: 'Use o respiro para organizar a vida: contas, documentos e sono em dia. Mente tranquila também é segurança no turno seguinte. 🏛️',
  },
  {
    id: 'consciencia-negra', nome: 'Consciência Negra', tipo: 'nacional', fixa: [11, 20],
    icone: '✊🏿', particula: '✦', animacao: 'brilha', acento: '#f2c078',
    gradiente: 'linear-gradient(150deg,#160d08,#4a2410 55%,#8a5a1e)',
    significado: 'Dia de reflexão sobre a luta e a cultura negra no Brasil, na data da morte de Zumbi dos Palmares (1695). Feriado nacional desde 2024.',
    dica: 'Respeito se pratica todo dia: ouça, aprenda e não tolere piada ou tratamento desigual no trabalho. Ambiente seguro é para todo mundo. ✊🏿',
  },
  {
    id: 'natal', nome: 'Natal', tipo: 'nacional', fixa: [12, 25],
    icone: '🎄', particula: '❄', animacao: 'cai', acento: '#ffd98a',
    gradiente: 'linear-gradient(155deg,#0a2e1c,#14532d 55%,#7a1f1f)',
    significado: 'Celebração do nascimento de Jesus, marcada por ceia em família, troca de presentes e o clima de fim de ano em todo o país.',
    dica: 'Ceia boa é ceia com todo mundo bem: se beber, não dirija — e lembre que a companhia costuma fazer bafômetro na volta ao trabalho. Cuide de si, da família e descanse de verdade. 🎄',
  },
];

/** Domingo de Páscoa pelo algoritmo de Computus (Gregoriano). */
export function pascoa(ano: number): Date {
  const a = ano % 19;
  const b = Math.floor(ano / 100);
  const c = ano % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31); // 3=março, 4=abril
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(ano, mes - 1, dia);
}

const cache = new Map<number, Feriado[]>();

export function feriadosDoAno(ano: number): Feriado[] {
  const pronto = cache.get(ano);
  if (pronto) return pronto;
  const domingoPascoa = pascoa(ano);
  const lista = DEFINICOES.map((def) => {
    const data = def.fixa
      ? new Date(ano, def.fixa[0] - 1, def.fixa[1])
      : somarDias(domingoPascoa, def.pascoa ?? 0);
    return { ...def, data, iso: isoDe(data) } as Feriado;
  }).sort((x, y) => x.data.getTime() - y.data.getTime());
  cache.set(ano, lista);
  return lista;
}

export function feriadoNaData(data: Date): Feriado | null {
  const iso = isoDe(data);
  return feriadosDoAno(data.getFullYear()).find((f) => f.iso === iso) ?? null;
}

/**
 * Feriados de hoje até daqui a 7 dias (para o aviso no sininho).
 * Antes a janela ia "até o domingo desta semana": num domingo ela
 * colapsava para o próprio dia e um feriado na sexta seguinte (ex.:
 * Natal 25/12 visto no domingo 20/12) nunca gerava aviso. Com 7 dias
 * corridos, o aviso nasce uma semana antes, caia em que dia cair.
 */
export function feriadosNosProximosDias(base: Date = hoje(), dias = 7): Feriado[] {
  const fim = somarDias(base, dias);
  const anos = new Set([base.getFullYear(), fim.getFullYear()]);
  return [...anos]
    .flatMap((ano) => feriadosDoAno(ano))
    .filter((f) => f.data.getTime() >= base.getTime() && f.data.getTime() <= fim.getTime())
    .sort((x, y) => x.data.getTime() - y.data.getTime());
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

function quandoTexto(data: Date): string {
  const diff = Math.round(
    (Date.UTC(data.getFullYear(), data.getMonth(), data.getDate()) -
      Date.UTC(hoje().getFullYear(), hoje().getMonth(), hoje().getDate())) / 86_400_000,
  );
  if (diff === 0) return 'É hoje!';
  if (diff === 1) return 'É amanhã!';
  if (diff > 1) return `Faltam ${diff} dias`;
  if (diff === -1) return 'Foi ontem';
  return `Foi há ${-diff} dias`;
}

/**
 * Modal temático do feriado. `info` é a posição do dia na escala do
 * usuário; `aoVerDia` abre o cartão do dia (marcações) por cima.
 */
export function abrirModalFeriado(
  feriado: Feriado,
  info: DiaInfo,
  temBanco: boolean,
  aoVerDia: () => void,
) {
  document.querySelector('.feriado-fundo')?.remove();
  const fundo = document.createElement('div');
  fundo.className = 'folha-fundo feriado-fundo';
  fundo.dataset.versao = VERSAO_FERIADOS;
  const particulas = Array.from({ length: 26 }, (_, i) => {
    const esquerda = (i * 37 + 11) % 100;
    const atraso = ((i * 53) % 40) / 10;
    const duracao = 5 + ((i * 29) % 50) / 10;
    const tamanho = 10 + ((i * 17) % 14);
    return `<i style="left:${esquerda}%;animation-delay:${atraso}s;animation-duration:${duracao}s;font-size:${tamanho}px">${feriado.particula}</i>`;
  }).join('');
  const statusEscala = temBanco
    ? 'Você tem banco de horas marcado neste dia ⏱️'
    : info.trabalhando
      ? 'Na sua escala, cai em dia de trabalho'
      : 'Na sua escala, cai na sua folga ☀️';
  const impacto = temBanco
    ? 'Feriado com descanso marcado: aproveite sem culpa, recarregue as energias e volte renovado.'
    : info.trabalhando
      ? 'Você trabalha neste feriado. Cuide do sono na véspera, alimente-se bem antes do turno e reserve um momento seu depois — seu corpo agradece.'
      : 'Feriado dentro da folga: descanso em dobro. Aproveite para programar algo bom com quem você ama.';
  const diaSemana = feriado.data.getDay();
  const pertoFimSemana = diaSemana === 1 || diaSemana === 5 || diaSemana === 0 || diaSemana === 6;
  const emenda = diaSemana === 2 || diaSemana === 4
    ? 'Cai numa ' + (diaSemana === 2 ? 'terça' : 'quinta') + ': se a empresa emendar, pode virar feriadão.'
    : pertoFimSemana ? 'Colado no fim de semana: descanso mais longo para se programar.' : 'No meio da semana: quebra o ritmo e pede planejamento.';
  fundo.innerHTML = `<div class="folha feriado-folha" role="dialog" aria-modal="true"
      aria-label="Feriado: ${esc(feriado.nome)}" style="--feriado-acento:${feriado.acento}">
    <div class="feriado-topo" style="background:${feriado.gradiente}">
      <span class="feriado-particulas anim-${feriado.animacao}" aria-hidden="true">${particulas}</span>
      <button class="folha-fechar feriado-fechar" aria-label="Fechar">✕</button>
      <span class="feriado-medalhao" aria-hidden="true"><span class="feriado-icone">${feriado.icone}</span></span>
      <p class="feriado-tipo">${feriado.tipo === 'nacional' ? 'Feriado nacional' : 'Ponto facultativo nacional'} · ${esc(quandoTexto(feriado.data))}</p>
      <h2 class="feriado-nome">${esc(feriado.nome)}</h2>
      <p class="feriado-data">${esc(formatarCompleto(feriado.data))} de ${feriado.data.getFullYear()}</p>
    </div>
    <div class="feriado-corpo">
      <p class="feriado-status ${info.trabalhando && !temBanco ? 'trabalho' : 'folga'}">${esc(statusEscala)}</p>
      <div class="feriado-grade">
        <div><span>📅 Quando</span><strong>${esc(quandoTexto(feriado.data))}</strong></div>
        <div><span>${feriado.icone} Tipo</span><strong>${feriado.tipo === 'nacional' ? 'Feriado nacional' : 'Ponto facultativo'}</strong></div>
        <div><span>🧭 Na semana</span><strong>${esc(emenda.split(':')[0])}</strong></div>
      </div>
      <p class="feriado-texto"><strong class="feriado-rotulo">O que é</strong>${esc(feriado.significado)}</p>
      <p class="feriado-texto"><strong class="feriado-rotulo">Para sua rotina</strong>${esc(emenda)}</p>
      <p class="feriado-texto">${esc(impacto)}</p>
      <p class="feriado-dica"><strong>Cuide-se:</strong> ${esc(feriado.dica)}</p>
      <div class="acoes folha-acoes feriado-acoes">
        <button type="button" class="btn btn-ghost" data-feriado-fechar>Fechar</button>
        <button type="button" class="btn btn-dark" data-feriado-dia>Ver o dia e marcar</button>
      </div>
    </div>
  </div>`;
  document.body.appendChild(fundo);
  document.body.style.overflow = 'hidden';
  requestAnimationFrame(() => fundo.classList.add('aberta'));

  const fechar = () => {
    fundo.classList.remove('aberta');
    document.body.style.overflow = '';
    document.removeEventListener('keydown', aoTeclar);
    setTimeout(() => fundo.remove(), 260);
  };
  const aoTeclar = (e: KeyboardEvent) => { if (e.key === 'Escape') fechar(); };
  document.addEventListener('keydown', aoTeclar);
  fundo.addEventListener('click', (e) => { if (e.target === fundo) fechar(); });
  fundo.querySelector('.feriado-fechar')?.addEventListener('click', fechar);
  fundo.querySelector('[data-feriado-fechar]')?.addEventListener('click', fechar);
  fundo.querySelector('[data-feriado-dia]')?.addEventListener('click', () => {
    fechar();
    // Espera a folha do feriado sair para o cartão do dia entrar na frente.
    setTimeout(aoVerDia, 280);
  });
  // Abre sempre no topo: foco no fechar (topo) sem rolar a folha.
  // Antes o foco ia para o botão do rodapé e o navegador rolava o modal até ele.
  const folha = fundo.querySelector('.feriado-folha') as HTMLElement | null;
  if (folha) folha.scrollTop = 0;
  requestAnimationFrame(() => { if (folha) folha.scrollTop = 0; });
  (fundo.querySelector('.feriado-fechar') as HTMLButtonElement | null)?.focus({ preventScroll: true });
}
