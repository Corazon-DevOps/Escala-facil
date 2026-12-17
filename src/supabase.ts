import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const configurado = Boolean(
  url && anonKey && !url.includes('SEU-PROJETO') && anonKey !== 'sua-chave-anon-public',
);

/** URL e chave pública, para chamadas REST diretas (ver consultar.ts). */
export const supabaseUrl = configurado ? (url as string).replace(/\/$/, '') : '';
export const supabaseAnonKey = configurado ? (anonKey as string) : '';

export const supabase: SupabaseClient | null = configurado
  ? createClient(url as string, anonKey as string, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        // Sem navigator.locks: a trava entre abas do supabase-js podia
        // segurar getSession/refresh indefinidamente (outra aba/PWA aberta
        // com a trava) e o painel admin ficava "abrindo…" para sempre,
        // mesmo com o banco respondendo em <1s (17/12/2026). O refresh
        // continua coordenado dentro da própria aba (single-flight).
        lock: (_nome, _timeout, fn) => fn(),
      },
    })
  : null;
