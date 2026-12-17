-- Migração: corrige ambiguidade em admin_colaboradores (erro 42702)
-- Cole no Supabase: SQL Editor > New query > Run. Idempotente.
-- Não apaga nem altera nenhum dado; só substitui a função.
--
-- Erro exato (17/12/2026): HTTP 400, código 42702,
--   column reference "user_id" is ambiguous
-- Causa: a função declara RETURNS TABLE (user_id uuid, ...), e no
-- PL/pgSQL os parâmetros de saída viram variáveis. A subquery agregada
-- de marcações referenciava user_id/tipo SEM qualificação, então o
-- Postgres não sabia se era a coluna de public.marcacoes ou a variável
-- de saída. Correção: alias em todas as tabelas/subqueries e TODAS as
-- colunas qualificadas (mc.user_id, mc.tipo, u.*, e.*, m.*), com o
-- apelido da subquery renomeado para usuario_id para não colidir.
-- admin_painel não embute a query (chama admin_colaboradores()), então
-- não precisa ser recriada; só reafirmamos o statement_timeout dela.

create or replace function public.admin_colaboradores()
returns table (
  user_id              uuid,
  nome                 text,
  email                text,
  criado_em            timestamptz,
  ultimo_acesso        timestamptz,
  email_confirmado     boolean,
  modelo               text,
  etapa                int,
  data_inicio          date,
  escala_criada_em     timestamptz,
  escala_atualizada_em timestamptz,
  total_marcacoes      bigint,
  banco_horas          bigint,
  eventos              bigint
)
language plpgsql
stable
security definer
set search_path = public
set statement_timeout = '8s'
as $$
begin
  if not public.eh_admin() then
    raise exception 'acesso negado' using errcode = '42501';
  end if;

  return query
  select
    u.id,
    coalesce(
      nullif(trim(u.raw_user_meta_data ->> 'nome'), ''),
      e.nome,
      split_part(u.email, '@', 1)
    ),
    u.email::text,
    u.created_at,
    u.last_sign_in_at,
    (u.email_confirmed_at is not null),
    e.modelo,
    e.etapa,
    e.data_inicio,
    e.created_at,
    e.updated_at,
    coalesce(m.total, 0),
    coalesce(m.banco_horas, 0),
    coalesce(m.eventos, 0)
  from auth.users u
  left join public.escalas e on e.user_id = u.id
  left join (
    select
      mc.user_id                                        as usuario_id,
      count(*)                                          as total,
      count(*) filter (where mc.tipo = 'banco_horas')   as banco_horas,
      count(*) filter (where mc.tipo = 'evento')        as eventos
    from public.marcacoes mc
    group by mc.user_id
  ) m on m.usuario_id = u.id
  order by u.created_at desc;
end;
$$;

alter function public.admin_colaboradores() set statement_timeout = '8s';
alter function public.admin_painel()        set statement_timeout = '8s';

revoke execute on function public.admin_colaboradores() from public, anon;
grant  execute on function public.admin_colaboradores() to authenticated;
