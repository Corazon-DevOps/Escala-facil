// Verificação leve de admin (v46): separada do painel (admin.ts)
// para o painel pesado só baixar quando o admin abre a área dele.
// O acesso de verdade é decidido no banco: as RPCs admin_* só
// retornam dados se o e-mail do JWT estiver em public.admins.
import { supabase, supabaseUrl, supabaseAnonKey } from './supabase';
import { restPainel, tokenSalvo } from './consultar';
import type { Session } from '@supabase/supabase-js';

const CONFIG_REST = { baseUrl: supabaseUrl, anonKey: supabaseAnonKey };

/** E-mails que enxergam o link "Admin" mesmo antes da migração rodar. */
const EMAILS_ADMIN = ['eclesia082@gmail.com'];

export function emailEhAdmin(email: string | undefined): boolean {
  return !!email && EMAILS_ADMIN.includes(email.trim().toLowerCase());
}

/** Pergunta ao banco (RPC eh_admin) via proxy same-origin (fallback direto), sem getSession. */
export async function verificarAdmin(session: Session, estrito = false): Promise<boolean> {
  if (!supabase || (estrito && !session.access_token)) return false;
  const { data, error } = await restPainel<boolean>(
    CONFIG_REST, 'rpc/eh_admin', session.access_token || tokenSalvo(), 5_000,
    'admin: verificarAdmin', {},
  );
  if (!error && typeof data === 'boolean') return data;
  return !estrito && emailEhAdmin(session.user.email);
}

