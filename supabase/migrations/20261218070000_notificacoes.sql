-- Migração: sininho de notificações (banco de horas agendado pela gestão)
-- Cole no Supabase: SQL Editor > New query > Run. Idempotente.
-- Pré-requisito: 20261217010000_criar_marcacoes.sql já rodada.
-- Se a 20261218060000_gestao_turmas.sql ainda não foi rodada, esta
-- migração cria sozinha as colunas origem/criado_por de que precisa
-- (rodar a 060000 depois continua seguro: tudo é "if not exists").
--
-- O que ela faz (SÓ adições — nada existente muda de comportamento):
-- 1) public.notificacoes: avisos do colaborador (lida/curtida).
-- 2) Trigger: quando a gestão agenda um banco de horas
--    (marcacoes tipo='banco_horas', origem='admin'), nasce uma
--    notificação para o colaborador. Se a gestão remover o banco,
--    nasce um aviso de cancelamento.
-- 3) Backfill: bancos já agendados pela gestão antes desta migração
--    também geram notificação (uma só por marcação).
--
-- Segurança: RLS ligado; o colaborador só LÊ as próprias notificações
-- e só ATUALIZA lida/lida_em/curtida/curtida_em (privilégio por coluna).
-- Ninguém insere/apaga notificação pelo app: quem cria é o trigger
-- (security definer). Marcação feita pelo próprio colaborador
-- (origem='usuario') NÃO gera notificação.

-- --------------------------------- origem das marcações (se faltar)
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

-- --------------------------------------------------------- notificações
create table if not exists public.notificacoes (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  tipo        text not null check (tipo in ('banco_agendado', 'banco_cancelado')),
  titulo      text not null,
  corpo       text not null default '',
  data_evento date,
  marcacao_id uuid references public.marcacoes (id) on delete cascade,
  lida        boolean not null default false,
  lida_em     timestamptz,
  curtida     boolean not null default false,
  curtida_em  timestamptz,
  criado_em   timestamptz not null default now()
);

create index if not exists notificacoes_user_criado_idx
  on public.notificacoes (user_id, criado_em desc);

-- Uma notificação de agendamento por marcação (backfill idempotente).
create unique index if not exists notificacoes_marcacao_unica_idx
  on public.notificacoes (marcacao_id)
  where marcacao_id is not null and tipo = 'banco_agendado';

alter table public.notificacoes enable row level security;

drop policy if exists "notificacoes: ler as próprias"      on public.notificacoes;
drop policy if exists "notificacoes: atualizar as próprias" on public.notificacoes;

create policy "notificacoes: ler as próprias"
  on public.notificacoes for select
  using (auth.uid() = user_id);

create policy "notificacoes: atualizar as próprias"
  on public.notificacoes for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Privilégios por coluna: pelo app, só marcar lida/curtida.
-- (Sem policy de insert/delete e sem esses privilégios, o PostgREST
-- nega criar ou apagar notificação manualmente.)
revoke all on public.notificacoes from anon;
revoke insert, delete, update on public.notificacoes from authenticated;
grant select on public.notificacoes to authenticated;
grant update (lida, lida_em, curtida, curtida_em)
  on public.notificacoes to authenticated;

-- ------------------------------------------------------------ triggers
create or replace function public.notificar_banco_agendado()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_dia_semana text := (array['domingo','segunda-feira','terça-feira',
    'quarta-feira','quinta-feira','sexta-feira','sábado'])
    [extract(dow from new.data)::int + 1];
begin
  insert into public.notificacoes
    (user_id, tipo, titulo, corpo, data_evento, marcacao_id)
  values (
    new.user_id,
    'banco_agendado',
    'Banco de horas agendado ⏱️',
    'A gestão agendou banco de horas para você em '
      || v_dia_semana || ', ' || to_char(new.data, 'DD/MM/YYYY') || '.'
      || case when coalesce(trim(new.observacao), '') <> ''
              then ' ' || trim(new.observacao) else '' end,
    new.data,
    new.id
  )
  on conflict (marcacao_id)
    where marcacao_id is not null and tipo = 'banco_agendado'
    do nothing;
  return new;
end;
$$;

drop trigger if exists marcacoes_notificar_banco on public.marcacoes;
create trigger marcacoes_notificar_banco
  after insert on public.marcacoes
  for each row
  when (new.tipo = 'banco_horas' and new.origem = 'admin')
  execute function public.notificar_banco_agendado();

create or replace function public.notificar_banco_cancelado()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_dia_semana text := (array['domingo','segunda-feira','terça-feira',
    'quarta-feira','quinta-feira','sexta-feira','sábado'])
    [extract(dow from old.data)::int + 1];
begin
  -- Se o usuário está sendo apagado, não tenta notificar quem não existe.
  if exists (select 1 from auth.users u where u.id = old.user_id) then
    insert into public.notificacoes
      (user_id, tipo, titulo, corpo, data_evento, marcacao_id)
    values (
      old.user_id,
      'banco_cancelado',
      'Banco de horas cancelado',
      'A gestão cancelou o banco de horas de '
        || v_dia_semana || ', ' || to_char(old.data, 'DD/MM/YYYY') || '.',
      old.data,
      null
    );
  end if;
  return old;
end;
$$;

drop trigger if exists marcacoes_notificar_cancelamento on public.marcacoes;
create trigger marcacoes_notificar_cancelamento
  after delete on public.marcacoes
  for each row
  when (old.tipo = 'banco_horas' and old.origem = 'admin')
  execute function public.notificar_banco_cancelado();

-- -------------------------------------------------------------- backfill
-- Bancos já agendados pela gestão antes desta migração.
insert into public.notificacoes
  (user_id, tipo, titulo, corpo, data_evento, marcacao_id)
select
  m.user_id,
  'banco_agendado',
  'Banco de horas agendado ⏱️',
  'A gestão agendou banco de horas para você em '
    || (array['domingo','segunda-feira','terça-feira',
       'quarta-feira','quinta-feira','sexta-feira','sábado'])
       [extract(dow from m.data)::int + 1]
    || ', ' || to_char(m.data, 'DD/MM/YYYY') || '.'
    || case when coalesce(trim(m.observacao), '') <> ''
            then ' ' || trim(m.observacao) else '' end,
  m.data,
  m.id
from public.marcacoes m
where m.tipo = 'banco_horas' and m.origem = 'admin'
on conflict (marcacao_id)
  where marcacao_id is not null and tipo = 'banco_agendado'
  do nothing;
