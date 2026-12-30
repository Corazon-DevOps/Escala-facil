// Saldo de banco de horas do colaborador (v20, junto da sidebar).
//
// O saldo mora no banco como extrato (banco_movimentacoes): lançamento
// manual das horas que a pessoa tem no sistema da empresa, consumo
// automático ao tirar/agendar banco (trigger na migração
// 20261219080000), estorno ao cancelar e ajuste ao atualizar o saldo.
// Aqui a gente só lê o resumo/extrato e chama a RPC de lançamento.
//
// Degradação graciosa: sem a migração, `disponivel` vira false e a
// sidebar mostra o aviso de ativação — nenhuma tela quebra.

import { supabase } from './supabase';
import { mostrarDesconectado, ehErroDeRede, mensagemAmigavel } from './offline';
import { consultar, ehMigracaoFaltando } from './consultar';
import type { Session } from '@supabase/supabase-js';

export const VERSAO_BANCO = 'sidebar-v23-folha-frente';

export type TipoMovimentacao = 'lancamento' | 'consumo' | 'ajuste' | 'estorno';

export interface MovimentacaoBanco {
  id: string;
  tipo: TipoMovimentacao;
  minutos: number;
  descricao: string;
  data_referencia: string | null;
  origem: 'usuario' | 'admin' | 'sistema';
  criado_por: string | null;
  criado_em: string;
}

export interface EstadoBanco {
  /** null = ainda não sabemos; false = migração faltando. */
  disponivel: boolean | null;
  saldoMinutos: number;
  minutosPorDia: number;
  totalMovimentacoes: number;
  movimentacoes: MovimentacaoBanco[];
}

const estado: EstadoBanco = {
  disponivel: null,
  saldoMinutos: 0,
  minutosPorDia: 440, // 7h20, padrão da migração
  totalMovimentacoes: 0,
  movimentacoes: [],
};

let usuarioId: string | null = null;
let buscando = false;
const ouvintes = new Set<() => void>();

export function estadoBanco(): EstadoBanco {
  return estado;
}

export function aoMudarBanco(fn: () => void): () => void {
  ouvintes.add(fn);
  return () => ouvintes.delete(fn);
}

function avisar() {
  ouvintes.forEach((fn) => { try { fn(); } catch { /* ouvinte quebrado não trava o resto */ } });
}

// ---------- formatação / leitura de horas ----------

/** 440 -> "7h 20min"; 1920 -> "32h"; -200 -> "−3h 20min"; 0 -> "0h". */
export function formatarMinutos(minutos: number): string {
  const sinal = minutos < 0 ? '−' : '';
  const abs = Math.abs(Math.round(minutos));
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  if (abs === 0) return '0h'; // nunca "0min"
  if (h === 0) return `${sinal}${m}min`;
  return m === 0 ? `${sinal}${h}h` : `${sinal}${h}h ${String(m).padStart(2, '0')}min`;
}

/** Com sinal explícito para o extrato: "+40h", "−7h 20min". */
export function formatarMinutosComSinal(minutos: number): string {
  return (minutos > 0 ? '+' : '') + formatarMinutos(minutos);
}

/**
 * Lê o que a pessoa digita: "40", "40h", "40h30", "40h 30min",
 * "40:30", "40,5" / "40.5" (decimal), "-3h20". Null se não entender.
 */
export function lerHoras(texto: string): number | null {
  const bruto = texto.trim().toLowerCase().replace(/\s+/g, '');
  if (!bruto) return null;
  const sinal = bruto.startsWith('-') || bruto.startsWith('−') ? -1 : 1;
  const corpo = bruto.replace(/^[-+−]/, '');
  let minutos: number | null = null;
  const comH = corpo.match(/^(\d+)h(?:(\d{1,2})(?:min)?)?$/);
  const comDoisPontos = corpo.match(/^(\d+):(\d{1,2})$/);
  const decimal = corpo.match(/^(\d+)[.,](\d+)$/);
  const soMin = corpo.match(/^(\d+)min$/);
  const inteiro = corpo.match(/^\d+$/);
  if (comH) {
    const m = Number(comH[2] ?? 0);
    if (m > 59) return null;
    minutos = Number(comH[1]) * 60 + m;
  } else if (comDoisPontos) {
    const m = Number(comDoisPontos[2]);
    if (m > 59) return null;
    minutos = Number(comDoisPontos[1]) * 60 + m;
  } else if (decimal) {
    minutos = Math.round(Number(`${decimal[1]}.${decimal[2]}`) * 60);
  } else if (soMin) {
    minutos = Number(soMin[1]);
  } else if (inteiro) {
    minutos = Number(corpo) * 60;
  }
  if (minutos === null || !Number.isFinite(minutos) || minutos > 600_000) return null;
  return sinal * minutos;
}

// ---------- dados ----------

export function iniciarBanco(session: Session) {
  if (usuarioId !== session.user.id) {
    usuarioId = session.user.id;
    estado.disponivel = null;
    estado.saldoMinutos = 0;
    estado.totalMovimentacoes = 0;
    estado.movimentacoes = [];
  }
  void carregarBanco();
}

export function pararBanco() {
  usuarioId = null;
  estado.disponivel = null;
  estado.saldoMinutos = 0;
  estado.totalMovimentacoes = 0;
  estado.movimentacoes = [];
  avisar();
}

export async function carregarBanco(): Promise<EstadoBanco> {
  if (!supabase || !usuarioId || buscando) return estado;
  buscando = true;
  try {
    const [resumo, extrato] = await Promise.all([
      consultar<{ saldo_minutos: number; minutos_por_dia: number; movimentacoes: number }>(
        (signal) => supabase!.rpc('meu_banco_resumo').retry(false).abortSignal(signal),
        8_000,
        'banco: resumo',
      ),
      consultar<MovimentacaoBanco[]>(
        (signal) => supabase!
          .from('banco_movimentacoes')
          .select('id, tipo, minutos, descricao, data_referencia, origem, criado_por, criado_em')
          .eq('user_id', usuarioId as string)
          .order('criado_em', { ascending: false })
          .limit(100)
          .retry(false)
          .abortSignal(signal),
        8_000,
        'banco: extrato',
      ),
    ]);
    const erro = resumo.error ?? extrato.error;
    if (erro) {
      if (ehMigracaoFaltando(erro)) {
        estado.disponivel = false;
        avisar();
      }
      // Outro erro (rede/timeout): mantém o estado e tenta na próxima abertura.
      return estado;
    }
    estado.disponivel = true;
    estado.saldoMinutos = Number(resumo.data?.saldo_minutos ?? 0);
    estado.minutosPorDia = Number(resumo.data?.minutos_por_dia ?? 440) || 440;
    estado.totalMovimentacoes = Number(resumo.data?.movimentacoes ?? 0);
    estado.movimentacoes = (extrato.data ?? []).map((m) => ({
      ...m,
      minutos: Number(m.minutos ?? 0),
    }));
    avisar();
    return estado;
  } finally {
    buscando = false;
  }
}

/**
 * Adiciona horas ou atualiza o saldo para o valor certo.
 * Retorna mensagem de erro, ou null se deu certo.
 */
export async function lancarBanco(
  modo: 'adicionar' | 'atualizar',
  minutos: number,
  descricao = '',
): Promise<string | null> {
  if (!supabase || !usuarioId) return 'Entre de novo para lançar as horas.';
  if (estado.disponivel === false) {
    return 'O saldo de banco de horas ainda está sendo ativado. Tente de novo mais tarde.';
  }
  const { data, error } = await consultar<{ saldo_minutos: number; delta_minutos: number }>(
    (signal) => supabase!
      .rpc('banco_lancar', {
        p_modo: modo,
        p_minutos: minutos,
        p_descricao: descricao.trim() || null,
      })
      .retry(false)
      .abortSignal(signal),
    10_000,
    'banco: lançar',
  );
  if (error) {
    if (ehMigracaoFaltando(error)) {
      estado.disponivel = false;
      avisar();
      return 'O saldo de banco de horas ainda está sendo ativado. Tente de novo mais tarde.';
    }
    if (ehErroDeRede(error)) mostrarDesconectado();
    return mensagemAmigavel(error, 'Não consegui lançar as horas agora. Tente de novo.');
  }
  if (data) estado.saldoMinutos = Number(data.saldo_minutos ?? estado.saldoMinutos);
  avisar();
  void carregarBanco(); // extrato fresco logo atrás
  return null;
}
