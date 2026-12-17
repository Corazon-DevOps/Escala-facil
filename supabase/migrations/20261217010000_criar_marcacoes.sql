-- Migração: marcações do calendário (banco de horas e eventos)
-- Cole no Supabase: SQL Editor > New query > Run. Idempotente.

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
