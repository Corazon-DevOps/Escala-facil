-- Calculadora de Escala — schema do banco
-- Cole este arquivo inteiro no Supabase: SQL Editor > New query > Run.
-- Pode rodar mais de uma vez sem quebrar (idempotente).

create table if not exists public.escalas (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null unique references auth.users (id) on delete cascade,
  nome        text not null,
  modelo      text not null default 'ambev',
  etapa       int  not null default 0,
  data_inicio date not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Segurança: cada usuário só enxerga e mexe na própria escala.
alter table public.escalas enable row level security;

drop policy if exists "escalas: ler a própria"     on public.escalas;
drop policy if exists "escalas: criar a própria"   on public.escalas;
drop policy if exists "escalas: atualizar a própria" on public.escalas;
drop policy if exists "escalas: apagar a própria"  on public.escalas;

create policy "escalas: ler a própria"
  on public.escalas for select
  using (auth.uid() = user_id);

create policy "escalas: criar a própria"
  on public.escalas for insert
  with check (auth.uid() = user_id);

create policy "escalas: atualizar a própria"
  on public.escalas for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "escalas: apagar a própria"
  on public.escalas for delete
  using (auth.uid() = user_id);

-- Marcações do calendário: banco de horas e eventos por dia.
create table if not exists public.marcacoes (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  data        date not null,
  tipo        text not null check (tipo in ('banco_horas', 'evento')),
  titulo      text not null,
  observacao  text not null default '',
  created_at  timestamptz not null default now()
);

create index if not exists marcacoes_user_data_idx on public.marcacoes (user_id, data);

alter table public.marcacoes enable row level security;

drop policy if exists "marcacoes: ler as próprias"      on public.marcacoes;
drop policy if exists "marcacoes: criar as próprias"    on public.marcacoes;
drop policy if exists "marcacoes: atualizar as próprias" on public.marcacoes;
drop policy if exists "marcacoes: apagar as próprias"   on public.marcacoes;

create policy "marcacoes: ler as próprias"
  on public.marcacoes for select
  using (auth.uid() = user_id);

create policy "marcacoes: criar as próprias"
  on public.marcacoes for insert
  with check (auth.uid() = user_id);

create policy "marcacoes: atualizar as próprias"
  on public.marcacoes for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "marcacoes: apagar as próprias"
  on public.marcacoes for delete
  using (auth.uid() = user_id);

-- ===== Área do admin + monetização (migração 20261217020000) =====
--
-- Como a segurança funciona:
-- * A tabela public.admins guarda os e-mails com acesso ao painel.
--   Ela tem RLS ligado e NENHUMA policy: pelo app (anon/authenticated)
--   ninguém lê nem escreve nela. Só funções security definer enxergam.
-- * As funções admin_* são security definer (rodam como dono do banco,
--   por isso conseguem ler auth.users) e só retornam dados se o e-mail
--   do JWT de quem chamou estiver em public.admins. Para qualquer outro
--   usuário, elas levantam "acesso negado" e nada vaza.
-- * Usuários comuns continuam vendo só a própria escala/marcações (RLS
--   das migrações anteriores, sem alteração).

-- ---------------------------------------------------------------- admins
create table if not exists public.admins (
  email      text primary key,
  created_at timestamptz not null default now()
);

alter table public.admins enable row level security;
-- Sem policies de propósito: acesso direto pelo app é negado para todos.

insert into public.admins (email)
values ('eclesia082@gmail.com')
on conflict (email) do nothing;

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

-- ------------------------------------------------- lista de colaboradores
-- Nome/e-mail/cadastro/último acesso vêm de auth.users (não legível pelo
-- client); escala e marcações vêm das tabelas públicas.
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

-- ------------------------------------------------------- resumo / gráficos
-- Totais e séries prontos para os gráficos do painel, num JSON só.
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

-- ------------------------------------------- monetização (terreno futuro)
-- Estrutura pronta para ads e modo pago, tudo DESLIGADO por padrão.
-- Nada aqui cobra ninguém: é só o desenho dos dados para quando ativar.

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

-- Planos: qualquer um vê os ativos (página de preços futura); admin gere tudo.
drop policy if exists "planos: ler ativos"  on public.planos;
drop policy if exists "planos: admin gere"  on public.planos;
create policy "planos: ler ativos"
  on public.planos for select
  using (ativo or public.eh_admin());
create policy "planos: admin gere"
  on public.planos for all
  using (public.eh_admin())
  with check (public.eh_admin());

-- Assinaturas: usuário lê a própria; admin lê/gere todas.
drop policy if exists "assinaturas: ler a própria" on public.assinaturas;
drop policy if exists "assinaturas: admin gere"    on public.assinaturas;
create policy "assinaturas: ler a própria"
  on public.assinaturas for select
  using (auth.uid() = user_id or public.eh_admin());
create policy "assinaturas: admin gere"
  on public.assinaturas for all
  using (public.eh_admin())
  with check (public.eh_admin());

-- Espaços de anúncio: só o admin enxerga/gere (o app lê a config quando ativar).
drop policy if exists "anuncios: admin gere" on public.espacos_anuncio;
create policy "anuncios: admin gere"
  on public.espacos_anuncio for all
  using (public.eh_admin())
  with check (public.eh_admin());

-- Sementes (tudo desligado, exceto o plano gratuito que já é a realidade).
insert into public.planos (id, nome, descricao, preco_centavos, ativo) values
  ('gratuito', 'Gratuito', 'Calendário da escala, folgas e marcações.', 0, true),
  ('premium',  'Premium',  'Sem anúncios e recursos extras (em breve).', 0, false)
on conflict (id) do nothing;

insert into public.espacos_anuncio (id, nome) values
  ('banner_calendario', 'Banner abaixo do calendário'),
  ('cartao_folga',      'Cartão na tela da folga')
on conflict (id) do nothing;

-- ===== admin_painel (20261217040000) =====
-- Migração: RPC única do painel admin (admin_painel)
-- Cole no Supabase: SQL Editor > New query > Run. Idempotente.
--
-- Por quê: o painel fazia 4 chamadas em paralelo (admin_resumo,
-- admin_colaboradores, planos, espacos_anuncio) e logado estourava o
-- prazo, embora cada RPC isolada respondesse em <0,5s. Esta função
-- devolve tudo num JSON só, numa conexão só, sem passar pelas policies
-- de planos/espacos_anuncio (security definer + checagem eh_admin).
-- Não apaga nem altera nenhum dado; só cria a função.

create or replace function public.admin_painel()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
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

revoke execute on function public.admin_painel() from public, anon;
grant  execute on function public.admin_painel() to authenticated;

-- ===== correção colaboradores (20261217050000) =====
-- Erro 42702: "user_id" ambíguo entre o parâmetro de saída da função
-- (RETURNS TABLE) e a coluna sem qualificação na subquery de marcações.
-- Versão final com todas as colunas qualificadas; é esta que vale.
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
revoke execute on function public.admin_colaboradores() from public, anon;
grant  execute on function public.admin_colaboradores() to authenticated;
