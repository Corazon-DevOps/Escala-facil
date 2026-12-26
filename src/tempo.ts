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

export const VERSAO_TEMPO = 'tempo-v37-sofisticado';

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
}
interface Agora { temp:number; sensacao:number; umidade:number; vento:number; codigo:number; quando:string }
interface HoraTempo { rotulo:string; temp:number; codigo:number; chuva:number }
interface PacoteTempo { dias:DiaTempo[]; agora?:Agora; horas:HoraTempo[]; buscadoEm:number }

const CIDADE_PADRAO: Cidade = { nome: 'Nova Iguaçu', uf: 'RJ', lat: -22.7592, lon: -43.4511 };
const CHAVE_CIDADE = 'escala-facil:tempo-cidade';
const CHAVE_CACHE = 'escala-facil:tempo-cache-v37';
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

async function buscarPacote(cidade: Cidade): Promise<PacoteTempo> {
  try {
    const bruto = localStorage.getItem(CHAVE_CACHE);
    if (bruto) {
      const c = JSON.parse(bruto) as { quando:number; lat:number; lon:number; pacote:PacoteTempo };
      if (Date.now()-c.quando < CACHE_MS && c.lat===cidade.lat && c.lon===cidade.lon && c.pacote?.dias?.length) return c.pacote;
    }
  } catch { /* rede */ }
  const url='https://api.open-meteo.com/v1/forecast'
    +`?latitude=${cidade.lat}&longitude=${cidade.lon}`
    +'&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,wind_speed_10m'
    +'&hourly=temperature_2m,weather_code,precipitation_probability'
    +'&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,uv_index_max,sunrise,sunset'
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
      chuvaMm:d.daily.precipitation_sum?.[i]}));
    const agora:Agora|undefined=d.current?{temp:Math.round(d.current.temperature_2m),
      sensacao:Math.round(d.current.apparent_temperature??d.current.temperature_2m),
      umidade:Math.round(d.current.relative_humidity_2m??0),vento:Math.round(d.current.wind_speed_10m??0),
      codigo:d.current.weather_code??dias[0].codigo,quando:(d.current.time??'').slice(11,16)}:undefined;
    const horas:HoraTempo[]=[]; const ht:string[]=d.hourly?.time??[];
    const agoraIso=d.current?.time??'';
    let idx=ht.findIndex((t:string)=>t>=agoraIso.slice(0,13)+':00'); if(idx<0)idx=0;
    for(let i=idx;i<Math.min(idx+24,ht.length);i++) horas.push({rotulo:i===idx?'Agora':ht[i].slice(11,13)+':00',
      temp:Math.round(d.hourly.temperature_2m?.[i]??0),codigo:d.hourly.weather_code?.[i]??3,
      chuva:Math.round(d.hourly.precipitation_probability?.[i]??0)});
    const pacote:PacoteTempo={dias,agora,horas,buscadoEm:Date.now()};
    try{localStorage.setItem(CHAVE_CACHE,JSON.stringify({quando:Date.now(),lat:cidade.lat,lon:cidade.lon,pacote}))}catch{}
    return pacote;
  }catch{
    const dias=await buscarPrevisaoReserva(cidade);
    const pacote:PacoteTempo={dias,horas:[],buscadoEm:Date.now()};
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
let detalhesAbertos = false; // v36: preserva a expansão na atualização automática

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

function cartaoHoje(cidade: Cidade, dia: DiaTempo, ehHoje: boolean, pacote: PacoteTempo, isoHoje: string): string {
  const agora=pacote.agora;
  const clima=climaDe(agora?.codigo ?? dia.codigo);
  const onde=cidade.fonte==='gps'?`📍 ${esc(cidade.nome)}`:esc(cidade.nome);
  const tempAgora=agora?.temp ?? dia.max;
  const sensacao=agora?.sensacao ?? dia.max;
  const nivel=nivelCalor(sensacao,dia.max);
  const atualizado=new Date(pacote.buscadoEm).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit',timeZone:'America/Sao_Paulo'});
  const stat=(rot:string,val:string)=>`<span class="tempo-stat"><small>${rot}</small><strong>${val}</strong></span>`;
  const horas=pacote.horas.length?`<section class="tempo-secao tempo-secao-horas" aria-label="Previsão das próximas horas">
      <header class="tempo-secao-cabeca"><h3>Próximas horas</h3><small aria-hidden="true">deslize ›</small></header>
      <div class="tempo-horas" tabindex="0" aria-label="Horários: deslize para o lado para ver as próximas horas">${pacote.horas.map((h,i)=>
    `<span class="tempo-hora${i===0?' tempo-hora-agora':''}"><small class="tempo-hora-rotulo">${h.rotulo}</small><span class="tempo-hora-icone">${iconeTempo(climaDe(h.codigo))}</span><strong>${h.temp}°</strong>${h.chuva>=20?`<small class="tempo-hora-chuva">💧${h.chuva}%</small>`:'<small class="tempo-hora-chuva tempo-hora-seca">·</small>'}</span>`).join('')}</div>
    </section>`:'';
  const proximos=pacote.dias.filter(d=>d.iso>dia.iso).slice(0,5);
  const diasHtml=proximos.length?`<section class="tempo-secao tempo-secao-dias" aria-label="Previsão dos próximos dias">
      <header class="tempo-secao-cabeca"><h3>Próximos dias</h3></header>
      <ul class="tempo-dias">${proximos.map(d=>{
        const data=new Date(d.iso+'T12:00:00');
        const semana=data.toLocaleDateString('pt-BR',{weekday:'short',timeZone:'America/Sao_Paulo'}).replace('.','');
        const diaMes=data.toLocaleDateString('pt-BR',{day:'2-digit',month:'2-digit',timeZone:'America/Sao_Paulo'});
        return `<li class="tempo-dia-linha"><span class="tempo-dia-quando"><strong>${esc(semana)}</strong><small>${diaMes}</small></span><span class="tempo-dia-icone">${iconeTempo(climaDe(d.codigo))}</span><span class="tempo-dia-cond">${ROTULO[climaDe(d.codigo)]}${d.chuva>=20?` · 💧${d.chuva}%`:''}</span><span class="tempo-dia-graus"><small>${d.min}°</small><strong>${d.max}°</strong></span></li>`;
      }).join('')}</ul>
    </section>`:'';
  const condicao=ROTULO[clima].charAt(0).toUpperCase()+ROTULO[clima].slice(1);
  // v36 (pedido do Geovane): faixa MINIMALISTA por padrão; a informação
  // sofisticada completa só aparece ao tocar na faixa.
  return `
  <div class="tempo-cartao tempo-mini tempo-fundo-${clima}${detalhesAbertos?' aberto':''}" data-versao="${VERSAO_TEMPO}">
    ${avisoHidratacao(nivel,sensacao,isoHoje)}
    <button type="button" class="tempo-mini-faixa" data-tempo-expandir
      aria-expanded="${detalhesAbertos}" aria-controls="tempo-detalhes"
      aria-label="Tempo agora em ${esc(cidade.nome)}: ${tempAgora} graus, ${ROTULO[clima]}, sensação de ${sensacao} graus. Tocar para ver os detalhes">
      <span class="tempo-mini-icone">${iconeTempo(clima)}</span>
      <span class="tempo-mini-meio">
        <small class="tempo-mini-onde">${onde}${cidade.uf?`/${esc(cidade.uf)}`:''} · ${ehHoje?'agora':'próximo dia'}</small>
        <span class="tempo-mini-condicao">${condicao} · sensação ${sensacao}°</span>
        <small class="tempo-mini-sub">${dia.min}°–${dia.max}° · chuva ${dia.chuva}%${nivel?` · 🌡️ ${ROTULO_CALOR[nivel].toLowerCase()}`:''}</small>
      </span>
      <span class="tempo-mini-num">${tempAgora}°</span>
      <span class="tempo-mini-seta" aria-hidden="true">⌄</span>
    </button>
    <div class="tempo-detalhes" id="tempo-detalhes" ${detalhesAbertos?'':'hidden'}>
      <div class="tempo-cena" aria-hidden="true"><span class="tempo-cena-sol"></span><span class="tempo-cena-nuvem n1"></span><span class="tempo-cena-nuvem n2"></span><span class="tempo-cena-montanha"></span></div>
      <div class="tempo-hero"><div class="tempo-topo">
        <span class="tempo-cartao-meio">
          <small class="tempo-onde">${onde}${cidade.uf?`/${esc(cidade.uf)}`:''} · ${ehHoje?'agora':'próximo dia'} · atualizado ${atualizado}</small>
          <strong class="tempo-agora-num">${tempAgora}°</strong>
          <span class="tempo-condicao">${condicao} · sensação térmica de ${sensacao}°</span>
          ${nivel?`<span class="tempo-alerta-calor nivel-${nivel}">🌡️ ${ROTULO_CALOR[nivel]} · máxima de ${dia.max}° hoje</span>`:''}
        </span>
        <span class="tempo-cartao-icone">${iconeTempo(clima,true)}</span>
      </div>
      <p class="tempo-hero-sub">${condicao} · ${dia.min}° / ${dia.max}° · sensação de ${sensacao}°</p>
      </div>
      ${horas}
      <div class="tempo-stats">
        ${stat('mínima / máxima',`${dia.min}° / ${dia.max}°`)}
        ${stat('chance de chuva',dia.chuva+'%')}
        ${agora?stat('umidade',agora.umidade+'%'):''}
        ${agora?stat('vento',agora.vento+' km/h'):''}
        ${dia.uv!=null?stat('índice UV',String(dia.uv).replace('.',',')):''}
        ${dia.nascer?stat('nascer do sol',dia.nascer):''}
        ${dia.por?stat('pôr do sol',dia.por):''}
      </div>
      ${diasHtml}
      ${acoesCartao(cidade)}
      <button type="button" class="tempo-fechar-detalhes" data-tempo-fechar>fechar detalhes</button>
    </div>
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

function ligarAcoes(raiz: HTMLElement, isoHoje: string) {
  const faixa = raiz.querySelector<HTMLButtonElement>('[data-tempo-expandir]');
  const detalhes = raiz.querySelector<HTMLElement>('#tempo-detalhes');
  const alternar = (abrir: boolean) => {
    detalhesAbertos = abrir;
    faixa?.setAttribute('aria-expanded', String(abrir));
    raiz.querySelector('.tempo-mini')?.classList.toggle('aberto', abrir);
    if (!detalhes) return;
    const reduzido = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    detalhes.getAnimations().forEach((a) => a.cancel());
    if (reduzido) { detalhes.hidden = !abrir; return; }
    if (abrir) {
      detalhes.hidden = false;
      detalhes.classList.add('animando');
      window.setTimeout(() => detalhes.classList.remove('animando'), 700);
      const altura = detalhes.scrollHeight;
      detalhes.animate(
        [
          { height: '0px', opacity: 0, transform: 'translateY(-10px) scale(.995)' },
          { height: `${altura}px`, opacity: 1, transform: 'translateY(0) scale(1)' },
        ],
        { duration: 520, easing: 'cubic-bezier(.22,.9,.26,1)' },
      );
    } else {
      const altura = detalhes.scrollHeight;
      const anim = detalhes.animate(
        [
          { height: `${altura}px`, opacity: 1, transform: 'translateY(0) scale(1)' },
          { height: '0px', opacity: 0, transform: 'translateY(-8px) scale(.995)' },
        ],
        { duration: 380, easing: 'cubic-bezier(.4,0,.2,1)' },
      );
      anim.onfinish = () => { if (!detalhesAbertos) detalhes.hidden = true; };
    }
  };
  faixa?.addEventListener('click', () => alternar(!detalhesAbertos));
  raiz.querySelector<HTMLButtonElement>('[data-tempo-fechar]')
    ?.addEventListener('click', () => { alternar(false); faixa?.focus(); });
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
    ?.addEventListener('click', () => { void iniciarTempo(isoHoje, trabalhandoHojeAtual); });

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
          void iniciarTempo(isoHoje, trabalhandoHojeAtual);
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
            void iniciarTempo(isoHoje, trabalhandoHojeAtual);
          }));
      } catch {
        erro.textContent = 'Sem conexão para buscar a cidade agora. Tenta de novo daqui a pouco.';
        erro.hidden = false;
      }
    }, 450);
  });
  form.addEventListener('submit', (e) => e.preventDefault());
}

/**
 * Liga a previsão na tela da escala. Chamar depois de desenhar o
 * calendário e a lista de folgas. O cartão aparece na hora; se a
 * rede falhar, ele mostra o erro com tentar de novo/localização em
 * vez de sumir — e calendário/folgas seguem intactos.
 */
export async function iniciarTempo(isoHoje: string, trabalhandoHoje = false, silencioso = false) {
  trabalhandoHojeAtual = trabalhandoHoje;
  const espaco = document.getElementById('tempo-hoje');
  if (!espaco) return;
  const cidade = cidadeSalva();
  if (!silencioso) { espaco.innerHTML = cartaoCarregando(cidade); ligarAcoes(espaco, isoHoje); }
  try {
    const pacote = await buscarPacote(cidade);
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
    previsaoAtual = new Map();
    espaco.innerHTML = cartaoErro(cidade);
    ligarAcoes(espaco, isoHoje);
    document.querySelectorAll<HTMLElement>('.folga-tempo').forEach((alvo) => {
      alvo.innerHTML = '<span class="folga-tempo-espera">🌦️ previsão indisponível agora — tenta de novo no cartão do tempo</span>';
    });
  }
}
