-- Migração: contagem regressiva da folga (v24)
-- Cole no Supabase: SQL Editor > New query > Run. Idempotente.
-- Pré-requisitos: 20261218060000_gestao_turmas.sql (turmas) e
-- 20261218070000_notificacoes.sql (sininho) já rodadas — se alguma
-- faltar, esta migração cria só o que dá e o app segue funcionando
-- com a reserva no aparelho.
--
-- O que ela faz (SÓ adições):
-- 1) notificacoes passa a aceitar o tipo 'folga_chegou' (o item
--    "🌴 Sua folga chegou!" do sininho), uma vez por bloco de folga.
-- 2) RPC registrar_folga_chegou(corpo, data do bloco): o próprio
--    colaborador grava o aviso dele quando o app detecta a virada.
-- 3) RPC definir_minha_turma('A'|'B'|'C'): quem ainda não tem turma
--    escolhe o próprio turno no cartão da contagem (entra no mapa de
--    cobertura). Quem já tem turma (inclusive Adm) não é alterado por
--    aqui — turma definida pela gestão continua mandando.
--
-- Segurança: RPCs security definer que só mexem no próprio usuário
-- (auth.uid()). Ninguém grava notificação ou turma de outra pessoa.

-- --------------------------------------- tipo novo no sininho
do $$
begin
  if to_regclass('public.notificacoes') is not null then
    alter table public.notificacoes
      drop constraint if exists notificacoes_tipo_check;
    alter table public.notificacoes
      add constraint notificacoes_tipo_check
      check (tipo in ('banco_agendado', 'banco_cancelado', 'folga_chegou'));
  end if;
end $$;

-- Uma comemoração por bloco de folga (data_evento = início do bloco).
do $$
begin
  if to_regclass('public.notificacoes') is not null then
    create unique index if not exists notificacoes_folga_unica_idx
      on public.notificacoes (user_id, data_evento)
      where tipo = 'folga_chegou';
  end if;
end $$;

-- --------------------------------------- registrar a virada
create or replace function public.registrar_folga_chegou(p_corpo text, p_data_evento date)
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
    'folga_chegou',
    '🌴 Sua folga chegou!',
    left(coalesce(nullif(trim(p_corpo), ''), 'Sua folga chegou, vamos curtir!! 🌴'), 300),
    p_data_evento
  )
  on conflict (user_id, data_evento) where tipo = 'folga_chegou' do nothing;
end;
$$;

-- --------------------------------------- escolher o próprio turno
-- Só para quem ainda NÃO tem turma. Se a gestão já definiu (A/B/C/Adm),
-- devolve a turma atual sem alterar nada.
create or replace function public.definir_minha_turma(p_turma text)
returns text
language plpgsql
security definer
set search_path = public
set statement_timeout = '8s'
as $$
declare
  v_turma text := upper(trim(coalesce(p_turma, '')));
  v_atual text;
begin
  if auth.uid() is null then
    raise exception 'acesso negado' using errcode = '42501';
  end if;
  if v_turma not in ('A', 'B', 'C') then
    raise exception 'turma inválida' using errcode = '22023';
  end if;
  select turma into v_atual
    from public.colaborador_turmas
   where user_id = auth.uid();
  if v_atual is not null then
    return v_atual;
  end if;
  insert into public.colaborador_turmas (user_id, turma, atualizado_por)
  values (auth.uid(), v_turma, 'o próprio colaborador (contagem da folga)')
  on conflict (user_id) do nothing;
  select turma into v_atual
    from public.colaborador_turmas
   where user_id = auth.uid();
  return v_atual;
end;
$$;

revoke execute on function public.registrar_folga_chegou(text, date) from public, anon;
revoke execute on function public.definir_minha_turma(text)          from public, anon;
grant execute on function public.registrar_folga_chegou(text, date)  to authenticated;
grant execute on function public.definir_minha_turma(text)           to authenticated;
