// Consulta ao Supabase com tempo limite DURO.
//
// Por que Promise.race e não só AbortController: o supabase-js aguarda
// auth.getSession() ANTES de disparar o fetch (fetchWithAuth). Se a sessão
// ou o refresh do token travar, a requisição nem nasce e o abort fica
// inerte — a promise nunca resolve e a tela fica "abrindo…" para sempre
// (foi o que travou o painel admin em 17/12/2026). O race garante que a
// UI sempre sai do loading, mesmo com a chamada pendurada por baixo.

export interface ErroBanco {
  message: string;
  code?: string;
  /** true quando a chamada estourou o tempo limite (rede lenta/travada). */
  timeout?: boolean;
}

export interface Resposta<T> {
  data: T | null;
  error: ErroBanco | null;
}

export async function consultar<T>(
  montar: (signal: AbortSignal) => PromiseLike<{ data: T | null; error: ErroBanco | null }>,
  ms: number,
  rotulo = 'consulta',
): Promise<Resposta<T>> {
  const controle = new AbortController();
  let relogio: ReturnType<typeof setTimeout> | undefined;
  const estourou = new Promise<Resposta<T>>((resolve) => {
    relogio = setTimeout(() => {
      console.warn(`[escala] ${rotulo}: tempo limite de ${ms}ms estourado, abortando`);
      controle.abort();
      resolve({ data: null, error: { message: 'tempo limite excedido', timeout: true } });
    }, ms);
  });
  const chamada = (async (): Promise<Resposta<T>> => {
    try {
      const { data, error } = await montar(controle.signal);
      if (controle.signal.aborted) {
        return { data: null, error: { message: 'tempo limite excedido', timeout: true } };
      }
      return { data, error };
    } catch (e) {
      if (controle.signal.aborted) {
        return { data: null, error: { message: 'tempo limite excedido', timeout: true } };
      }
      return { data: null, error: { message: e instanceof Error ? e.message : 'falha de conexão' } };
    }
  })();
  try {
    return await Promise.race([chamada, estourou]);
  } finally {
    clearTimeout(relogio);
  }
}

/** O erro é "função/tabela ainda não existe" (migração não rodada)? */
export function ehMigracaoFaltando(erro: ErroBanco | null): boolean {
  if (!erro || erro.timeout) return false;
  if (['PGRST202', 'PGRST205', '42883', '42P01'].includes(erro.code ?? '')) return true;
  return /could not find the (function|table)|does not exist|schema cache/i.test(erro.message);
}
