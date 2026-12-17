-- Migração: painel admin otimizado + teto de tempo nas funções admin
-- Cole no Supabase: SQL Editor > New query > Run. Idempotente.
-- Pré-requisito: 20261217020000_admin_e_monetizacao.sql já rodada
-- (cria public.admins, planos, espacos_anuncio e as funções base).
-- Não apaga nem altera nenhum dado; só substitui funções.
--
-- Por quê (retesto logado da v9, 17/12/2026): admin_resumo respondeu,
-- mas admin_colaboradores pendurou até o prazo de 20s do painel. Cada
-- abertura pendurava numa consulta autenticada diferente — suspeita de
-- conexões zumbis de tentativas abortadas no pool e de consultas sem
-- statement_timeout segurando a conexão indefinidamente. Correções:
-- 1) statement_timeout de 8s em TODAS as funções admin: nenhuma
--    consulta segura conexão para sempre; estourando, o Postgres
--    cancela e devolve erro (57014) em vez de pendurar.
-- 2) admin_colaboradores otimizada: contagens de marcações vêm de
--    subquery agregada por user_id (índice marcacoes_user_data_idx),
--    sem GROUP BY em raw_user_meta_data nem join linha a linha.
-- 3) admin_painel: RPC única (resumo + colaboradores + planos +
--    anúncios num JSON só, uma conexão só). O painel tenta ela
--    primeiro; se falhar, renderiza progressivo a partir do resumo.

-- ------------------------------------------ colaboradores (otimizada)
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

-- ------------------------------------------ painel único (uma conexão)
create or replace function public.admin_painel()
returns jsonb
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

  return jsonb_build_object(
    'resumo', public.admin_resumo(),
    'colaboradores', coalesce((
      select jsonb_agg(to_jsonb(c) order by c.criado_em desc)
      from public.admin_colaboradores() c
    ), '[]'::jsonb),
    'planos', coalesce((
      select jsonb_agg(to_jsonb(p) order by p.preco_centavos asc)
      from (
        select id, nome, descricao, preco_centavos, moeda, ativo
        from public.planos
      ) p
    ), '[]'::jsonb),
    'anuncios', coalesce((
      select jsonb_agg(to_jsonb(a) order by a.id asc)
      from (
        select id, nome, rede, ativo
        from public.espacos_anuncio
      ) a
    ), '[]'::jsonb)
  );
end;
$$;

-- ------------------------------ teto de tempo nas funções que já existem
-- ALTER FUNCTION ... SET vale para as próximas chamadas, sem recriar.
alter function public.eh_admin()            set statement_timeout = '8s';
alter function public.admin_resumo()        set statement_timeout = '8s';
alter function public.admin_colaboradores() set statement_timeout = '8s';
alter function public.admin_painel()        set statement_timeout = '8s';

-- ------------------------------------------------------------ permissões
revoke execute on function public.admin_colaboradores() from public, anon;
revoke execute on function public.admin_painel()        from public, anon;
grant  execute on function public.admin_colaboradores() to authenticated;
grant  execute on function public.admin_painel()        to authenticated;
