// Previsão do tempo na folga (v33) — módulo aditivo e isolado.
//
// Nada aqui pode quebrar o app: se a rede falhar, a API mudar ou o
// aparelho estiver offline, os espaços do tempo simplesmente somem e
// calendário/folgas seguem como sempre foram. Sem GPS: só a cidade
// escolhida (padrão Nova Iguaçu, trocável), guardada neste aparelho.
// Fonte: Open-Meteo (gratuita, sem chave). Cache de 3h no aparelho.

export const VERSAO_TEMPO = 'tempo-v33-previsao-folga';

interface Cidade { nome: string; uf: string; lat: number; lon: number }
interface DiaTempo {
  iso: string;
  codigo: number;
  max: number;
  min: number;
  chuva: number; // probabilidade máxima do dia (%)
}

const CIDADE_PADRAO: Cidade = { nome: 'Nova Iguaçu', uf: 'RJ', lat: -22.7592, lon: -43.4511 };
const CHAVE_CIDADE = 'escala-facil:tempo-cidade';
const CHAVE_CACHE = 'escala-facil:tempo-cache';
const CACHE_MS = 3 * 60 * 60 * 1000;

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

async function buscarPrevisao(cidade: Cidade): Promise<DiaTempo[]> {
  // Cache curto: abrir o app várias vezes no dia não bate na API toda vez.
  try {
    const bruto = localStorage.getItem(CHAVE_CACHE);
    if (bruto) {
      const cache = JSON.parse(bruto) as { quando: number; lat: number; lon: number; dias: DiaTempo[] };
      if (Date.now() - cache.quando < CACHE_MS && cache.lat === cidade.lat && cache.lon === cidade.lon
        && Array.isArray(cache.dias) && cache.dias.length) return cache.dias;
    }
  } catch { /* segue para a rede */ }

  const url = 'https://api.open-meteo.com/v1/forecast'
    + `?latitude=${cidade.lat}&longitude=${cidade.lon}`
    + '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max'
    + '&timezone=America%2FSao_Paulo&forecast_days=16';
  const controle = new AbortController();
  const relogio = window.setTimeout(() => controle.abort(), 8000);
  try {
    const resposta = await fetch(url, { signal: controle.signal });
    if (!resposta.ok) throw new Error(`tempo ${resposta.status}`);
    const dados = await resposta.json() as {
      daily?: {
        time?: string[]; weather_code?: number[];
        temperature_2m_max?: number[]; temperature_2m_min?: number[];
        precipitation_probability_max?: (number | null)[];
      };
    };
    const d = dados.daily;
    if (!d?.time?.length) throw new Error('tempo sem dados');
    const dias: DiaTempo[] = d.time.map((iso, i) => ({
      iso,
      codigo: d.weather_code?.[i] ?? 3,
      max: Math.round(d.temperature_2m_max?.[i] ?? 0),
      min: Math.round(d.temperature_2m_min?.[i] ?? 0),
      chuva: Math.round(d.precipitation_probability_max?.[i] ?? 0),
    }));
    try {
      localStorage.setItem(CHAVE_CACHE, JSON.stringify({ quando: Date.now(), lat: cidade.lat, lon: cidade.lon, dias }));
    } catch { /* sem cache, tudo bem */ }
    return dias;
  } catch {
    // Fonte principal fora/limitada: tenta a reserva antes de desistir.
    const dias = await buscarPrevisaoReserva(cidade);
    try {
      localStorage.setItem(CHAVE_CACHE, JSON.stringify({ quando: Date.now(), lat: cidade.lat, lon: cidade.lon, dias }));
    } catch { /* sem cache, tudo bem */ }
    return dias;
  } finally {
    window.clearTimeout(relogio);
  }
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

function cartaoHoje(cidade: Cidade, hojeDia: DiaTempo | undefined): string {
  if (!hojeDia) return '';
  const clima = climaDe(hojeDia.codigo);
  return `
  <div class="tempo-cartao tempo-fundo-${clima}" data-versao="${VERSAO_TEMPO}" role="status"
    aria-label="Previsão de hoje em ${esc(cidade.nome)}: ${ROTULO[clima]}, ${hojeDia.min} a ${hojeDia.max} graus, chance de chuva ${hojeDia.chuva} por cento">
    <span class="tempo-cartao-icone">${iconeTempo(clima, true)}</span>
    <span class="tempo-cartao-meio">
      <small>${esc(cidade.nome)}${cidade.uf ? `/${esc(cidade.uf)}` : ''} · hoje</small>
      <strong>${hojeDia.max}° <em>${ROTULO[clima]}</em></strong>
      <small class="tempo-cartao-min">mínima de ${hojeDia.min}°</small>
    </span>
    <span class="tempo-cartao-chuva"><small>chuva</small><strong>${hojeDia.chuva}%</strong></span>
    <button type="button" class="tempo-trocar" data-tempo-trocar
      aria-label="Trocar a cidade da previsão">trocar cidade</button>
    <form class="tempo-busca" data-tempo-busca hidden>
      <label>Qual é a sua cidade?
        <input type="text" name="cidade" autocomplete="off" placeholder="Ex.: Nova Iguaçu" maxlength="60" />
      </label>
      <div class="tempo-busca-resultados" data-tempo-resultados></div>
      <p class="tempo-busca-erro" data-tempo-erro role="alert" hidden></p>
    </form>
  </div>`;
}

function ligarTrocaCidade(raiz: HTMLElement, aoTrocar: (c: Cidade) => void) {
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
            const escolhida = cidades[Number(b.dataset.indice)];
            try { localStorage.setItem(CHAVE_CIDADE, JSON.stringify(escolhida)); } catch { /* segue sem salvar */ }
            aoTrocar(escolhida);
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
 * calendário e a lista de folgas. Qualquer falha = espaços somem.
 */
export async function iniciarTempo(isoHoje: string) {
  const espaco = document.getElementById('tempo-hoje');
  if (!espaco) return;
  const cidade = cidadeSalva();
  try {
    const dias = await buscarPrevisao(cidade);
    // A tela pode ter mudado enquanto buscava (sair, editar escala…).
    if (!document.body.contains(espaco)) return;
    previsaoAtual = new Map(dias.map((d) => [d.iso, d]));
    espaco.innerHTML = cartaoHoje(cidade, previsaoAtual.get(isoHoje));
    ligarTrocaCidade(espaco, () => { void iniciarTempo(isoHoje); });
    aplicarTempoNoCalendario();
    preencherFolgas();
  } catch {
    espaco.innerHTML = ''; // sem tempo, sem quebrar nada
  }
}
