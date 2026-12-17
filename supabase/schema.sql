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
