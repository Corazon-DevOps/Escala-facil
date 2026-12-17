-- Migração de SUBSTITUIÇÃO: área do admin + monetização (versão refeita)
-- Cole no Supabase: SQL Editor > New query > Run.
--
-- Para que serve: substitui as funções e policies da migração
-- 20261217020000_admin_e_monetizacao.sql por versões novas, caso a
-- anterior tenha ficado pela metade ou desatualizada.
--
-- O QUE ELA PRESERVA (nada é apagado):
-- * Todos os usuários cadastrados (auth.users não é tocada).
-- * Todas as escalas (public.escalas não é tocada).
-- * Todas as marcações de banco de horas/eventos (public.marcacoes
--   não é tocada).
-- * Admins, planos, assinaturas e espaços de anúncio já existentes:
--   tabelas usam CREATE TABLE IF NOT EXISTS e as sementes usam
--   INSERT ... ON CONFLICT DO NOTHING.
-- NÃO há DROP TABLE, TRUNCATE nem DELETE neste arquivo.
--
-- O que ela substitui: apenas as funções eh_admin(),
-- admin_colaboradores() e admin_resumo() e as policies de
-- planos/assinaturas/espacos_anuncio (DROP ... IF EXISTS + recriar).
-- As policies caem primeiro porque dependem de eh_admin().

-- ------------------------------------------------- 1) derruba as policies
-- (dependem de eh_admin(); recriadas no passo 5, iguais às anteriores)
drop policy if exists "planos: ler ativos"        on public.planos;
drop policy if exists "planos: admin gere"        on public.planos;
drop policy if exists "assinaturas: ler a própria" on public.assinaturas;
drop policy if exists "assinaturas: admin gere"    on public.assinaturas;
drop policy if exists "anuncios: admin gere"       on public.espacos_anuncio;

-- -------------------------------------------------- 2) derruba as funções
-- Assinaturas exatas: as três não recebem argumentos.
drop function if exists public.admin_colaboradores();
drop function if exists public.admin_resumo();
drop function if exists public.eh_admin();

-- ------------------------------------------- 3) tabelas (só se não existirem)
create table if not exists public.admins (
  email      text primary key,
  created_at timestamptz not null default now()
);

alter table public.admins enable row level security;
-- Sem policies de propósito: acesso direto pelo app é negado para todos.

insert into public.admins (email)
values ('eclesia082@gmail.com')
on conflict (email) do nothing;

create table if not exists public.planos (
  id             text primary key,               -- 'gratuito', 'premium', ...
  nome           text not null,
  descricao      text not null default '',
  preco_centavos int  not null default 0,        -- 0 = grátis
  moeda          text not null default 'BRL',
  ativo          boolean not null default false, -- aparece para o usuário?
  created_at     timestamptz not null default now()
);

create table if not exists public.assinaturas (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  plano_id   text not null references public.planos (id),
  status     text not null default 'ativa'
             check (status in ('ativa', 'cancelada', 'expirada', 'pendente')),
  inicio     timestamptz not null default now(),
  fim        timestamptz,                        -- null = sem vencimento definido
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists assinaturas_user_idx on public.assinaturas (user_id);

create table if not exists public.espacos_anuncio (
  id         text primary key,                   -- 'banner_calendario', ...
  nome       text not null,
  rede       text not null default '',           -- ex.: 'adsense' (futuro)
  slot_id    text not null default '',           -- id do bloco na rede (futuro)
  ativo      boolean not null default false,     -- desligado até decidir ligar
  created_at timestamptz not null default now()
);

alter table public.planos          enable row level security;
alter table public.assinaturas     enable row level security;
alter table public.espacos_anuncio enable row level security;

-- ---------------------------------------------------- 4) recria as funções
-- Quem está chamando é admin? (lê o e-mail do JWT)
create or replace function public.eh_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.admins a
    where lower(a.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

-- Lista de colaboradores: nome/e-mail/cadastro/último acesso vêm de
-- auth.users (não legível pelo client); escala e marcações das públicas.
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
    count(m.id),
    count(m.id) filter (where m.tipo = 'banco_horas'),
    count(m.id) filter (where m.tipo = 'evento')
  from auth.users u
  left join public.escalas e   on e.user_id = u.id
  left join public.marcacoes m on m.user_id = u.id
  group by u.id, u.email, u.created_at, u.last_sign_in_at,
           u.email_confirmed_at, u.raw_user_meta_data,
           e.nome, e.modelo, e.etapa, e.data_inicio, e.created_at, e.updated_at
  order by u.created_at desc;
end;
$$;

-- Resumo/gráficos: totais e séries prontos para o painel, num JSON só.
create or replace function public.admin_resumo()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  resultado jsonb;
begin
  if not public.eh_admin() then
    raise exception 'acesso negado' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'total_usuarios',    (select count(*) from auth.users),
    'novos_7d',          (select count(*) from auth.users where created_at >= now() - interval '7 days'),
    'novos_30d',         (select count(*) from auth.users where created_at >= now() - interval '30 days'),
    'ativos_7d',         (select count(*) from auth.users where last_sign_in_at >= now() - interval '7 days'),
    'com_escala',        (select count(*) from public.escalas),
    'sem_escala',        (select count(*) from auth.users u
                            where not exists (select 1 from public.escalas e where e.user_id = u.id)),
    'total_marcacoes',   (select count(*) from public.marcacoes),
    'cadastros_por_dia', coalesce((
      select jsonb_agg(jsonb_build_object('dia', d.dia, 'total', coalesce(c.total, 0)) order by d.dia)
      from generate_series(
             (current_date - interval '29 days')::date, current_date, interval '1 day'
           ) as d(dia)
      left join (
        select created_at::date as dia, count(*) as total
        from auth.users
        where created_at >= current_date - interval '29 days'
        group by 1
      ) c on c.dia = d.dia::date
    ), '[]'::jsonb),
    'cadastros_por_semana', coalesce((
      select jsonb_agg(jsonb_build_object('semana', s.semana, 'total', coalesce(c.total, 0)) order by s.semana)
      from generate_series(
             date_trunc('week', current_date - interval '11 weeks'),
             date_trunc('week', current_date),
             interval '1 week'
           ) as s(semana)
      left join (
        select date_trunc('week', created_at) as semana, count(*) as total
        from auth.users
        where created_at >= date_trunc('week', current_date - interval '11 weeks')
        group by 1
      ) c on c.semana = s.semana
    ), '[]'::jsonb),
    'modelos', coalesce((
      select jsonb_agg(jsonb_build_object('modelo', modelo, 'total', total) order by total desc)
      from (
        select case when modelo like 'personalizada:%' then 'personalizada' else modelo end as modelo,
               count(*) as total
        from public.escalas
        group by 1
      ) t
    ), '[]'::jsonb),
    'marcacoes_por_tipo', coalesce((
      select jsonb_agg(jsonb_build_object('tipo', tipo, 'total', total) order by total desc)
      from (select tipo, count(*) as total from public.marcacoes group by 1) t
    ), '[]'::jsonb),
    'gerado_em', now()
  ) into resultado;

  return resultado;
end;
$$;

-- Só quem está logado pode chamar; a checagem de admin é dentro da função.
revoke execute on function public.eh_admin()            from public, anon;
revoke execute on function public.admin_colaboradores() from public, anon;
revoke execute on function public.admin_resumo()        from public, anon;
grant  execute on function public.eh_admin()            to authenticated;
grant  execute on function public.admin_colaboradores() to authenticated;
grant  execute on function public.admin_resumo()        to authenticated;

-- --------------------------------------------------- 5) recria as policies
-- Planos: qualquer um vê os ativos (página de preços futura); admin gere tudo.
create policy "planos: ler ativos"
  on public.planos for select
  using (ativo or public.eh_admin());
create policy "planos: admin gere"
  on public.planos for all
  using (public.eh_admin())
  with check (public.eh_admin());

-- Assinaturas: usuário lê a própria; admin lê/gere todas.
create policy "assinaturas: ler a própria"
  on public.assinaturas for select
  using (auth.uid() = user_id or public.eh_admin());
create policy "assinaturas: admin gere"
  on public.assinaturas for all
  using (public.eh_admin())
  with check (public.eh_admin());

-- Espaços de anúncio: só o admin enxerga/gere.
create policy "anuncios: admin gere"
  on public.espacos_anuncio for all
  using (public.eh_admin())
  with check (public.eh_admin());

-- ---------------------------------------------- 6) sementes (sem duplicar)
insert into public.planos (id, nome, descricao, preco_centavos, ativo) values
  ('gratuito', 'Gratuito', 'Calendário da escala, folgas e marcações.', 0, true),
  ('premium',  'Premium',  'Sem anúncios e recursos extras (em breve).', 0, false)
on conflict (id) do nothing;

insert into public.espacos_anuncio (id, nome) values
  ('banner_calendario', 'Banner abaixo do calendário'),
  ('cartao_folga',      'Cartão na tela da folga')
on conflict (id) do nothing;
