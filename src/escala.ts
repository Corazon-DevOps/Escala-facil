// Lógica pura da escala — sem dependência de UI ou banco.

export interface Bloco {
  trabalho: number;
  folga: number;
  rotulo: string;
}

export interface Modelo {
  id: string;
  nome: string;
  descricao: string;
  destaque?: boolean;
  blocos: Bloco[];
}

export const MODELOS: Modelo[] = [
  {
    id: 'ambev',
    nome: 'Padrão Ambev',
    descricao: '6x2 · 6x2 · 6x2 · 5x3 — ciclo de 32 dias',
    destaque: true,
    blocos: [
      { trabalho: 6, folga: 2, rotulo: '1ª semana · 6x2' },
      { trabalho: 6, folga: 2, rotulo: '2ª semana · 6x2' },
      { trabalho: 6, folga: 2, rotulo: '3ª semana · 6x2' },
      { trabalho: 5, folga: 3, rotulo: 'Semana · 5x3' },
    ],
  },
  {
    id: '6x1',
    nome: '6x1',
    descricao: '6 dias de trabalho, 1 de folga',
    blocos: [{ trabalho: 6, folga: 1, rotulo: 'Semana · 6x1' }],
  },
  {
    id: '5x2',
    nome: '5x2',
    descricao: '5 dias de trabalho, 2 de folga',
    blocos: [{ trabalho: 5, folga: 2, rotulo: 'Semana · 5x2' }],
  },
  {
    id: '12x36',
    nome: '12x36',
    descricao: 'Plantão de 12h, folga de 36h (dias alternados)',
    blocos: [{ trabalho: 1, folga: 1, rotulo: 'Plantão · 12x36' }],
  },
];

export function modeloPorId(id: string): Modelo {
  const preset = MODELOS.find((m) => m.id === id);
  if (preset) return preset;
  // escala personalizada: modelo salvo como JSON "personalizada:[{\"t\":6,\"f\":2},...]"
  if (id.startsWith('personalizada:')) {
    try {
      const bruto = JSON.parse(id.slice('personalizada:'.length)) as Array<{ t: number; f: number }>;
      const blocos = bruto
        .filter((b) => Number.isFinite(b.t) && Number.isFinite(b.f) && b.t >= 1 && b.f >= 0)
        .map((b, i) => ({
          trabalho: Math.min(31, Math.round(b.t)),
          folga: Math.min(31, Math.round(b.f)),
          rotulo: `Bloco ${i + 1} · ${Math.round(b.t)}x${Math.round(b.f)}`,
        }));
      if (blocos.length) {
        return {
          id,
          nome: 'Escala personalizada',
          descricao: blocos.map((b) => `${b.trabalho}x${b.folga}`).join(' · '),
          blocos,
        };
      }
    } catch { /* cai no padrão */ }
  }
  return MODELOS[0];
}

export function idPersonalizada(blocos: Array<{ trabalho: number; folga: number }>): string {
  return 'personalizada:' + JSON.stringify(blocos.map((b) => ({ t: b.trabalho, f: b.folga })));
}

export function ehPersonalizada(id: string): boolean {
  return id.startsWith('personalizada:');
}

export interface Escala {
  nome: string;
  modelo: string;
  /** índice do bloco em que a pessoa está (0-based) */
  etapa: number;
  /** data (yyyy-mm-dd) em que começou o período de trabalho dessa etapa */
  dataInicio: string;
}

export interface DiaInfo {
  data: Date;
  trabalhando: boolean;
  /** posição no ciclo, 1-based */
  posicaoCiclo: number;
  cicloTotal: number;
  blocoIndex: number;
  blocoRotulo: string;
  /** dia dentro do trecho atual (trabalho ou folga), 1-based */
  diaNoTrecho: number;
  totalTrecho: number;
}

const DIA_MS = 86_400_000;

/** Data local à meia-noite, sem erro de fuso. */
export function parseData(iso: string): Date {
  const [a, m, d] = iso.split('-').map(Number);
  return new Date(a, (m ?? 1) - 1, d ?? 1);
}

export function hoje(): Date {
  const agora = new Date();
  return new Date(agora.getFullYear(), agora.getMonth(), agora.getDate());
}

export function somarDias(data: Date, dias: number): Date {
  return new Date(data.getFullYear(), data.getMonth(), data.getDate() + dias);
}

function diffDias(a: Date, b: Date): number {
  // diferença em dias corridos entre duas datas locais (a - b)
  const ua = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const ub = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((ua - ub) / DIA_MS);
}

export function cicloTotal(modelo: Modelo): number {
  return modelo.blocos.reduce((s, b) => s + b.trabalho + b.folga, 0);
}

export function totais(modelo: Modelo): { trabalho: number; folga: number } {
  return {
    trabalho: modelo.blocos.reduce((s, b) => s + b.trabalho, 0),
    folga: modelo.blocos.reduce((s, b) => s + b.folga, 0),
  };
}

/** Deslocamento (dias) do início da etapa dentro do ciclo. */
function offsetEtapa(modelo: Modelo, etapa: number): number {
  let soma = 0;
  for (let i = 0; i < etapa && i < modelo.blocos.length; i++) {
    soma += modelo.blocos[i].trabalho + modelo.blocos[i].folga;
  }
  return soma;
}

export function infoDoDia(escala: Escala, data: Date): DiaInfo {
  const modelo = modeloPorId(escala.modelo);
  const total = cicloTotal(modelo);
  const inicio = parseData(escala.dataInicio);
  const bruto = offsetEtapa(modelo, escala.etapa) + diffDias(data, inicio);
  const pos = ((bruto % total) + total) % total; // 0-based

  let acumulado = 0;
  for (let i = 0; i < modelo.blocos.length; i++) {
    const bloco = modelo.blocos[i];
    const tam = bloco.trabalho + bloco.folga;
    if (pos < acumulado + tam) {
      const dentro = pos - acumulado;
      const trabalhando = dentro < bloco.trabalho;
      return {
        data,
        trabalhando,
        posicaoCiclo: pos + 1,
        cicloTotal: total,
        blocoIndex: i,
        blocoRotulo: bloco.rotulo,
        diaNoTrecho: trabalhando ? dentro + 1 : dentro - bloco.trabalho + 1,
        totalTrecho: trabalhando ? bloco.trabalho : bloco.folga,
      };
    }
    acumulado += tam;
  }
  throw new Error('posição fora do ciclo');
}

export interface FaixaFolga {
  inicio: Date;
  fim: Date;
  dias: number;
  /** dias a partir de hoje até começar (0 = hoje) */
  emDias: number;
}

/** Próximas faixas de folga a partir de hoje (inclui a atual, se estiver de folga). */
export function proximasFolgas(escala: Escala, quantidade = 6): FaixaFolga[] {
  const faixas: FaixaFolga[] = [];
  const base = hoje();
  let i = 0;
  // volta até o início da faixa atual, se hoje for folga
  while (!infoDoDia(escala, somarDias(base, i - 1)).trabalhando && i > -10) i--;
  while (faixas.length < quantidade && i < 400) {
    const info = infoDoDia(escala, somarDias(base, i));
    if (!info.trabalhando) {
      const inicio = somarDias(base, i);
      let dias = 0;
      while (!infoDoDia(escala, somarDias(base, i)).trabalhando) {
        dias++;
        i++;
      }
      faixas.push({
        inicio,
        fim: somarDias(inicio, dias - 1),
        dias,
        emDias: diffDias(inicio, base),
      });
    } else {
      i++;
    }
  }
  return faixas;
}

/** Dias até a próxima folga (0 se hoje já é folga). */
export function diasAteFolga(escala: Escala): number {
  const base = hoje();
  for (let i = 0; i < 400; i++) {
    if (!infoDoDia(escala, somarDias(base, i)).trabalhando) return i;
  }
  return 0;
}

/** Dias até voltar ao trabalho (0 se hoje já é trabalho). */
export function diasAteTrabalho(escala: Escala): number {
  const base = hoje();
  for (let i = 0; i < 400; i++) {
    if (infoDoDia(escala, somarDias(base, i)).trabalhando) return i;
  }
  return 0;
}

const fmtDia = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' });
const fmtCompleto = new Intl.DateTimeFormat('pt-BR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});
const fmtMes = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' });

export const formatarDia = (d: Date) => fmtDia.format(d).replace('.', '');
export const formatarCompleto = (d: Date) => fmtCompleto.format(d);
export const formatarMes = (d: Date) => fmtMes.format(d);

export function isoDe(data: Date): string {
  const m = String(data.getMonth() + 1).padStart(2, '0');
  const d = String(data.getDate()).padStart(2, '0');
  return `${data.getFullYear()}-${m}-${d}`;
}
