-- Migração: feriados no calendário + limpar caixa (v26)
-- Cole no Supabase: SQL Editor > New query > Run. Idempotente.
-- Pré-requisito: 20261218070000_notificacoes.sql (sininho) já rodada.
-- Sem esta migração o app segue funcionando: o aviso de feriado e a
-- limpeza da caixa valem neste aparelho; com ela, gravam no banco.
--
-- O que ela faz (SÓ adições):
-- 1) notificacoes passa a aceitar o tipo 'feriado_semana' (aviso
--    "📅 Feriado esta semana", uma vez por feriado).
-- 2) RPC registrar_feriado_semana(titulo, corpo, data): o próprio
--    colaborador grava o aviso dele quando o app detecta feriado na
--    semana.
-- 3) RPC limpar_minhas_notificacoes(): apaga TODAS as notificações do
--    próprio usuário (botão "Limpar caixa" do sininho). Não toca em
--    escala, marcações nem saldo.
--
-- Segurança: RPCs security definer que só mexem no próprio usuário
-- (auth.uid()). Ninguém grava ou apaga notificação de outra pessoa.

-- --------------------------------------- tipo novo no sininho
do $$
begin
  if to_regclass('public.notificacoes') is not null then
    alter table public.notificacoes
      drop constraint if exists notificacoes_tipo_check;
    alter table public.notificacoes
      add constraint notificacoes_tipo_check
      check (tipo in ('banco_agendado', 'banco_cancelado', 'folga_chegou', 'feriado_semana'));
  end if;
end $$;

-- Um aviso por feriado (data_evento = data do feriado).
do $$
begin
  if to_regclass('public.notificacoes') is not null then
    create unique index if not exists notificacoes_feriado_unica_idx
      on public.notificacoes (user_id, data_evento)
      where tipo = 'feriado_semana';
  end if;
end $$;

-- --------------------------------------- registrar o aviso da semana
create or replace function public.registrar_feriado_semana(
  p_titulo text, p_corpo text, p_data_evento date
)
returns void
language plpgsql
security definer
set search_path = public
set statement_timeout = '8s'
as $$
begin
  if auth.uid() is null or p_data_evento is null then
    return;
  end if;
  insert into public.notificacoes (user_id, tipo, titulo, corpo, data_evento)
  values (
    auth.uid(),
    'feriado_semana',
    left(coalesce(nullif(trim(p_titulo), ''), '📅 Feriado esta semana'), 160),
    left(coalesce(trim(p_corpo), ''), 400),
    p_data_evento
  )
  on conflict (user_id, data_evento) where tipo = 'feriado_semana' do nothing;
end;
$$;

-- --------------------------------------- limpar a própria caixa
create or replace function public.limpar_minhas_notificacoes()
returns integer
language plpgsql
security definer
set search_path = public
set statement_timeout = '8s'
as $$
declare
  v_apagadas integer;
begin
  if auth.uid() is null then
    raise exception 'acesso negado' using errcode = '42501';
  end if;
  delete from public.notificacoes where user_id = auth.uid();
  get diagnostics v_apagadas = row_count;
  return v_apagadas;
end;
$$;

revoke execute on function public.registrar_feriado_semana(text, text, date) from public, anon;
revoke execute on function public.limpar_minhas_notificacoes()               from public, anon;
grant execute on function public.registrar_feriado_semana(text, text, date)  to authenticated;
grant execute on function public.limpar_minhas_notificacoes()                to authenticated;
