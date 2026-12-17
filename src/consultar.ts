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

// ---------- REST direto (sem passar pelo auth do supabase-js) ----------
//
// O painel admin NÃO usa supabase.rpc()/from(): essas chamadas aguardam
// auth.getSession() (e um eventual refresh lento do Auth — o /auth/v1/health
// levou 14,86s em 17/12/2026) antes de disparar o fetch. Aqui o token já
// conhecido (sessão em memória) vai direto no header e o fetch nasce na
// hora, com timeout duro. Banco e RPCs respondem em <1s; quem travava era
// o cliente.

export interface ConfigRest {
  baseUrl: string;
  anonKey: string;
}

/** Token salvo pelo supabase-js no localStorage (reserva, sem getSession). */
export function tokenSalvo(): string | null {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const chave = localStorage.key(i);
      if (!chave || !/^sb-.*-auth-token$/.test(chave)) continue;
      const bruto = localStorage.getItem(chave);
      if (!bruto) continue;
      const parsed = JSON.parse(bruto) as { access_token?: string; currentSession?: { access_token?: string } };
      const token = parsed.access_token ?? parsed.currentSession?.access_token;
      if (token) return token;
    }
  } catch { /* localStorage indisponível/JSON quebrado: segue sem token */ }
  return null;
}

/**
 * GET/POST direto ao PostgREST com timeout duro.
 * `caminho` é relativo a /rest/v1/ (ex.: "rpc/eh_admin", "planos?select=id").
 */
export async function restDireto<T>(
  config: ConfigRest,
  caminho: string,
  token: string | null,
  ms: number,
  rotulo = 'rest',
  corpo?: unknown,
): Promise<Resposta<T> & { status?: number }> {
  const controle = new AbortController();
  let relogio: ReturnType<typeof setTimeout> | undefined;
  const estourou = new Promise<Resposta<T> & { status?: number }>((resolve) => {
    relogio = setTimeout(() => {
      console.warn(`[escala] ${rotulo}: tempo limite de ${ms}ms estourado, abortando`);
      controle.abort();
      resolve({ data: null, error: { message: 'tempo limite excedido', timeout: true } });
    }, ms);
  });
  const chamada = (async (): Promise<Resposta<T> & { status?: number }> => {
    try {
      const resp = await fetch(`${config.baseUrl}/rest/v1/${caminho}`, {
        method: corpo === undefined ? 'GET' : 'POST',
        headers: {
          apikey: config.anonKey,
          Authorization: `Bearer ${token || config.anonKey}`,
          ...(corpo === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: corpo === undefined ? undefined : JSON.stringify(corpo),
        signal: controle.signal,
      });
      const texto = await resp.text();
      let dados: unknown = null;
      try { dados = texto ? JSON.parse(texto) : null; } catch { dados = texto; }
      if (!resp.ok) {
        const e = (dados ?? {}) as { message?: string; code?: string; hint?: string };
        return {
          data: null,
          status: resp.status,
          error: { message: e.message ?? `HTTP ${resp.status}`, code: e.code },
        };
      }
      return { data: dados as T, error: null, status: resp.status };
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
