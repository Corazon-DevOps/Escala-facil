-- Migração: gestão por turmas + admins pelo painel + banco agendado
-- Cole no Supabase: SQL Editor > New query > Run. Idempotente.
-- Pré-requisito: 20261217020000_admin_e_monetizacao.sql já rodada
-- (cria public.admins e public.eh_admin()).
--
-- O que ela faz (SÓ adições — nada existente muda de comportamento):
-- 1) public.colaborador_turmas: turma (A/B/C/ADM) de cada colaborador,
--    em tabela separada para não tocar em public.escalas nem no
--    onboarding de quem ainda não montou a escala.
-- 2) public.cobertura_minima: mínimo de pessoas trabalhando por turma.
-- 3) marcacoes.origem ('usuario' | 'admin') + criado_por: o banco de
--    horas agendado pela gestão entra como marcação comum e aparece no
--    calendário do colaborador sem mudar a tela dele.
-- 4) RPCs só-admin para gerir admins, turmas, cobertura e banco agendado.
-- 5) admin_colaboradores ganha as colunas turma e eh_admin.
--
-- Segurança: tabelas novas com RLS ligado e NENHUMA policy (igual a
-- public.admins). Só as funções security definer abaixo enxergam, e
-- todas conferem eh_admin() antes de ler ou escrever qualquer coisa.
-- Usuário comum continua vendo só a própria escala/marcações.

-- ---------------------------------------------------------------- turmas
create table if not exists public.colaborador_turmas (
  user_id        uuid primary key references auth.users (id) on delete cascade,
  turma          text not null check (turma in ('A', 'B', 'C', 'ADM')),
  atualizado_por text,
  updated_at     timestamptz not null default now()
);

alter table public.colaborador_turmas enable row level security;
-- Sem policies de propósito: acesso direto pelo app é negado para todos.

-- ------------------------------------------------------- cobertura mínima
create table if not exists public.cobertura_minima (
  turma      text primary key check (turma in ('A', 'B', 'C', 'ADM')),
  minimo     int not null default 0 check (minimo >= 0),
  updated_at timestamptz not null default now()
);

alter table public.cobertura_minima enable row level security;
-- Sem policies de propósito.

-- ------------------------------------------- origem das marcações (banco)
alter table public.marcacoes
  add column if not exists origem text not null default 'usuario';
alter table public.marcacoes
  add column if not exists criado_por text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'marcacoes_origem_check'
  ) then
    alter table public.marcacoes
      add constraint marcacoes_origem_check
      check (origem in ('usuario', 'admin'));
  end if;
end $$;

-- ------------------------------------------------------------- admins CRUD
create or replace function public.admin_listar_admins()
returns table (email text, criado_em timestamptz, eh_voce boolean)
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
  select a.email,
         a.created_at,
         lower(a.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  from public.admins a
  order by a.created_at asc;
end;
$$;

create or replace function public.admin_definir_admin(p_email text, p_ativo boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
set statement_timeout = '8s'
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_eu    text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  if not public.eh_admin() then
    raise exception 'acesso negado' using errcode = '42501';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'e-mail inválido' using errcode = '22023';
  end if;
  if p_ativo then
    insert into public.admins (email) values (v_email)
    on conflict (email) do nothing;
  else
    if v_email = v_eu then
      raise exception 'você não pode remover o próprio acesso de admin'
        using errcode = '42501';
    end if;
    delete from public.admins a where lower(a.email) = v_email;
  end if;
  return jsonb_build_object('email', v_email, 'ativo', p_ativo);
end;
$$;

-- -------------------------------------------------------------- turmas CRUD
-- p_turma null (ou '') limpa a turma do colaborador.
create or replace function public.admin_definir_turma(p_user_id uuid, p_turma text)
returns jsonb
language plpgsql
security definer
set search_path = public
set statement_timeout = '8s'
as $$
declare
  v_turma text := nullif(upper(trim(coalesce(p_turma, ''))), '');
begin
  if not public.eh_admin() then
    raise exception 'acesso negado' using errcode = '42501';
  end if;
  if v_turma is not null and v_turma not in ('A', 'B', 'C', 'ADM') then
    raise exception 'turma inválida (use A, B, C ou ADM)' using errcode = '22023';
  end if;
  if not exists (select 1 from auth.users u where u.id = p_user_id) then
    raise exception 'colaborador não encontrado' using errcode = '22023';
  end if;
  if v_turma is null then
    delete from public.colaborador_turmas t where t.user_id = p_user_id;
  else
    insert into public.colaborador_turmas (user_id, turma, atualizado_por, updated_at)
    values (p_user_id, v_turma, auth.jwt() ->> 'email', now())
    on conflict (user_id) do update
      set turma = excluded.turma,
          atualizado_por = excluded.atualizado_por,
          updated_at = now();
  end if;
  return jsonb_build_object('user_id', p_user_id, 'turma', v_turma);
end;
$$;

create or replace function public.admin_definir_cobertura(p_turma text, p_minimo int)
returns jsonb
language plpgsql
security definer
set search_path = public
set statement_timeout = '8s'
as $$
declare
  v_turma text := upper(trim(coalesce(p_turma, '')));
begin
  if not public.eh_admin() then
    raise exception 'acesso negado' using errcode = '42501';
  end if;
  if v_turma not in ('A', 'B', 'C', 'ADM') then
    raise exception 'turma inválida (use A, B, C ou ADM)' using errcode = '22023';
  end if;
  if p_minimo is null or p_minimo < 0 or p_minimo > 200 then
    raise exception 'mínimo inválido' using errcode = '22023';
  end if;
  insert into public.cobertura_minima (turma, minimo, updated_at)
  values (v_turma, p_minimo, now())
  on conflict (turma) do update
    set minimo = excluded.minimo, updated_at = now();
  return jsonb_build_object('turma', v_turma, 'minimo', p_minimo);
end;
$$;

-- ------------------------------------------------ banco agendado pela gestão
create or replace function public.admin_agendar_banco(
  p_user_id uuid,
  p_data date,
  p_titulo text default null,
  p_observacao text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
set statement_timeout = '8s'
as $$
declare
  v_id uuid;
begin
  if not public.eh_admin() then
    raise exception 'acesso negado' using errcode = '42501';
  end if;
  if p_data is null then
    raise exception 'data obrigatória' using errcode = '22023';
  end if;
  if not exists (select 1 from auth.users u where u.id = p_user_id) then
    raise exception 'colaborador não encontrado' using errcode = '22023';
  end if;
  -- Não duplica: já existe banco agendado pela gestão nesse dia?
  select m.id into v_id
  from public.marcacoes m
  where m.user_id = p_user_id
    and m.data = p_data
    and m.tipo = 'banco_horas'
    and m.origem = 'admin'
  limit 1;
  if v_id is not null then
    return jsonb_build_object('id', v_id, 'ja_existia', true);
  end if;
  insert into public.marcacoes (user_id, data, tipo, titulo, observacao, origem, criado_por)
  values (
    p_user_id,
    p_data,
    'banco_horas',
    coalesce(nullif(trim(p_titulo), ''), 'Banco de horas (agendado pela gestão)'),
    coalesce(trim(p_observacao), ''),
    'admin',
    auth.jwt() ->> 'email'
  )
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'ja_existia', false);
end;
$$;

create or replace function public.admin_remover_banco(p_marcacao_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
set statement_timeout = '8s'
as $$
declare
  v_apagadas int;
begin
  if not public.eh_admin() then
    raise exception 'acesso negado' using errcode = '42501';
  end if;
  -- Só remove o que a gestão agendou; marcação do próprio colaborador
  -- nunca é apagada por aqui.
  delete from public.marcacoes m
  where m.id = p_marcacao_id and m.origem = 'admin';
  get diagnostics v_apagadas = row_count;
  return jsonb_build_object('removido', v_apagadas > 0);
end;
$$;

create or replace function public.admin_bancos_agendados(p_inicio date, p_fim date)
returns table (
  id uuid,
  user_id uuid,
  data date,
  titulo text,
  observacao text,
  criado_por text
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
  select m.id, m.user_id, m.data, m.titulo, m.observacao, m.criado_por
  from public.marcacoes m
  where m.origem = 'admin'
    and m.tipo = 'banco_horas'
    and m.data >= p_inicio
    and m.data <= p_fim
  order by m.data asc;
end;
$$;

create or replace function public.admin_cobertura()
returns table (turma text, minimo int)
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
  select c.turma, c.minimo from public.cobertura_minima c order by c.turma;
end;
$$;

-- --------------------------- colaboradores com turma e selo de admin
-- CREATE OR REPLACE não muda o tipo de retorno; por isso o DROP antes.
-- admin_painel chama esta função pelo nome, então segue funcionando.
drop function if exists public.admin_colaboradores();

create function public.admin_colaboradores()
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
  eventos              bigint,
  turma                text,
  eh_admin             boolean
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
    coalesce(m.eventos, 0),
    t.turma,
    exists (
      select 1 from public.admins a
      where lower(a.email) = lower(u.email::text)
    )
  from auth.users u
  left join public.escalas e on e.user_id = u.id
  left join public.colaborador_turmas t on t.user_id = u.id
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

-- ------------------------------------------------------------ permissões
revoke execute on function public.admin_listar_admins()                 from public, anon;
revoke execute on function public.admin_definir_admin(text, boolean)    from public, anon;
revoke execute on function public.admin_definir_turma(uuid, text)       from public, anon;
revoke execute on function public.admin_definir_cobertura(text, int)    from public, anon;
revoke execute on function public.admin_agendar_banco(uuid, date, text, text) from public, anon;
revoke execute on function public.admin_remover_banco(uuid)             from public, anon;
revoke execute on function public.admin_bancos_agendados(date, date)    from public, anon;
revoke execute on function public.admin_cobertura()                     from public, anon;
revoke execute on function public.admin_colaboradores()                 from public, anon;

grant execute on function public.admin_listar_admins()                 to authenticated;
grant execute on function public.admin_definir_admin(text, boolean)    to authenticated;
grant execute on function public.admin_definir_turma(uuid, text)       to authenticated;
grant execute on function public.admin_definir_cobertura(text, int)    to authenticated;
grant execute on function public.admin_agendar_banco(uuid, date, text, text) to authenticated;
grant execute on function public.admin_remover_banco(uuid)             to authenticated;
grant execute on function public.admin_bancos_agendados(date, date)    to authenticated;
grant execute on function public.admin_cobertura()                     to authenticated;
grant execute on function public.admin_colaboradores()                 to authenticated;
