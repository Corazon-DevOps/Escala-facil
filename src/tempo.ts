// Previsão do tempo na folga (v33, corrigida na v34) — módulo aditivo.
//
// v34: a v33 sumia em silêncio no aparelho do Geovane porque a CSP do
// site bloqueava as APIs de clima (connect-src sem open-meteo/met.no)
// e a Permissions-Policy desligava a geolocalização. Corrigido no
// vercel.json. Agora o cartão SEMPRE aparece: carregando, com o tempo,
// ou com erro + tentar de novo — nunca um espaço vazio sem explicação.
// Botão "usar minha localização" (pedido dele): pede a permissão só no
// toque, guarda só a cidade/coordenada arredondada neste aparelho e
// mantém a troca manual de cidade como alternativa. Se a rede falhar,
// calendário/folgas seguem como sempre foram.
// Fonte: Open-Meteo (gratuita, sem chave). Cache de 3h no aparelho.

export const VERSAO_TEMPO = 'tempo-v44-identidade-app';
const VERSAO_TEMPO_PREMIUM = 'tempo-v61-preview';
let previewPremium = false;

interface Cidade { nome: string; uf: string; lat: number; lon: number; fonte?: 'gps' | 'cidade' }
interface DiaTempo {
  iso: string;
  codigo: number;
  max: number;
  min: number;
  chuva: number; // probabilidade máxima do dia (%)
  uv?: number;
  nascer?: string;
  por?: string;
  chuvaMm?: number;
  ventoMax?: number;
}
interface Agora { temp:number; sensacao:number; umidade:number; vento:number; ventoDir?:number; pressao?:number; ehDia?:boolean; codigo:number; quando:string }
interface HoraTempo { rotulo:string; temp:number; codigo:number; chuva:number; iso?:string }
interface PacoteTempo { dias:DiaTempo[]; agora?:Agora; horas:HoraTempo[]; buscadoEm:number; visibilidadeKm?:number; desatualizado?:boolean; fonte?:'open-meteo'|'met.no' }

const CIDADE_PADRAO: Cidade = { nome: 'Nova Iguaçu', uf: 'RJ', lat: -22.7592, lon: -43.4511 };
const CHAVE_CIDADE = 'escala-facil:tempo-cidade';
const CHAVE_CACHE = 'escala-facil:tempo-cache-v41';
const CACHE_MS = 10 * 60 * 1000; // v35: tempo real, atualiza a cada 10 min

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

type Clima = 'sol' | 'sol-nuvem' | 'nuvem' | 'chuva' | 'tempestade' | 'nevoa';

function climaDe(codigo: number): Clima {
  if (codigo === 0) return 'sol';
  if (codigo === 1 || codigo === 2) return 'sol-nuvem';
  if (codigo === 3) return 'nuvem';
  if (codigo === 45 || codigo === 48) return 'nevoa';
  if (codigo >= 95) return 'tempestade';
  return 'chuva'; // garoa, chuva, pancadas e neve (raro aqui) caem aqui
}

const ROTULO: Record<Clima, string> = {
  sol: 'ensolarado',
  'sol-nuvem': 'sol entre nuvens',
  nuvem: 'nublado',
  chuva: 'chuva',
  tempestade: 'chuva forte',
  nevoa: 'névoa',
};

const DICA_FOLGA: Record<Clima, string> = {
  sol: 'Sol o dia todo. Praia, churrasco ou só descansar sem pressa — protetor e água na mochila. ☀️',
  'sol-nuvem': 'Sol entre nuvens. Passeio leve, protetor e água na mochila.',
  nuvem: 'Nublado, sem chuva no radar. Bom pra passear sem o sol castigar.',
  chuva: 'Chuva no caminho. Bom pra resolver a vida e descansar em casa, sem pressa.',
  tempestade: 'Chuva forte prevista. Se der, fica em casa e descansa — segurança primeiro. 🌧️',
  nevoa: 'Névoa cedo, abrindo depois. Sai com calma e aproveita o resto do dia.',
};

// Ícone animado em SVG puro: sol girando os raios com brilho pulsante,
// nuvem deslizando, gotas caindo, raio piscando. A animação é CSS
// (style.css, bloco v33) e respeita prefers-reduced-motion.
export function iconeTempo(clima: Clima, grande = false): string {
  const sol = `<g class="tempo-sol"><g class="tempo-raios">${Array.from({ length: 8 }, (_, i) => {
    const a = (i * Math.PI) / 4;
    const x1 = 30 + Math.cos(a) * 13, y1 = 26 + Math.sin(a) * 13;
    const x2 = 30 + Math.cos(a) * 18, y2 = 26 + Math.sin(a) * 18;
    return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"/>`;
  }).join('')}</g><circle class="tempo-sol-disco" cx="30" cy="26" r="10"/></g>`;
  const nuvem = (cls = '') =>
    `<g class="tempo-nuvem ${cls}"><ellipse cx="34" cy="38" rx="17" ry="10"/><ellipse cx="24" cy="42" rx="12" ry="8"/><ellipse cx="44" cy="42" rx="12" ry="8"/><rect x="17" y="38" width="34" height="11" rx="5.5"/></g>`;
  const gotas = `<g class="tempo-gotas">${[24, 34, 44].map((x, i) =>
    `<line class="tempo-gota" style="animation-delay:${i * 0.28}s" x1="${x}" y1="52" x2="${x - 3}" y2="59"/>`).join('')}</g>`;
  const raio = `<path class="tempo-raio" d="M36 48 L28 62 h6 L30 72 L42 57 h-6.5 L39 48 Z"/>`;
  const nevoa = `<g class="tempo-nevoa-linhas">${[52, 59, 66].map((y, i) =>
    `<line class="tempo-nevoa-linha" style="animation-delay:${i * 0.5}s" x1="${18 + i * 3}" y1="${y}" x2="${50 - i * 3}" y2="${y}"/>`).join('')}</g>`;

  const miolo =
    clima === 'sol' ? sol
    : clima === 'sol-nuvem' ? `<g class="tempo-sol-pequeno">${sol}</g>${nuvem('tempo-nuvem-baixa')}`
    : clima === 'nuvem' ? nuvem('tempo-nuvem-sozinha')
    : clima === 'chuva' ? `${nuvem('tempo-nuvem-chuva')}${gotas}`
    : clima === 'tempestade' ? `${nuvem('tempo-nuvem-tempestade')}${raio}`
    : `${nuvem('tempo-nuvem-nevoa')}${nevoa}`;

  return `<svg class="tempo-icone tempo-${clima}${grande ? ' tempo-icone-grande' : ''}" viewBox="0 0 68 76" aria-hidden="true" focusable="false">${miolo}</svg>`;
}

function cidadeSalva(): Cidade {
  try {
    const bruto = localStorage.getItem(CHAVE_CIDADE);
    if (bruto) {
      const c = JSON.parse(bruto) as Cidade;
      if (c && typeof c.lat === 'number' && typeof c.lon === 'number' && c.nome) return c;
    }
  } catch { /* aparelho sem storage: usa o padrão */ }
  return CIDADE_PADRAO;
}

async function buscarPacote(cidade: Cidade, forcar = false): Promise<PacoteTempo> {
  let cacheAntigo: PacoteTempo | null = null;
  try {
    const bruto = localStorage.getItem(CHAVE_CACHE);
    if (bruto) {
      const c = JSON.parse(bruto) as { quando:number; lat:number; lon:number; pacote:PacoteTempo };
      if (c.lat===cidade.lat && c.lon===cidade.lon && c.pacote?.dias?.length) {
        if (!forcar && Date.now()-c.quando < CACHE_MS) return c.pacote;
        cacheAntigo = c.pacote;
      }
    }
  } catch { /* rede */ }
  const url='https://api.open-meteo.com/v1/forecast'
    +`?latitude=${cidade.lat}&longitude=${cidade.lon}`
    +'&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,wind_speed_10m,wind_direction_10m,pressure_msl,precipitation'
    +'&hourly=temperature_2m,weather_code,precipitation_probability,visibility'
    +'&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,uv_index_max,sunrise,sunset,wind_speed_10m_max'
    +'&timezone=America%2FSao_Paulo&forecast_days=16';
  const controle=new AbortController(); const relogio=window.setTimeout(()=>controle.abort(),8000);
  try{
    const r=await fetch(url,{signal:controle.signal}); if(!r.ok) throw new Error(`tempo ${r.status}`);
    const d=await r.json() as any;
    if(!d?.daily?.time?.length) throw new Error('sem dados');
    const dias:DiaTempo[]=d.daily.time.map((iso:string,i:number)=>({iso,codigo:d.daily.weather_code?.[i]??3,
      max:Math.round(d.daily.temperature_2m_max?.[i]??0),min:Math.round(d.daily.temperature_2m_min?.[i]??0),
      chuva:Math.round(d.daily.precipitation_probability_max?.[i]??0),
      uv:d.daily.uv_index_max?.[i]!=null?Math.round(d.daily.uv_index_max[i]*10)/10:undefined,
      nascer:d.daily.sunrise?.[i]?.slice(11,16),por:d.daily.sunset?.[i]?.slice(11,16),
      chuvaMm:d.daily.precipitation_sum?.[i],
      ventoMax:d.daily.wind_speed_10m_max?.[i]!=null?Math.round(d.daily.wind_speed_10m_max[i]):undefined}));
    const agora:Agora|undefined=d.current?{temp:Math.round(d.current.temperature_2m),
      sensacao:Math.round(d.current.apparent_temperature??d.current.temperature_2m),
      umidade:Math.round(d.current.relative_humidity_2m??0),vento:Math.round(d.current.wind_speed_10m??0),
      ventoDir:d.current.wind_direction_10m!=null?Math.round(d.current.wind_direction_10m):undefined,
      pressao:d.current.pressure_msl!=null?Math.round(d.current.pressure_msl):undefined,
      ehDia:d.current.is_day!=null?d.current.is_day===1:undefined,
      codigo:d.current.weather_code??dias[0].codigo,quando:(d.current.time??'').slice(11,16)}:undefined;
    const horas:HoraTempo[]=[]; const ht:string[]=d.hourly?.time??[];
    const agoraIso=d.current?.time??'';
    let idx=ht.findIndex((t:string)=>t>=agoraIso.slice(0,13)+':00'); if(idx<0)idx=0;
    for(let i=idx;i<Math.min(idx+24,ht.length);i++) horas.push({iso:ht[i],rotulo:i===idx?'Agora':ht[i].slice(11,13)+':00',
      temp:Math.round(d.hourly.temperature_2m?.[i]??0),codigo:d.hourly.weather_code?.[i]??3,
      chuva:Math.round(d.hourly.precipitation_probability?.[i]??0)});
    const vis=d.hourly?.visibility?.[idx];
    const pacote:PacoteTempo={dias,agora,horas,fonte:'open-meteo',buscadoEm:Date.now(),visibilidadeKm:vis!=null?Math.round(vis/100)/10:undefined};
    try{localStorage.setItem(CHAVE_CACHE,JSON.stringify({quando:Date.now(),lat:cidade.lat,lon:cidade.lon,pacote}))}catch{}
    return pacote;
  }catch{
    // Falha de rede: devolve a última resposta boa (marcada como
    // desatualizada) em vez de inventar dado; sem cache, usa a reserva.
    if (cacheAntigo) return { ...cacheAntigo, desatualizado: true };
    const dias=await buscarPrevisaoReserva(cidade);
    const pacote:PacoteTempo={dias,horas:[],fonte:'met.no',buscadoEm:Date.now()};
    try{localStorage.setItem(CHAVE_CACHE,JSON.stringify({quando:Date.now(),lat:cidade.lat,lon:cidade.lon,pacote}))}catch{}
    return pacote;
  }finally{window.clearTimeout(relogio)}
}

// Reserva: se a Open-Meteo limitar/falhar, a previsão vem do yr.no
// (api.met.no, também gratuita e sem chave; ~9 dias). Agrega por dia
// no fuso de São Paulo (UTC-3, sem horário de verão).
async function buscarPrevisaoReserva(cidade: Cidade): Promise<DiaTempo[]> {
  const resposta = await fetch(
    `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${cidade.lat}&lon=${cidade.lon}`,
  );
  if (!resposta.ok) throw new Error(`tempo reserva ${resposta.status}`);
  const dados = await resposta.json() as {
    properties?: { timeseries?: {
      time: string;
      data: {
        instant?: { details?: { air_temperature?: number } };
        next_6_hours?: { summary?: { symbol_code?: string }; details?: { precipitation_amount?: number } };
        next_1_hours?: { summary?: { symbol_code?: string } };
      };
    }[] };
  };
  const serie = dados.properties?.timeseries ?? [];
  if (!serie.length) throw new Error('tempo reserva sem dados');
  const codigoDe = (simbolo: string): number =>
    simbolo.startsWith('clearsky') ? 0
    : simbolo.startsWith('fair') ? 1
    : simbolo.startsWith('partlycloudy') ? 2
    : simbolo.startsWith('cloudy') ? 3
    : simbolo.includes('thunder') ? 95
    : simbolo.startsWith('fog') ? 45
    : 61;
  const porDia = new Map<string, { temps: number[]; codigos: number[]; chuvaMm: number }>();
  for (const ponto of serie) {
    const local = new Date(new Date(ponto.time).getTime() - 3 * 60 * 60 * 1000);
    const iso = local.toISOString().slice(0, 10);
    const entrada = porDia.get(iso) ?? { temps: [], codigos: [], chuvaMm: 0 };
    const temp = ponto.data.instant?.details?.air_temperature;
    if (typeof temp === 'number') entrada.temps.push(temp);
    const simbolo = ponto.data.next_6_hours?.summary?.symbol_code
      ?? ponto.data.next_1_hours?.summary?.symbol_code ?? '';
    if (simbolo) entrada.codigos.push(codigoDe(simbolo));
    entrada.chuvaMm += ponto.data.next_6_hours?.details?.precipitation_amount ?? 0;
    porDia.set(iso, entrada);
  }
  return [...porDia.entries()].sort().map(([iso, e]) => ({
    iso,
    // O pior código do dia manda (tempestade > chuva > resto).
    codigo: e.codigos.includes(95) ? 95
      : e.codigos.includes(61) ? 61
      : e.codigos.length ? Math.max(...e.codigos) : 3,
    max: Math.round(Math.max(...e.temps)),
    min: Math.round(Math.min(...e.temps)),
    chuva: e.chuvaMm >= 5 ? 90 : e.chuvaMm >= 1 ? 70 : e.chuvaMm > 0 ? 40 : 10,
  }));
}

async function buscarCidades(termo: string): Promise<Cidade[]> {
  const url = 'https://geocoding-api.open-meteo.com/v1/search'
    + `?name=${encodeURIComponent(termo)}&count=6&language=pt&format=json&countryCode=BR`;
  const resposta = await fetch(url);
  if (!resposta.ok) throw new Error(`cidades ${resposta.status}`);
  const dados = await resposta.json() as {
    results?: { name: string; admin1?: string; latitude: number; longitude: number }[];
  };
  return (dados.results ?? []).map((r) => ({
    nome: r.name,
    uf: r.admin1 ?? '',
    lat: r.latitude,
    lon: r.longitude,
  }));
}

let previsaoAtual = new Map<string, DiaTempo>();
let pacoteAtual: PacoteTempo | null = null;
let cidadeAtual: Cidade | null = null;
let trabalhandoHojeAtual = false;
let relogioAtualizacao = 0;
// v42: página dedicada do clima (tela cheia, fora do calendário).
// A v41 bugou no print do Geovane: o modal fixed vivia dentro do
// cartão do tempo, que tem overflow:hidden + animação com transform —
// isso prende o fixed dentro do cartão e o painel saía espremido
// entre a legenda e a grade de dias. Agora a página nasce direto no
// <body> (portal), ganha a tela toda e nada vaza no calendário.
let paginaAberta = false;
let diaSelecionadoIso = '';
let verMaisAberto = false;
let rolagemCalendario = 0;
let historicoClima = false; // empurramos uma entrada #clima no history
let ouvintesPaginaLigados = false;

/** Preenche os ícones do calendário (chamado a cada redesenho do mês). */
export function aplicarTempoNoCalendario() {
  if (!previsaoAtual.size) return;
  document.querySelectorAll<HTMLElement>('.cal-dia[data-iso] .cal-tempo').forEach((el) => {
    const dia = previsaoAtual.get(el.closest<HTMLElement>('.cal-dia')?.dataset.iso ?? '');
    if (!dia) { el.innerHTML = ''; return; }
    const clima = climaDe(dia.codigo);
    el.innerHTML = `${iconeTempo(clima)}<span class="cal-tempo-graus">${dia.max}°</span>`;
    el.title = `${ROTULO[clima]}, ${dia.min}° a ${dia.max}° · chuva ${dia.chuva}%`;
  });
}

function preencherFolgas() {
  document.querySelectorAll<HTMLElement>('.folgas li[data-inicio]').forEach((li) => {
    const alvo = li.querySelector<HTMLElement>('.folga-tempo');
    if (!alvo) return;
    const inicio = li.dataset.inicio ?? '';
    const fim = li.dataset.fim ?? inicio;
    // Dias da folga que a previsão alcança (até 16 dias).
    const dias: DiaTempo[] = [];
    for (const [iso, dia] of previsaoAtual) if (iso >= inicio && iso <= fim) dias.push(dia);
    dias.sort((a, b) => a.iso.localeCompare(b.iso));
    if (!dias.length) {
      alvo.innerHTML = '<span class="folga-tempo-espera">🌦️ a previsão desta folga abre mais perto dela</span>';
      return;
    }
    // O pior clima do bloco manda na dica; a maior máxima manda no número.
    const ordem: Clima[] = ['tempestade', 'chuva', 'nevoa', 'nuvem', 'sol-nuvem', 'sol'];
    const clima = ordem.find((c) => dias.some((d) => climaDe(d.codigo) === c)) ?? 'sol';
    const max = Math.max(...dias.map((d) => d.max));
    alvo.innerHTML = `
      <span class="folga-tempo-icone">${iconeTempo(clima, true)}</span>
      <span class="folga-tempo-texto"><strong>${max}° · ${ROTULO[clima]}</strong>
      <small>${DICA_FOLGA[clima]}</small></span>`;
    li.classList.add(`folga-clima-${clima}`);
  });
}


type NivelCalor = 0|1|2|3;
function nivelCalor(sensacao:number, max:number):NivelCalor{
  const ref=Math.max(sensacao,max);
  return ref>=38?3:ref>=35?2:ref>=32?1:0;
}
const ROTULO_CALOR=['','Calor forte','Calor excessivo','Calor extremo'];
function avisoHidratacao(nivel:NivelCalor, sensacao:number, isoHoje:string):string{
  if(!nivel || !trabalhandoHojeAtual) return '';
  try{ if(localStorage.getItem('escala-facil:hidratacao-'+isoHoje)==='ok') return ''; }catch{}
  const dica = nivel===3 ? 'água antes da sede, sombra nas pausas e avisa o supervisor se passar mal'
    : nivel===2 ? 'garrafa cheia do lado e gole a cada pausa'
    : 'garrafa cheia e água ao longo do turno';
  return `<div class="tempo-hidratacao tempo-hidratacao-mini nivel-${nivel}" role="alert">
    <span class="tempo-hidratacao-icone" aria-hidden="true">💧</span>
    <span class="tempo-hidratacao-texto"><strong>${ROTULO_CALOR[nivel]} — se hidrata hoje</strong>
    <small>Dia de trabalho, sensação de ${sensacao}°: ${dica}.</small></span>
    <button type="button" class="tempo-hidratacao-ok" data-hidratacao-ok aria-label="Entendi, vou me hidratar">Entendi</button>
  </div>`;
}

/** Card do tempo do dia clicado no calendário (antes de marcar compromisso). */
export function cartaoTempoDoDia(iso:string, trabalhando:boolean):string{
  const dia=previsaoAtual.get(iso);
  if(!dia){
    const hojeIso=new Date().toLocaleDateString('en-CA',{timeZone:'America/Sao_Paulo'});
    if(iso<=hojeIso) return '';
    return `<div class="dia-tempo dia-tempo-espera">🌦️ A previsão deste dia abre mais perto dele (até 16 dias antes). Dá pra marcar o compromisso do mesmo jeito, aqui embaixo.</div>`;
  }
  const clima=climaDe(dia.codigo);
  const nivel=nivelCalor(dia.max,dia.max);
  const dica = clima==='tempestade' ? 'Chuva forte prevista: sai mais cedo e com cuidado.'
    : clima==='chuva' ? 'Leva guarda-chuva e conta com trânsito mais lento.'
    : nivel>=2 ? (trabalhando?'Calor forte em dia de trabalho: garrafa cheia, protetor e sombra nas pausas.':'Calor forte na folga: protetor, água e sombra no meio do dia.')
    : trabalhando ? 'Tempo tranquilo pro turno. Boa jornada!'
    : DICA_FOLGA[clima];
  const stat=(rot:string,val:string)=>`<span class="dia-tempo-stat"><small>${rot}</small><strong>${val}</strong></span>`;
  return `<div class="dia-tempo tempo-fundo-${clima}" data-versao="${VERSAO_TEMPO}">
    <span class="dia-tempo-icone">${iconeTempo(clima,true)}</span>
    <span class="dia-tempo-meio">
      <small>tempo neste dia${cidadeAtual?` · ${esc(cidadeAtual.nome)}`:''}</small>
      <strong>${dia.max}° <em>${ROTULO[clima]}</em></strong>
      <small class="dia-tempo-dica">${dica}</small>
    </span>
    <span class="dia-tempo-stats">
      ${stat('mínima',dia.min+'°')}${stat('chuva',dia.chuva+'%')}
      ${dia.uv!=null?stat('índice UV',String(dia.uv).replace('.',',')):''}
      ${dia.nascer?stat('nascer do sol',dia.nascer):''}
      ${dia.por?stat('pôr do sol',dia.por):''}
    </span>
  </div>`;
}

// Ações do cartão, sempre presentes: usar minha localização (permissão
// só no toque) e trocar a cidade manualmente. O formulário de busca
// fica escondido até tocar em "trocar cidade".
function acoesCartao(cidade: Cidade): string {
  const rotuloLocal = cidade.fonte === 'gps' ? '📍 atualizar minha localização' : '📍 usar minha localização';
  return `
    <span class="tempo-acoes">
      <button type="button" class="tempo-localizar" data-tempo-localizar>${rotuloLocal}</button>
      <button type="button" class="tempo-trocar" data-tempo-trocar
        aria-label="Trocar a cidade da previsão">trocar cidade</button>
    </span>
    <p class="tempo-status" data-tempo-status role="alert" hidden></p>
    <form class="tempo-busca" data-tempo-busca hidden>
      <label>Qual é a sua cidade?
        <input type="text" name="cidade" autocomplete="off" placeholder="Ex.: Nova Iguaçu" maxlength="60" />
      </label>
      <div class="tempo-busca-resultados" data-tempo-resultados></div>
      <p class="tempo-busca-erro" data-tempo-erro role="alert" hidden></p>
    </form>`;
}

// ---------- v41/v42: página premium "Clima & Tempo" ----------
// Referência aprovada pelo Geovane (26/12/2026): azul-marinho profundo,
// glassmorphism, hero cinematográfico, cards de métricas com ícones
// coloridos. Mesma API/dados reais de sempre — só a apresentação e as
// automações (refresh ao abrir, alertas por limiar, fundo dinâmico).

type Periodo = 'amanhecer' | 'dia' | 'tarde' | 'por-do-sol' | 'noite';

function minutosDe(hhmm?: string): number | null {
  if (!hhmm) return null;
  const [h, m] = hhmm.split(':').map(Number);
  return Number.isFinite(h) ? h * 60 + (m || 0) : null;
}

function periodoAtual(dia: DiaTempo, agora?: Agora): Periodo {
  const agoraMin = minutosDe(agora?.quando)
    ?? (() => { const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' })); return d.getHours() * 60 + d.getMinutes(); })();
  const nascer = minutosDe(dia.nascer) ?? 360;
  const por = minutosDe(dia.por) ?? 1080;
  if (agoraMin < nascer - 30 || agoraMin > por + 40) return 'noite';
  if (agoraMin < nascer + 60) return 'amanhecer';
  if (agoraMin > por - 50) return 'por-do-sol';
  if (agoraMin > por - 180) return 'tarde';
  return 'dia';
}

interface AlertaTempo { tipo: string; icone: string; titulo: string; texto: string }

// Alertas SÓ de dado real + limiar sensato. Nunca por estética.
function alertasDoTempo(dia: DiaTempo, pacote: PacoteTempo, sensacao: number): AlertaTempo[] {
  const alertas: AlertaTempo[] = [];
  const nivel = nivelCalor(sensacao, dia.max);
  if (nivel) {
    alertas.push({
      tipo: 'calor', icone: '🌡️',
      titulo: `${ROTULO_CALOR[nivel]} · máxima de ${dia.max}° hoje`,
      texto: trabalhandoHojeAtual
        ? 'Dia de trabalho: água antes da sede, sombra nas pausas e avisa o supervisor se passar mal.'
        : 'Beba água ao longo do dia, busque sombra e evite esforço no pico do calor.',
    });
  }
  const clima = climaDe(pacote.agora?.codigo ?? dia.codigo);
  if (clima === 'tempestade') {
    alertas.push({ tipo: 'tempestade', icone: '⛈️', titulo: 'Tempestade prevista',
      texto: 'Chuva forte com raios no radar. Se der, fica em casa — segurança primeiro.' });
  } else if (dia.chuva >= 70 && (dia.chuvaMm ?? 0) >= 10) {
    alertas.push({ tipo: 'chuva', icone: '🌧️', titulo: `Chuva forte · ${dia.chuva}% de chance`,
      texto: `Cerca de ${String(Math.round(dia.chuvaMm ?? 0)).replace('.', ',')} mm previstos hoje. Guarda-chuva e tempo extra no caminho.` });
  }
  if (dia.uv != null && dia.uv >= 8) {
    alertas.push({ tipo: 'uv', icone: '☀️', titulo: `Índice UV ${String(dia.uv).replace('.', ',')} · muito alto`,
      texto: 'Protetor solar, chapéu e sombra entre 10h e 16h.' });
  } else if (dia.uv != null && dia.uv >= 6) {
    alertas.push({ tipo: 'uv', icone: '☀️', titulo: `Índice UV ${String(dia.uv).replace('.', ',')} · alto`,
      texto: 'Protetor solar se for ficar no sol.' });
  }
  const vento = pacote.agora?.vento ?? dia.ventoMax ?? 0;
  if (vento >= 50) {
    alertas.push({ tipo: 'vento', icone: '💨', titulo: `Vento muito forte · ${vento} km/h`,
      texto: 'Cuidado com objetos soltos e redobre a atenção no trânsito.' });
  } else if (vento >= 40) {
    alertas.push({ tipo: 'vento', icone: '💨', titulo: `Vento forte · ${vento} km/h`,
      texto: 'Rajadas fortes hoje — atenção redobrada ao sair.' });
  }
  return alertas.slice(0, 2);
}

const ICONE_METRICA: Record<string, string> = {
  termo: '<svg viewBox="0 0 24 24" fill="none" stroke="#ff7a45" stroke-width="1.8" stroke-linecap="round"><path d="M10 4a2 2 0 0 1 4 0v9.3a4.5 4.5 0 1 1-4 0Z"/><circle cx="12" cy="17.5" r="1.6" fill="#ff7a45" stroke="none"/><path d="M12 15.9V8" stroke="#ffb03a"/></svg>',
  gota: '<svg viewBox="0 0 24 24" fill="none" stroke="#2e8b7a" stroke-width="1.8" stroke-linejoin="round"><path d="M12 3.5c3.2 4 6 7.6 6 11a6 6 0 1 1-12 0c0-3.4 2.8-7 6-11Z"/></svg>',
  vento: '<svg viewBox="0 0 24 24" fill="none" stroke="#14665a" stroke-width="1.8" stroke-linecap="round"><path d="M3 8h9.5a2.5 2.5 0 1 0-2.4-3.2M2 12.5h13.5a2.5 2.5 0 1 1-2.4 3.2M3 17h6"/></svg>',
  chuva: '<svg viewBox="0 0 24 24" fill="none" stroke="#5b8a72" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 15a4.5 4.5 0 1 1 .9-8.9A5.5 5.5 0 0 1 18.6 8 3.8 3.8 0 0 1 17.5 15Z"/><path d="M8.5 18.5l-.7 2M12.5 18.5l-.7 2M16.5 18.5l-.7 2"/></svg>',
  uv: '<svg viewBox="0 0 24 24" fill="none" stroke="#ffb03a" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.4M12 19.1v2.4M2.5 12h2.4M19.1 12h2.4M5 5l1.7 1.7M17.3 17.3 19 19M19 5l-1.7 1.7M6.7 17.3 5 19"/></svg>',
  nascer: '<svg viewBox="0 0 24 24" fill="none" stroke="#dd8a1d" stroke-width="1.8" stroke-linecap="round"><path d="M6 17a6 6 0 0 1 12 0"/><path d="M12 5V2.8M4.6 9.5 3 8M20.4 9.5 22 8M2.5 20.5h19"/></svg>',
  por: '<svg viewBox="0 0 24 24" fill="none" stroke="#ff8a3d" stroke-width="1.8" stroke-linecap="round"><path d="M6 17a6 6 0 0 1 12 0"/><path d="M12 2.8V5M4.6 8 3 9.5M20.4 8 22 9.5M2.5 20.5h19"/></svg>',
  pressao: '<svg viewBox="0 0 24 24" fill="none" stroke="#2e8b7a" stroke-width="1.8" stroke-linecap="round"><path d="M4 15a8 8 0 1 1 16 0"/><path d="M12 15l3.5-4.5"/><circle cx="12" cy="15" r="1.4" fill="#2e8b7a" stroke="none"/></svg>',
  olho: '<svg viewBox="0 0 24 24" fill="none" stroke="#5b8a72" stroke-width="1.8" stroke-linejoin="round"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3"/></svg>',
};

function rotuloUV(uv: number): string {
  return uv >= 11 ? 'Extremo' : uv >= 8 ? 'Muito Alto' : uv >= 6 ? 'Alto' : uv >= 3 ? 'Moderado' : 'Baixo';
}

function pontoCardeal(graus?: number): string {
  if (graus == null) return '';
  return ['N', 'NE', 'L', 'SE', 'S', 'SO', 'O', 'NO'][Math.round(graus / 45) % 8];
}

// Cards de métricas do dia selecionado (hoje = dados atuais; dia futuro
// = o que a previsão daquele dia realmente fornece, sem inventar).
function metricasHtml(dia: DiaTempo, pacote: PacoteTempo, ehHoje: boolean): string {
  const agora = pacote.agora;
  const card = (icone: string, rotulo: string, valor: string, extra = '') =>
    `<div class="wx-metrica"><span class="wx-metrica-icone">${ICONE_METRICA[icone]}</span>
      <span class="wx-metrica-texto"><small>${rotulo}</small><strong>${valor}${extra}</strong></span></div>`;
  const vento = ehHoje ? agora?.vento : dia.ventoMax;
  const bussola = ehHoje && agora?.ventoDir != null
    ? `<span class="wx-bussola" title="Direção do vento"><span class="wx-bussola-seta" style="transform:rotate(${agora.ventoDir}deg)">↑</span><small>${pontoCardeal(agora.ventoDir)}</small></span>` : '';
  return `
    ${card('termo', 'Mínima / Máxima', `${dia.min}° / ${dia.max}°`)}
    ${ehHoje && agora ? card('gota', 'Umidade', `${agora.umidade}%`) : card('chuva', 'Chuva prevista', dia.chuvaMm != null ? `${String(Math.round(dia.chuvaMm * 10) / 10).replace('.', ',')} mm` : `${dia.chuva}%`)}
    <div class="wx-metrica"><span class="wx-metrica-icone">${ICONE_METRICA.vento}</span>
      <span class="wx-metrica-texto"><small>${ehHoje ? 'Vento' : 'Vento máx. do dia'}</small><strong>${vento != null ? `${vento} km/h` : '—'}</strong></span>${bussola}</div>
    ${card('chuva', 'Chance de Chuva', `${dia.chuva}%`)}
    ${dia.uv != null ? card('uv', 'Índice UV', String(dia.uv).replace('.', ','), ` <span class="wx-uv-selo">${rotuloUV(dia.uv)}</span>`) : ''}
    <div class="wx-metrica wx-metrica-sol">
      <span class="wx-sol-parte"><span class="wx-metrica-icone">${ICONE_METRICA.nascer}</span>
        <span class="wx-metrica-texto"><small>Nascer do Sol</small><strong>${dia.nascer ?? '—'}</strong></span></span>
      <span class="wx-sol-divisor" aria-hidden="true"></span>
      <span class="wx-sol-parte"><span class="wx-metrica-icone">${ICONE_METRICA.por}</span>
        <span class="wx-metrica-texto"><small>Pôr do Sol</small><strong>${dia.por ?? '—'}</strong></span></span>
    </div>
    ${ehHoje && agora?.pressao != null ? card('pressao', 'Pressão', `${agora.pressao} hPa`) : ''}
    ${ehHoje && pacote.visibilidadeKm != null ? card('olho', 'Visibilidade', `${String(pacote.visibilidadeKm).replace('.', ',')} km`) : ''}`;
}

function cenaHtml(clima: Clima, periodo: Periodo): string {
  const noite = periodo === 'noite';
  const chove = clima === 'chuva' || clima === 'tempestade';
  const gotas = chove
    ? `<span class="wx-chuva" aria-hidden="true">${Array.from({ length: 36 }, (_, i) =>
        `<i style="left:${(i * 37) % 100}%;animation-delay:${(i % 12) * 0.14}s;animation-duration:${0.75 + (i % 5) * 0.12}s"></i>`).join('')}</span>` : '';
  const estrelas = noite
    ? `<span class="wx-estrelas" aria-hidden="true">${Array.from({ length: 42 }, (_, i) =>
        `<i style="left:${(i * 53) % 100}%;top:${(i * 29) % 46}%;animation-delay:${(i % 9) * 0.4}s"></i>`).join('')}</span>` : '';
  return `<div class="wx-cena" aria-hidden="true">
    ${estrelas}${gotas}
    <span class="wx-orbe ${noite ? 'wx-lua' : 'wx-sol-orbe'}"></span>
    <span class="wx-nuvem-cena c1"></span><span class="wx-nuvem-cena c2"></span>
    ${clima === 'tempestade' ? '<span class="wx-relampago"></span>' : ''}
    <svg class="wx-colinas" viewBox="0 0 400 90" preserveAspectRatio="none"><path d="M0 62 Q70 30 140 52 T290 44 T400 58 V90 H0Z" fill="rgba(6,18,38,.55)"/><path d="M0 76 Q90 52 190 68 T400 72 V90 H0Z" fill="rgba(4,12,28,.8)"/></svg>
  </div>`;
}

function cartaoHoje(cidade: Cidade, dia: DiaTempo, ehHoje: boolean, pacote: PacoteTempo, isoHoje: string): string {
  const agora = pacote.agora;
  const clima = climaDe(agora?.codigo ?? dia.codigo);
  const onde = cidade.fonte === 'gps' ? `📍 ${esc(cidade.nome)}` : esc(cidade.nome);
  const tempAgora = agora?.temp ?? dia.max;
  const sensacao = agora?.sensacao ?? dia.max;
  const nivel = nivelCalor(sensacao, dia.max);
  const condicao = clima === 'sol' ? 'Céu limpo'
    : ROTULO[clima].charAt(0).toUpperCase() + ROTULO[clima].slice(1);
  return `
  <div class="tempo-cartao tempo-mini tempo-fundo-${clima}" data-versao="${VERSAO_TEMPO}">
    ${avisoHidratacao(nivel, sensacao, isoHoje)}
    <button type="button" class="tempo-mini-faixa" data-tempo-expandir
      aria-label="Tempo agora em ${esc(cidade.nome)}: ${tempAgora} graus, ${ROTULO[clima]}, sensação de ${sensacao} graus. Tocar para abrir a página Clima e Tempo">
      <span class="tempo-mini-icone">${iconeTempo(clima)}</span>
      <span class="tempo-mini-meio">
        <small class="tempo-mini-onde">${onde}${cidade.uf ? `/${esc(cidade.uf)}` : ''} · ${ehHoje ? 'agora' : 'próximo dia'}</small>
        <span class="tempo-mini-condicao">${condicao} · sensação ${sensacao}°</span>
        <small class="tempo-mini-sub">${dia.min}°–${dia.max}° · chuva ${dia.chuva}%${nivel ? ` · 🌡️ ${ROTULO_CALOR[nivel].toLowerCase()}` : ''}</small>
      </span>
      <span class="tempo-mini-num">${tempAgora}°</span>
      <span class="tempo-mini-seta" aria-hidden="true">›</span>
    </button>
  </div>`;
}

// Página dedicada do clima (tela cheia). Renderizada num portal no
// <body>, nunca dentro do calendário.
function paginaClimaHtml(cidade: Cidade, dia: DiaTempo, ehHoje: boolean, pacote: PacoteTempo, isoHoje: string): string {
  const agora = pacote.agora;
  const clima = climaDe(agora?.codigo ?? dia.codigo);
  const periodo = periodoAtual(dia, agora);
  const tempAgora = agora?.temp ?? dia.max;
  const sensacao = agora?.sensacao ?? dia.max;
  const atualizado = new Date(pacote.buscadoEm).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' });
  const condicao = clima === 'sol' ? 'Céu limpo'
    : ROTULO[clima].charAt(0).toUpperCase() + ROTULO[clima].slice(1);
  const alertas = alertasDoTempo(dia, pacote, sensacao);
  const horas = pacote.horas.length ? `
    <section class="wx-card wx-horas-card" aria-label="Previsão das próximas horas">
      <header class="wx-card-topo"><h3>Próximas horas</h3><small>deslize ›</small></header>
      <div class="wx-horas">${pacote.horas.map((h) => `
        <span class="wx-hora"><small>${h.rotulo}</small>
          <span class="wx-hora-icone">${iconeTempo(climaDe(h.codigo))}</span>
          <strong>${h.temp}°</strong>
          ${h.chuva >= 10 ? `<small class="wx-hora-chuva">💧${h.chuva}%</small>` : '<small class="wx-hora-chuva wx-vazio">·</small>'}
        </span>`).join('')}</div>
    </section>` : '';
  const diasSemana = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  const rotuloDia = (iso: string, i: number) => i === 0 ? 'Hoje'
    : diasSemana[new Date(iso + 'T12:00:00').getDay()].replace(/^./, (c) => c.toUpperCase());
  const dias = pacote.dias.slice(0, 14);
  const diasHtml = `
    <section class="wx-card" aria-label="Previsão para os próximos dias">
      <header class="wx-card-topo"><h3>Previsão para os próximos dias</h3>
        ${dias.length > 6 ? `<button type="button" class="wx-ver-mais" data-wx-ver-mais aria-expanded="${verMaisAberto}">${verMaisAberto ? 'Ver menos ‹' : 'Ver mais ›'}</button>` : ''}</header>
      <div class="wx-dias">${dias.map((d, i) => `
        <button type="button" class="wx-dia${d.iso === (diaSelecionadoIso || isoHoje) ? ' selecionado' : ''}${i >= 6 ? ' wx-dia-extra' : ''}"
          data-wx-dia="${d.iso}" ${i >= 6 && !verMaisAberto ? 'hidden' : ''}
          aria-label="${rotuloDia(d.iso, i)}: ${ROTULO[climaDe(d.codigo)]}, máxima ${d.max} graus, mínima ${d.min} graus">
          <small>${rotuloDia(d.iso, i)}</small>
          <span class="wx-dia-icone">${iconeTempo(climaDe(d.codigo))}</span>
          <strong>${d.max}°</strong><small class="wx-dia-min">${d.min}°</small>
        </button>`).join('')}</div>
    </section>`;
  return `
<div class="wx-pagina" data-wx-pagina data-versao="${VERSAO_TEMPO}">
    <div class="wx-painel wx-clima-${clima} wx-periodo-${periodo}" role="main"
      aria-label="Página Clima e Tempo em ${esc(cidade.nome)}">
        ${cenaHtml(clima, periodo)}
        <div class="wx-conteudo">
          <header class="wx-cabecalho">
            <button type="button" class="wx-voltar" data-wx-voltar aria-label="Voltar ao calendário">‹ Voltar</button>
            <span class="wx-cab-icone">${iconeTempo(clima)}</span>
            <span class="wx-cab-texto"><strong>Clima &amp; Tempo</strong>
              <small>${esc(cidade.nome)}${cidade.uf ? ` - ${esc(cidade.uf)}` : ''}</small></span>
          </header>
          <section class="wx-hero">
            <strong class="wx-hero-temp">${tempAgora}<span>°C</span></strong>
            <span class="wx-hero-sensacao">🌡️ Sensação térmica: ${sensacao}°C</span>
            <span class="wx-hero-pill">${iconeTempo(clima)} ${condicao}</span>
            <small class="wx-hero-atualizado">${pacote.desatualizado ? '⚠️ Sem conexão — última atualização' : 'Última atualização'}: ${atualizado}</small>
          </section>
          ${alertas.map((a) => `
          <div class="wx-alerta wx-alerta-${a.tipo}" role="alert">
            <span aria-hidden="true">${a.icone}</span>
            <span><strong>${a.titulo}</strong><small>${a.texto}</small></span>
          </div>`).join('')}
          ${horas}
          ${diasHtml}
          <section class="wx-metricas" data-wx-metricas aria-label="Detalhes do tempo">
            ${metricasHtml(previsaoAtual.get(diaSelecionadoIso) ?? dia, pacote, (previsaoAtual.get(diaSelecionadoIso) ?? dia).iso === isoHoje)}
          </section>
          <button type="button" class="wx-atualizar" data-wx-atualizar>
            <span class="wx-atualizar-icone" aria-hidden="true">↻</span>
            <span class="wx-atualizar-texto"><strong>Atualizar Dados</strong>
              <small>Última atualização: ${atualizado}</small></span>
          </button>
          ${acoesCartao(cidade)}
        </div>
    </div>
  </div>`;
}




/** v60: painel premium isolado da interface meteorológica em produção. */
const WX_ICONS = {
  back: '<svg viewBox="0 0 24 24"><path d="m15 18-6-6 6-6"/></svg>',
  refresh: '<svg viewBox="0 0 24 24"><path d="M20 11a8 8 0 1 0-2 6m2-13v7h-7"/></svg>',
  pin: '<svg viewBox="0 0 24 24"><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/></svg>',
  rain: '<svg viewBox="0 0 24 24"><path d="M12 3c4 5 7 8.7 7 12a7 7 0 1 1-14 0c0-3.3 3-7 7-12Z"/></svg>',
  up: '<svg viewBox="0 0 24 24"><path d="M12 20V4m-6 6 6-6 6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24"><path d="M12 4v16m-6-6 6 6 6-6"/></svg>',
  clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/></svg>',
  chevron: '<svg viewBox="0 0 24 24"><path d="m9 18 6-6-6-6"/></svg>',
};
function wxIcon(nome:keyof typeof WX_ICONS):string {
  return WX_ICONS[nome].replace('<svg ','<svg fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false" ');
}
function fonteReserva(pacote:PacoteTempo):boolean{
  return pacote.fonte==='met.no'||(!pacote.fonte&&!pacote.agora&&!pacote.horas.length);
}
function climaPremium(clima:Clima,noite=false):string{
  const sol='<circle cx="32" cy="29" r="12" class="wx-ico-sun"/><path d="M32 7v6m0 32v6M10 29h6m32 0h6M16 13l4 4m24 24 4 4m0-32-4 4M20 41l-4 4" class="wx-ico-rays"/>';
  const lua='<path d="M38 11a19 19 0 1 0 16 28A20 20 0 0 1 38 11Z" class="wx-ico-moon"/><path d="M51 11v8m-4-4h8" class="wx-ico-rays"/>';
  const cloud='<path d="M14 44a10 10 0 0 1 9-10 16 16 0 0 1 30 3 9 9 0 0 1-2 18H16a11 11 0 0 1-2-21" class="wx-ico-cloud"/>';
  const rain='<path d="m22 60-3 6m15-6-3 6m15-6-3 6" class="wx-ico-rain"/>';
  const fog='<path d="M14 59h38M20 65h26" class="wx-ico-rain"/>';
  const bolt='<path d="m36 53-9 9h8l-3 9 13-14h-8l4-4" class="wx-ico-bolt"/>';
  const celestial=noite?lua:sol;
  return `<svg class="wx-v61-weather-icon" viewBox="0 0 68 76" fill="none" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${clima==='sol'?celestial:clima==='sol-nuvem'?'<g transform="translate(-3 -9) scale(.82)">'+celestial+'</g>'+cloud:clima==='nuvem'?cloud:clima==='chuva'?cloud+rain:clima==='tempestade'?cloud+bolt:cloud+fog}</svg>`;
}
const wxData=(iso:string,opcoes:Intl.DateTimeFormatOptions)=>new Intl.DateTimeFormat('pt-BR',{...opcoes,timeZone:'America/Sao_Paulo'}).format(new Date(iso+'T12:00:00-03:00'));
const wxNumero=(n:number)=>new Intl.NumberFormat('pt-BR',{maximumFractionDigits:1}).format(n);
const wxCondicao=(c:Clima)=>c==='sol'?'Céu limpo':ROTULO[c].charAt(0).toUpperCase()+ROTULO[c].slice(1);
const wxLimite=(n:number)=>Math.max(0,Math.min(100,n));

function solarPremium(dia:DiaTempo,atual:Agora|undefined):string {
  const nascer=minutosDe(dia.nascer),por=minutosDe(dia.por);
  if(nascer==null||por==null||por<=nascer||!dia.nascer||!dia.por)return '';
  const duracao=por-nascer, hora=minutosDe(atual?.quando);
  const fmt=(n:number)=>Math.floor(n/60)+'h '+String(n%60).padStart(2,'0')+'min';
  const x=(min:number)=>12+296*wxLimite(min/1440*100)/100;
  const x1=x(nascer),x2=x(por),mid=(x1+x2)/2;
  const base=95,amp=65,sy=(progresso:number)=>base-4*amp*progresso*(1-progresso);
  const path=`M${x1.toFixed(2)} ${base} Q${mid.toFixed(2)} ${base-2*amp} ${x2.toFixed(2)} ${base}`;
  const cx=hora!=null?x(hora):null;
  const cy=hora!=null&&hora>=nascer&&hora<=por?sy((hora-nascer)/duracao):base;
  const luzRestante=hora!=null&&hora>=nascer&&hora<=por?fmt(por-hora)+' de luz restante':hora!=null&&hora<nascer?'Antes do nascer do sol':hora!=null?'Após o pôr do sol':'Horários previstos';
  return `<article class="wx-v60-solar wx-v61-solar">
    <div class="wx-v60-solar-titulo"><div><h3>Ciclo solar</h3><small>${luzRestante}</small></div><div class="wx-v61-solar-duration"><strong>${fmt(duracao)}</strong><small>luz do dia</small></div></div>
    <div class="wx-v61-solar-graph"><svg viewBox="0 0 320 122" role="img" aria-label="Janela de luz entre ${dia.nascer} e ${dia.por}${atual?.quando?', observação às '+atual.quando:''}. Curva ilustrativa.">
      <defs>
        <linearGradient id="wx61-solar-fill" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#ffc16c" stop-opacity=".49"/><stop offset="1" stop-color="#f7ae58" stop-opacity=".025"/></linearGradient>
        <linearGradient id="wx61-solar-line"><stop stop-color="#ffac68"/><stop offset=".5" stop-color="#fff0be"/><stop offset="1" stop-color="#ff9d68"/></linearGradient>
      </defs>
      ${[0,360,720,1080,1440].map(h=>`<line x1="${x(h)}" y1="10" x2="${x(h)}" y2="${base}" stroke="#c5dbe0" stroke-opacity=".14" stroke-dasharray="2 5"/>`).join('')}
      <path d="${path} L${x1.toFixed(2)} ${base} Z" fill="url(#wx61-solar-fill)"/>
      <path d="M12 ${base} H308" stroke="#bbd1d8" stroke-opacity=".45" stroke-width="1"/>
      <path d="${path}" fill="none" stroke="url(#wx61-solar-line)" stroke-width="2.5" stroke-linecap="round"/>
      <circle cx="${x1}" cy="${base}" r="3.5" fill="#f5b371"/><circle cx="${x2}" cy="${base}" r="3.5" fill="#f5b371"/>
      ${cx!=null?`<path d="M${cx.toFixed(2)} 7 V${base}" stroke="#f9edd3" stroke-opacity=".45" stroke-dasharray="3 4"/><circle cx="${cx}" cy="${cy}" r="10" fill="#ffd187" fill-opacity=".17"/><circle cx="${cx}" cy="${cy}" r="5.5" fill="#fff0bd" stroke="#f4b562" stroke-width="1.5"/>`:''}
      ${[0,360,720,1080,1440].map(h=>`<text x="${x(h)}" y="114" text-anchor="${h===0?'start':h===1440?'end':'middle'}" fill="#b5cad0" font-size="10" font-family="system-ui,sans-serif">${String(h/60).padStart(2,'0')}h</text>`).join('')}
    </svg></div>
    ${atual?.quando?`<div class="wx-v61-solar-observacao"><i></i> Posição ilustrativa às ${atual.quando}</div>`:''}
    <div class="wx-v60-solar-horas"><div>${ICONE_METRICA.nascer}<span><small>Nascer do sol</small><strong>${dia.nascer}</strong></span></div><div>${ICONE_METRICA.por}<span><small>Pôr do sol</small><strong>${dia.por}</strong></span></div></div>
  </article>`;
}
function metricasPremium(dia:DiaTempo,pacote:PacoteTempo,isoHoje:string):string{
  const hoje=dia.iso===isoHoje;
  const atual=hoje?pacote.agora:undefined;
  const reserva=fonteReserva(pacote);
  const card=(icone:string,rotulo:string,valor:string,extra='',barra?:number)=>
    `<article class="wx-v60-metrica wx-v61-metrica-${icone}"><div class="wx-v60-metrica-topo">${ICONE_METRICA[icone]}<span>${rotulo}</span></div>
    <strong>${valor}</strong>${extra?`<small>${extra}</small>`:''}
    ${barra!=null?`<div class="wx-v60-medidor" aria-hidden="true"><i style="width:${wxLimite(barra)}%"></i></div>`:''}</article>`;
  const descricao=hoje?(atual?'Condições atuais e previsão de hoje':'Previsão do dia'):'Previsão para '+wxData(dia.iso,{day:'numeric',month:'long'});
  return `<header class="wx-v60-sectionhead"><div><h2>Detalhes do tempo</h2><p>${descricao}</p></div><span class="wx-v60-date-chip">${hoje?'Hoje':wxData(dia.iso,{day:'2-digit',month:'2-digit'})}</span></header>
  <div class="wx-v60-metrics">
    ${card('termo','Mín. / Máx.',dia.min+'° / '+dia.max+'°')}
    ${atual?card('termo','Sensação térmica',atual.sensacao+'°C','Temperatura percebida'):''}
    ${atual?.umidade!=null?card('gota','Umidade',atual.umidade+'%','Umidade relativa',atual.umidade):''}
    ${!reserva?card('chuva','Chance de chuva',dia.chuva+'%','Probabilidade máxima do dia',dia.chuva):''}
    ${!reserva&&dia.chuvaMm!=null?card('chuva','Precipitação',wxNumero(dia.chuvaMm)+' mm','Volume previsto no dia'):''}
    ${atual?.vento!=null?card('vento','Vento',atual.vento+' km/h',atual.ventoDir!=null?'De '+pontoCardeal(atual.ventoDir):'Velocidade atual'):dia.ventoMax!=null?card('vento','Vento máximo',dia.ventoMax+' km/h','Previsto no dia'):''}
    ${dia.uv!=null?card('uv','Índice UV',wxNumero(dia.uv),rotuloUV(dia.uv),dia.uv/11*100):''}
    ${atual?.pressao!=null?card('pressao','Pressão',atual.pressao+' hPa','Pressão ao nível do mar'):''}
    ${hoje&&pacote.visibilidadeKm!=null?card('olho','Visibilidade',wxNumero(pacote.visibilidadeKm)+' km','Distância estimada'):''}
  </div>
  ${solarPremium(dia,atual)}
  ${reserva?'<p class="wx-v60-note">A fonte alternativa não fornece todas as métricas. Mostramos somente os dados disponíveis.</p>':''}`;
}

function paginaClimaPremium(cidade:Cidade,dia:DiaTempo,ehHoje:boolean,pacote:PacoteTempo,isoHoje:string):string{
  const agora=ehHoje?pacote.agora:undefined;
  const clima=climaDe(agora?.codigo??dia.codigo);
  const periodo=agora?.ehDia===false?'noite':periodoAtual(dia,agora);
  const reserva=fonteReserva(pacote);
  const selecionado=pacote.dias.find(d=>d.iso===diaSelecionadoIso)??dia;
  const atualizado=new Date(pacote.buscadoEm).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit',timeZone:'America/Sao_Paulo'});
  const dias=pacote.dias.slice(0,16);
  const min=Math.min(...dias.map(d=>d.min)),max=Math.max(...dias.map(d=>d.max));
  const amplitude=Math.max(1,max-min);
  const horas=pacote.horas;
  const horaMin=horas.length?Math.min(...horas.map(h=>h.temp)):0,horaMax=horas.length?Math.max(...horas.map(h=>h.temp)):0;
  const horaAmp=Math.max(1,horaMax-horaMin);
  const pontosHora=horas.map((h,i)=>[(i+.5)*64,54-(h.temp-horaMin)/horaAmp*40]);
  const linhaHora=pontosHora.map(([x,y],i)=>`${i?'L':'M'}${x} ${y.toFixed(2)}`).join(' ');
  const hojeData=wxData(dia.iso,{weekday:'long',day:'numeric',month:'long'}).replace(/^./,c=>c.toUpperCase());
  const alertas=alertasDoTempo(dia,pacote,agora?.sensacao??dia.max);
  return `<div class="wx-pagina wx-premium" data-wx-pagina data-versao="${VERSAO_TEMPO_PREMIUM}">
    <main class="wx-painel wx-v60-panel wx-v61-panel" aria-label="Clima e Tempo em ${esc(cidade.nome)}">
      <header class="wx-v60-header">
        <button type="button" class="wx-v60-icon-btn" data-wx-voltar aria-label="Voltar ao calendário">${wxIcon('back')}</button>
        <div class="wx-v60-header-title"><h1>Clima &amp; Tempo</h1><button type="button" class="wx-v60-city-button" data-wx-cidade aria-label="Trocar cidade da previsão">${wxIcon('pin')}<span>${esc(cidade.nome)}${cidade.uf?' · '+esc(cidade.uf):''}</span>${wxIcon('chevron')}</button></div>
        <button type="button" class="wx-v60-icon-btn wx-v60-refresh" data-wx-atualizar aria-label="Atualizar previsão" title="Atualizar previsão"><span class="wx-atualizar-icone">${wxIcon('refresh')}</span></button>
      </header>
      <p class="wx-v60-refresh-status" data-wx-refresh-status role="status" hidden></p>
      <section class="wx-v60-hero wx-v60-${clima} wx-v60-${periodo}" aria-label="Resumo da previsão">
        <div class="wx-v61-hero-art" aria-hidden="true"></div><div class="wx-v60-hero-top"><span>${agora?'Condições atuais':ehHoje?'Previsão de hoje':'Próxima previsão'}</span><span class="wx-v60-hero-date">${hojeData}</span></div>
        <div class="wx-v60-hero-main"><div class="wx-v60-hero-info">
          <div class="wx-v60-hero-temp"><strong>${agora?agora.temp:dia.max}</strong><span>°C</span></div>
          <h2>${wxCondicao(clima)}</h2><p>${agora?'Sensação de '+agora.sensacao+'°C':'Máxima prevista do dia'}</p>
        </div><div class="wx-v60-hero-icon">${climaPremium(clima,periodo==='noite')}</div></div>
        <div class="wx-v60-hero-stats${reserva?' wx-v60-stats-dupla':''}">
          <div>${wxIcon('down')}<span>Mínima<strong>${dia.min}°</strong></span></div>
          <div>${wxIcon('up')}<span>Máxima<strong>${dia.max}°</strong></span></div>
          ${!reserva?`<div>${wxIcon('rain')}<span>Chuva<strong>${dia.chuva}%</strong></span></div>`:''}
        </div>
        <div class="wx-v60-hero-foot">${wxIcon('clock')} <span>${pacote.desatualizado?'Dados em cache · Atualizados às':'Atualizados às'} ${atualizado}</span><span>${reserva?'MET Norway':'Open-Meteo'}</span></div>
      </section>
      ${alertas.length?`<section class="wx-v60-alerts" aria-label="Avisos baseados na previsão">${alertas.map(a=>`<article class="wx-v60-alert wx-v60-alert-${a.tipo}"><span class="wx-v60-alert-icon">${ICONE_METRICA[a.tipo==='calor'?'termo':a.tipo==='uv'?'uv':a.tipo==='vento'?'vento':'chuva']}</span><div><strong>${a.titulo}</strong><p>${a.texto}</p></div></article>`).join('')}</section>`:''}
      <div class="wx-v60-grid">
        <div class="wx-v60-col">
          ${horas.length?`<section class="wx-v60-card" aria-label="Previsão horária">
            <header class="wx-v60-sectionhead"><div><h2>Próximas horas</h2><p>Temperatura e chance de chuva</p></div><span class="wx-v60-range">${horas.length} h</span></header>
            <div class="wx-v60-hours" tabindex="0" aria-label="Deslize para ver a previsão por hora"><div class="wx-v61-hourtrack" style="--wx-count:${horas.length}"><div class="wx-v61-hour-row">${horas.map((h,i)=>{
              const d= h.iso?pacote.dias.find(d=>d.iso===h.iso!.slice(0,10)):dia;
              const minuto=minutosDe(h.iso?.slice(11,16)??(i===0?agora?.quando:h.rotulo));
              const nascer=minutosDe(d?.nascer),por=minutosDe(d?.por);
              const noite=minuto!=null&&nascer!=null&&por!=null?(minuto<nascer||minuto>=por):i===0&&periodo==='noite';
              return `<div class="wx-v60-hour ${i===0?'wx-v60-hour-now':''}"><small>${h.iso?.slice(11,16)??(i===0&&agora?.quando?agora.quando.slice(0,2)+':00':h.rotulo==='Agora'?'Hora atual':h.rotulo)}</small><span class="wx-v60-hour-icon">${climaPremium(climaDe(h.codigo),noite)}</span><strong>${h.temp}°</strong></div>`;
            }).join('')}</div>
            <div class="wx-v61-hour-curve"><svg viewBox="0 0 ${horas.length*64} 64" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="wx61-hour-fill" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#45b5a3" stop-opacity=".26"/><stop offset="1" stop-color="#45b5a3" stop-opacity=".015"/></linearGradient></defs>
            <path d="M0 20 H${horas.length*64} M0 44 H${horas.length*64}" stroke="currentColor" stroke-opacity=".12" stroke-dasharray="3 5" fill="none"/>
            <path d="${linhaHora} L${pontosHora.at(-1)?.[0]??0} 64 H32 Z" fill="url(#wx61-hour-fill)"/>
            <path d="${linhaHora}" stroke="#239d8c" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round" fill="none"/>${pontosHora.map(([x,y])=>`<circle cx="${x}" cy="${y}" r="3" fill="#60c9b5" stroke="#177d70" stroke-width="1"/>`).join('')}</svg></div>
            <div class="wx-v61-rain-row">${horas.map(h=>`<span class="wx-v60-hour-rain">${wxIcon('rain')}${h.chuva}%</span>`).join('')}</div></div></div>
          </section>`:''}
          <section class="wx-v60-card" aria-label="Previsão diária">
            <header class="wx-v60-sectionhead"><div><h2>Previsão diária</h2><p>${dias.length} dias disponíveis · Toque para ver detalhes</p></div></header>
            <div class="wx-v60-days">${dias.map((d,i)=>{
              const ini=wxLimite((d.min-min)/amplitude*100),larg=wxLimite((d.max-d.min)/amplitude*100);
              const ativo=d.iso===selecionado.iso;
              return `<button type="button" class="wx-v60-day wx-dia${ativo?' selecionado':''}${i>=7?' wx-dia-extra':''}" data-wx-dia="${d.iso}" aria-pressed="${ativo}" ${i>=7&&!verMaisAberto?'hidden':''} aria-label="${wxData(d.iso,{weekday:'long',day:'numeric',month:'long'})}, ${wxCondicao(climaDe(d.codigo))}, mínima ${d.min}, máxima ${d.max}${reserva?'':', chuva '+d.chuva+'%'}">
                <span class="wx-v60-day-date"><strong>${d.iso===isoHoje?'Hoje':wxData(d.iso,{weekday:'short'}).replace('.','')}</strong><small>${wxData(d.iso,{day:'2-digit',month:'2-digit'})}</small></span>
                <span class="wx-v60-day-weather">${climaPremium(climaDe(d.codigo))}</span>
                <span class="wx-v60-day-rain">${!reserva?wxIcon('rain')+d.chuva+'%':'—'}</span>
                <span class="wx-v60-day-temps"><span>${d.min}°</span><span class="wx-v60-temp-track" aria-hidden="true"><i style="left:${ini}%;width:${Math.max(2,Math.min(100-ini,larg))}%"></i></span><strong>${d.max}°</strong></span>
              </button>`;
            }).join('')}</div>
            ${dias.length>7?`<button type="button" class="wx-v60-more" data-wx-ver-mais aria-expanded="${verMaisAberto}">${verMaisAberto?'Mostrar menos':'Ver previsão completa'} ${wxIcon('chevron')}</button>`:''}
          </section>
        </div>
        <div class="wx-v60-col">
          <section class="wx-v60-card wx-v60-details" data-wx-metricas aria-label="Detalhes do dia selecionado">${metricasPremium(selecionado,pacote,isoHoje)}</section>
          <section class="wx-v60-card wx-v60-location"><header class="wx-v60-sectionhead"><div><h2>Localização</h2><p>${esc(cidade.nome)}${cidade.uf?' · '+esc(cidade.uf):''}</p></div><span class="wx-v60-location-icon">${wxIcon('pin')}</span></header>
            ${acoesCartao(cidade).replace(/📍 (atualizar minha localização|usar minha localização)/,(_,rotulo)=>wxIcon('pin')+' '+rotulo.charAt(0).toUpperCase()+rotulo.slice(1)).replace('>trocar cidade</button>','>Trocar cidade</button>')}
          </section>
        </div>
      </div>
      <footer class="wx-v60-footer">Dados meteorológicos: ${reserva?'MET Norway (yr.no)':'Open-Meteo'}. Previsões podem variar; os avisos são informativos, não alertas oficiais. Imagens ilustrativas.</footer>
    </main>
  </div>`;
}

// O cartão nasce na tela na hora (carregando), antes de qualquer rede:
// a melhoria nunca mais fica invisível esperando a API responder.
function cartaoCarregando(cidade: Cidade): string {
  return `
  <div class="tempo-cartao tempo-mini tempo-fundo-sol-nuvem" data-versao="${VERSAO_TEMPO}" role="status"
    aria-label="Buscando a previsão do tempo">
    <div class="tempo-mini-faixa tempo-mini-estatica">
      <span class="tempo-mini-icone">${iconeTempo('sol-nuvem')}</span>
      <span class="tempo-mini-meio">
        <small class="tempo-mini-onde">${esc(cidade.nome)}${cidade.uf ? `/${esc(cidade.uf)}` : ''} · hoje</small>
        <span class="tempo-mini-condicao">Buscando o tempo…</span>
        <small class="tempo-mini-sub">sol ou chuva na sua folga, já já aparece</small>
      </span>
    </div>
  </div>`;
}

function cartaoErro(cidade: Cidade): string {
  return `
  <div class="tempo-cartao tempo-mini tempo-fundo-nuvem" data-versao="${VERSAO_TEMPO}" role="status"
    aria-label="Previsão do tempo indisponível agora">
    <div class="tempo-mini-faixa tempo-mini-estatica">
      <span class="tempo-mini-icone">${iconeTempo('nuvem')}</span>
      <span class="tempo-mini-meio">
        <small class="tempo-mini-onde">previsão do tempo</small>
        <span class="tempo-mini-condicao">Não consegui puxar o tempo agora</span>
        <small class="tempo-mini-sub">confere a internet e tenta de novo — ou usa sua localização</small>
      </span>
    </div>
    <div class="tempo-mini-erro-acoes">
      <span class="tempo-acoes">
        <button type="button" class="tempo-localizar" data-tempo-localizar>📍 usar minha localização</button>
        <button type="button" class="tempo-trocar" data-tempo-tentar>tentar de novo</button>
        <button type="button" class="tempo-trocar" data-tempo-trocar
          aria-label="Trocar a cidade da previsão">trocar cidade</button>
      </span>
      <p class="tempo-status" data-tempo-status role="alert" hidden></p>
      <form class="tempo-busca" data-tempo-busca hidden>
        <label>Qual é a sua cidade?
          <input type="text" name="cidade" autocomplete="off" placeholder="Ex.: Nova Iguaçu" maxlength="60" />
        </label>
        <div class="tempo-busca-resultados" data-tempo-resultados></div>
        <p class="tempo-busca-erro" data-tempo-erro role="alert" hidden></p>
      </form>
    </div>
  </div>`;
}

// Nome da cidade a partir da coordenada (gratuito, sem chave). Se
// falhar, o clima sai do mesmo jeito, só com o rótulo genérico.
async function nomeDaCoordenada(lat: number, lon: number): Promise<{ nome: string; uf: string }> {
  const tentativas: Array<() => Promise<{ nome: string; uf: string }>> = [
    async () => {
      const r = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}&zoom=10&accept-language=pt-BR`,
      );
      if (!r.ok) throw new Error('nominatim');
      const d = await r.json() as { address?: Record<string, string> };
      const nome = d.address?.city || d.address?.town || d.address?.municipality || d.address?.village || '';
      const uf = (d.address?.['ISO3166-2-lvl4'] ?? '').replace(/^BR-/, '');
      if (!nome) throw new Error('sem cidade');
      return { nome, uf };
    },
    async () => {
      const r = await fetch(
        `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=pt`,
      );
      if (!r.ok) throw new Error('bigdatacloud');
      const d = await r.json() as { city?: string; locality?: string; principalSubdivisionCode?: string };
      const nome = d.city || d.locality || '';
      if (!nome) throw new Error('sem cidade');
      return { nome, uf: (d.principalSubdivisionCode ?? '').replace(/^BR-/, '') };
    },
  ];
  for (const tentar of tentativas) {
    try { return await tentar(); } catch { /* tenta a próxima fonte */ }
  }
  return { nome: 'Minha localização', uf: '' };
}

// Automação: se a permissão de localização JÁ foi concedida e a cidade
// veio do GPS, sincroniza a coordenada ao abrir a página (no máximo a
// cada 30 min). Nunca pede permissão do nada.
let ultimaSincLocal = 0;
async function sincronizarLocalizacaoSePermitido(isoHoje: string) {
  try {
    if (!cidadeAtual || cidadeAtual.fonte !== 'gps') return;
    if (Date.now() - ultimaSincLocal < 30 * 60 * 1000) return;
    const permissao = await navigator.permissions?.query({ name: 'geolocation' as PermissionName });
    if (permissao?.state !== 'granted' || !('geolocation' in navigator)) return;
    ultimaSincLocal = Date.now();
    navigator.geolocation.getCurrentPosition((posicao) => {
      void (async () => {
        const lat = Math.round(posicao.coords.latitude * 100) / 100;
        const lon = Math.round(posicao.coords.longitude * 100) / 100;
        if (cidadeAtual && lat === cidadeAtual.lat && lon === cidadeAtual.lon) return;
        const { nome, uf } = await nomeDaCoordenada(lat, lon);
        try {
          localStorage.setItem(CHAVE_CIDADE, JSON.stringify({ nome, uf, lat, lon, fonte: 'gps' }));
          localStorage.removeItem(CHAVE_CACHE);
        } catch { /* segue sem salvar */ }
        void iniciarTempo(isoHoje, trabalhandoHojeAtual, true, true);
      })();
    }, () => { /* silêncio: mantém a cidade atual */ }, { timeout: 8000, maximumAge: 10 * 60 * 1000 });
  } catch { /* navegador sem Permissions API: nada a fazer */ }
}

// Ações comuns (localização, trocar cidade, tentar de novo, hidratação):
// valem na faixa de erro e dentro da página do clima.
function ligarAcoesComuns(raiz: HTMLElement, isoHoje: string) {
  raiz.querySelector<HTMLButtonElement>('[data-hidratacao-ok]')?.addEventListener('click', (e) => {
    try { localStorage.setItem('escala-facil:hidratacao-' + isoHoje, 'ok'); } catch {}
    (e.currentTarget as HTMLElement).closest('.tempo-hidratacao')?.remove();
  });
  const status = raiz.querySelector<HTMLElement>('[data-tempo-status]');
  const avisar = (texto: string) => {
    if (!status) return;
    status.textContent = texto;
    status.hidden = false;
  };

  raiz.querySelector<HTMLButtonElement>('[data-tempo-tentar]')
    ?.addEventListener('click', () => { void iniciarTempo(isoHoje, trabalhandoHojeAtual, paginaAberta); });

  const botaoLocal = raiz.querySelector<HTMLButtonElement>('[data-tempo-localizar]');
  botaoLocal?.addEventListener('click', () => {
    if (!('geolocation' in navigator)) {
      avisar('Este aparelho não tem localização. Usa o “trocar cidade” aqui do lado.');
      return;
    }
    botaoLocal.disabled = true;
    botaoLocal.textContent = '📍 localizando…';
    navigator.geolocation.getCurrentPosition(
      (posicao) => {
        void (async () => {
          // Arredonda (~1 km): clima não precisa do ponto exato.
          const lat = Math.round(posicao.coords.latitude * 100) / 100;
          const lon = Math.round(posicao.coords.longitude * 100) / 100;
          const { nome, uf } = await nomeDaCoordenada(lat, lon);
          const cidade: Cidade = { nome, uf, lat, lon, fonte: 'gps' };
          try {
            localStorage.setItem(CHAVE_CIDADE, JSON.stringify(cidade));
            localStorage.removeItem(CHAVE_CACHE);
          } catch { /* segue sem salvar */ }
          void iniciarTempo(isoHoje, trabalhandoHojeAtual, paginaAberta);
        })();
      },
      (erro) => {
        botaoLocal.disabled = false;
        botaoLocal.textContent = '📍 usar minha localização';
        avisar(erro.code === erro.PERMISSION_DENIED
          ? 'Localização negada. Libera a permissão de localização do site nas configurações do navegador — ou toca em “trocar cidade”.'
          : 'Não consegui te localizar agora. Confere se a localização do aparelho está ligada e tenta de novo.');
      },
      { timeout: 12000, maximumAge: 10 * 60 * 1000 },
    );
  });

  const botao = raiz.querySelector<HTMLButtonElement>('[data-tempo-trocar]');
  const form = raiz.querySelector<HTMLFormElement>('[data-tempo-busca]');
  if (!botao || !form) return;
  const campo = form.elements.namedItem('cidade') as HTMLInputElement;
  const resultados = form.querySelector<HTMLElement>('[data-tempo-resultados]') as HTMLElement;
  const erro = form.querySelector<HTMLElement>('[data-tempo-erro]') as HTMLElement;

  botao.addEventListener('click', () => {
    form.hidden = !form.hidden;
    if (!form.hidden) campo.focus();
  });

  let temporizador = 0;
  campo.addEventListener('input', () => {
    window.clearTimeout(temporizador);
    const termo = campo.value.trim();
    erro.hidden = true;
    if (termo.length < 3) { resultados.innerHTML = ''; return; }
    temporizador = window.setTimeout(async () => {
      try {
        const cidades = await buscarCidades(termo);
        if (!cidades.length) {
          resultados.innerHTML = '';
          erro.textContent = 'Não achei essa cidade. Confere a escrita e tenta de novo.';
          erro.hidden = false;
          return;
        }
        resultados.innerHTML = cidades.map((c, i) =>
          `<button type="button" class="tempo-cidade-opcao" data-indice="${i}">${esc(c.nome)}${c.uf ? ` · ${esc(c.uf)}` : ''}</button>`,
        ).join('');
        resultados.querySelectorAll<HTMLButtonElement>('.tempo-cidade-opcao').forEach((b) =>
          b.addEventListener('click', () => {
            const escolhida: Cidade = { ...cidades[Number(b.dataset.indice)], fonte: 'cidade' };
            try {
              localStorage.setItem(CHAVE_CIDADE, JSON.stringify(escolhida));
              localStorage.removeItem(CHAVE_CACHE);
            } catch { /* segue sem salvar */ }
            void iniciarTempo(isoHoje, trabalhandoHojeAtual, paginaAberta);
          }));
      } catch {
        erro.textContent = 'Sem conexão para buscar a cidade agora. Tenta de novo daqui a pouco.';
        erro.hidden = false;
      }
    }, 450);
  });
  form.addEventListener('submit', (e) => e.preventDefault());
}

// --- Página dedicada do clima (v42) ---
// Portal direto no <body>: fora do cartão do calendário, sem overflow
// nem transform de ancestral prendendo a tela. Rola só a página.
function portalPagina(): HTMLElement {
  let portal = document.getElementById('wx-pagina-portal');
  if (!portal) {
    portal = document.createElement('div');
    portal.id = 'wx-pagina-portal';
    document.body.appendChild(portal);
  }
  return portal;
}

function renderizarPaginaClima(isoHoje: string, preservarRolagem = false) {
  if (!cidadeAtual || !pacoteAtual) return;
  const portal = portalPagina();
  const paginaAntes = portal.querySelector<HTMLElement>('[data-wx-pagina]');
  const rolagem = preservarRolagem ? (paginaAntes?.scrollTop ?? 0) : 0;
  const rolagemHoras = preservarRolagem ? (paginaAntes?.querySelector<HTMLElement>('.wx-v60-hours')?.scrollLeft ?? 0) : 0;
  const dia = previsaoAtual.get(isoHoje)
    ?? pacoteAtual.dias.find((d) => d.iso >= isoHoje)
    ?? pacoteAtual.dias[0];
  if (!previsaoAtual.has(diaSelecionadoIso)) diaSelecionadoIso=dia.iso;
  portal.innerHTML = previewPremium
    ? paginaClimaPremium(cidadeAtual, dia, dia.iso === isoHoje, pacoteAtual, isoHoje)
    : paginaClimaHtml(cidadeAtual, dia, dia.iso === isoHoje, pacoteAtual, isoHoje);
  ligarAcoesPagina(portal, isoHoje);
  const pagina = portal.querySelector<HTMLElement>('[data-wx-pagina]');
  if (pagina && rolagem) pagina.scrollTop = rolagem;
  const horas=pagina?.querySelector<HTMLElement>('.wx-v60-hours');if(horas)horas.scrollLeft=rolagemHoras;
}

function fecharPaginaClima() {
  if (!paginaAberta) return;
  paginaAberta = false;
  historicoClima = false;
  document.getElementById('wx-pagina-portal')?.remove();
  document.body.classList.remove('wx-pagina-aberta');
  // Volta ao calendário exatamente onde a pessoa estava (mês e rolagem).
  window.scrollTo({ top: rolagemCalendario, behavior: 'auto' });
  document.querySelector<HTMLButtonElement>('[data-tempo-expandir]')?.focus({ preventScroll: true });
}

function pedirFecharPaginaClima() {
  // Se empurramos #clima no history, voltar por ele mantém o botão
  // voltar do Android consistente (popstate fecha a página).
  if (historicoClima) window.history.back();
  else fecharPaginaClima();
}

function abrirPaginaClima(isoHoje: string) {
  if (paginaAberta || !pacoteAtual || !cidadeAtual) return;
  paginaAberta = true;
  rolagemCalendario = window.scrollY;
  if (!diaSelecionadoIso) diaSelecionadoIso = isoHoje;
  renderizarPaginaClima(isoHoje);
  document.body.classList.add('wx-pagina-aberta');
  try {
    window.history.pushState({ escalaClima: true }, '', '#clima');
    historicoClima = true;
  } catch { historicoClima = false; }
  if (!ouvintesPaginaLigados) {
    ouvintesPaginaLigados = true;
    window.addEventListener('popstate', () => {
      if (paginaAberta) fecharPaginaClima();
    });
    window.addEventListener('keydown', (e) => {
      if (paginaAberta && e.key === 'Escape') pedirFecharPaginaClima();
    });
  }
  document.querySelector<HTMLButtonElement>('[data-wx-voltar]')?.focus({ preventScroll: true });
  // Automação: abrir a página atualiza se o dado passou de 5 min
  // (respeita o limite da API; o cache de 10 min segue valendo).
  if (pacoteAtual && Date.now() - pacoteAtual.buscadoEm > 5 * 60 * 1000) {
    void iniciarTempo(isoHoje, trabalhandoHojeAtual, true, true);
  }
  void sincronizarLocalizacaoSePermitido(isoHoje);
}

function ligarAcoesPagina(raiz: HTMLElement, isoHoje: string) {
  raiz.querySelector<HTMLButtonElement>('[data-wx-voltar]')
    ?.addEventListener('click', pedirFecharPaginaClima);
  const botaoAtualizar = raiz.querySelector<HTMLButtonElement>('[data-wx-atualizar]');
  botaoAtualizar?.addEventListener('click', () => {
    botaoAtualizar.disabled = true;
    botaoAtualizar.classList.add('girando');
    const rotulo = botaoAtualizar.querySelector('strong');
    if (rotulo) rotulo.textContent = 'Atualizando…';
    botaoAtualizar.setAttribute('aria-busy','true');
    void iniciarTempo(isoHoje, trabalhandoHojeAtual, true, true);
  });
  const verMais = raiz.querySelector<HTMLButtonElement>('[data-wx-ver-mais]');
  verMais?.addEventListener('click', () => {
    verMaisAberto = verMais.getAttribute('aria-expanded') !== 'true';
    verMais.setAttribute('aria-expanded', String(verMaisAberto));
    if(raiz.querySelector('.wx-premium'))verMais.innerHTML=(verMaisAberto?'Mostrar menos':'Ver previsão completa')+' '+wxIcon('chevron');
    else verMais.textContent = verMaisAberto ? 'Ver menos ‹' : 'Ver mais ›';
    raiz.querySelectorAll<HTMLElement>('.wx-dia-extra').forEach((d) => { d.hidden = !verMaisAberto; });
  });
  raiz.querySelectorAll<HTMLButtonElement>('[data-wx-dia]').forEach((botaoDia) => {
    botaoDia.addEventListener('click', () => {
      const diaSel = previsaoAtual.get(botaoDia.dataset.wxDia ?? '');
      const alvo = raiz.querySelector<HTMLElement>('[data-wx-metricas]');
      if (!diaSel || !alvo || !pacoteAtual) return;
      diaSelecionadoIso = diaSel.iso;
      raiz.querySelectorAll('.wx-dia').forEach((d) => {d.classList.toggle('selecionado', d === botaoDia);if(raiz.querySelector('.wx-premium'))d.setAttribute('aria-pressed',String(d===botaoDia));});
      if(raiz.querySelector('.wx-premium')){
        alvo.innerHTML=metricasPremium(diaSel,pacoteAtual,isoHoje);
        // Em telas estreitas, leva ao detalhe escolhido; desktop mantém as duas colunas.
        if(matchMedia('(max-width:860px)').matches)alvo.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth'});
      }else alvo.innerHTML = metricasHtml(diaSel, pacoteAtual, diaSel.iso === isoHoje);
    });
  });
  ligarAcoesComuns(raiz, isoHoje);
  raiz.querySelector<HTMLButtonElement>('[data-wx-cidade]')?.addEventListener('click',()=>{
    const local=raiz.querySelector<HTMLElement>('.wx-v60-location');
    if(!local)return;
    local.scrollIntoView({block:'start',behavior:'auto'});
    const form=local.querySelector<HTMLFormElement>('[data-tempo-busca]');
    if(form?.hidden)local.querySelector<HTMLButtonElement>('[data-tempo-trocar]')?.click();
    else form?.querySelector<HTMLInputElement>('input')?.focus();
  });
}

function ligarAcoes(raiz: HTMLElement, isoHoje: string) {
  raiz.querySelector<HTMLButtonElement>('[data-tempo-expandir]')
    ?.addEventListener('click', () => abrirPaginaClima(isoHoje));
  ligarAcoesComuns(raiz, isoHoje);
}

/**
 * Liga a previsão na tela da escala. Chamar depois de desenhar o
 * calendário e a lista de folgas. O cartão aparece na hora; se a
 * rede falhar, ele mostra o erro com tentar de novo/localização em
 * vez de sumir — e calendário/folgas seguem intactos.
 */
export async function iniciarTempo(isoHoje: string, trabalhandoHoje = false, silencioso = false, forcar = false, previaPremium?:boolean) {
  if(previaPremium!==undefined){
    previewPremium=previaPremium;
    if(previaPremium){try{await import('./tempo-premium.css');}catch{previewPremium=false;}}
  }
  trabalhandoHojeAtual = trabalhandoHoje;
  const espaco = document.getElementById('tempo-hoje');
  if (!espaco) return;
  const cidade = cidadeSalva();
  if (!silencioso) { espaco.innerHTML = cartaoCarregando(cidade); ligarAcoes(espaco, isoHoje); }
  try {
    const pacote = await buscarPacote(cidade, forcar);
    const dias = pacote.dias;
    // A tela pode ter mudado enquanto buscava (sair, editar escala…).
    if (!document.body.contains(espaco)) return;
    pacoteAtual = pacote; cidadeAtual = cidade;
    previsaoAtual = new Map(dias.map((d) => [d.iso, d]));
    const dia = previsaoAtual.get(isoHoje)
      ?? dias.find((d) => d.iso >= isoHoje)
      ?? dias[0];
    espaco.innerHTML = cartaoHoje(cidade, dia, dia.iso === isoHoje, pacote, isoHoje);
    ligarAcoes(espaco, isoHoje);
    if (paginaAberta) renderizarPaginaClima(isoHoje, true);
    aplicarTempoNoCalendario();
    preencherFolgas();
    window.clearInterval(relogioAtualizacao);
    relogioAtualizacao = window.setInterval(() => {
      if (document.visibilityState === 'visible' && document.getElementById('tempo-hoje')) {
        void iniciarTempo(isoHoje, trabalhandoHojeAtual, true);
      }
    }, CACHE_MS);
  } catch {
    if (!document.body.contains(espaco)) return;
    if (paginaAberta) {
      // Página aberta e a rede falhou: mantém os dados que já estavam
      // na tela e avisa dentro da página, sem fabricar previsão.
      const status = document.querySelector<HTMLElement>('#wx-pagina-portal [data-wx-refresh-status]')??document.querySelector<HTMLElement>('#wx-pagina-portal [data-tempo-status]');
      if (status) {
        status.textContent = 'Sem conexão agora — mostrando a última atualização que chegou.';
        status.hidden = false;
      }
      const botao = document.querySelector<HTMLButtonElement>('#wx-pagina-portal [data-wx-atualizar]');
      if (botao) { botao.disabled = false; botao.classList.remove('girando'); botao.removeAttribute('aria-busy');const rotulo=botao.querySelector('strong');if(rotulo)rotulo.textContent='Atualizar Dados'; }
      return;
    }
    previsaoAtual = new Map();
    espaco.innerHTML = cartaoErro(cidade);
    ligarAcoes(espaco, isoHoje);
    document.querySelectorAll<HTMLElement>('.folga-tempo').forEach((alvo) => {
      alvo.innerHTML = '<span class="folga-tempo-espera">🌦️ previsão indisponível agora — tenta de novo no cartão do tempo</span>';
    });
  }
}
