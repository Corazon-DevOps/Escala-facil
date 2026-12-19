-- Migração: saldo de banco de horas + sidebar (v20)
-- Cole no Supabase: SQL Editor > New query > Run. Idempotente.
-- Pré-requisitos: marcacoes (20261217010000) e admins/eh_admin
-- (20261217020000). Se a gestão por turmas (20261218060000) ainda não
-- rodou, esta migração cria o mínimo de que precisa (origem/criado_por
-- e colaborador_turmas) sem atrapalhar rodar a outra depois.
--
-- O que ela faz (SÓ adições — nada existente muda de comportamento):
-- 1) public.banco_config: quantos minutos vale 1 dia de banco
--    (padrão 440 = 7h20), configurável pelo admin.
-- 2) public.banco_movimentacoes: extrato do saldo. Saldo = soma das
--    movimentações (nunca um número solto que dessincroniza).
--    Tipos: lancamento (adicionar horas), ajuste (atualizar saldo /
--    corrigir banco parcial), consumo (tirou banco), estorno (cancelou).
-- 3) marcacoes.minutos_banco: banco parcial opcional. Null = dia
--    inteiro (vale o minutos_por_dia da configuração no momento).
-- 4) Trigger: marcar/agendar banco de horas consome do saldo sozinho;
--    cancelar/excluir estorna; trocar o tipo ou as horas ajusta.
--    Bancos FUTUROS já marcados/agendados ganham o consumo agora
--    (backfill); bancos passados não (já estão no saldo da empresa).
-- 5) RPCs: meu_banco_resumo, banco_lancar (adicionar/atualizar o
--    próprio saldo), banco_configuracao, minha_turma e as de admin
--    (saldos de todos, lançar/ajustar para outro, histórico, config).
--
-- Segurança: RLS ligado. O colaborador só LÊ as próprias
-- movimentações; lançar/ajustar só pelas RPCs (security definer, que
-- conferem quem está chamando). Consumo/estorno só nascem do trigger.
-- Saldo negativo NÃO bloqueia nada: o app só avisa.

-- --------------------------------- pré-requisitos mínimos (se faltarem)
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

create table if not exists public.colaborador_turmas (
  user_id        uuid primary key references auth.users (id) on delete cascade,
  turma          text not null check (turma in ('A', 'B', 'C', 'ADM')),
  atualizado_por text,
  updated_at     timestamptz not null default now()
);
alter table public.colaborador_turmas enable row level security;
-- Sem policies de propósito: leitura da própria turma via minha_turma().

-- ------------------------------------------- banco parcial (opcional)
alter table public.marcacoes
  add column if not exists minutos_banco int;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'marcacoes_minutos_banco_check'
  ) then
    alter table public.marcacoes
      add constraint marcacoes_minutos_banco_check
      check (minutos_banco is null or (minutos_banco > 0 and minutos_banco <= 1440));
  end if;
end $$;

-- ------------------------------------------------------- configuração
create table if not exists public.banco_config (
  id              smallint primary key check (id = 1),
  minutos_por_dia int not null default 440
                    check (minutos_por_dia > 0 and minutos_por_dia <= 1440),
  atualizado_por  text,
  updated_at      timestamptz not null default now()
);
insert into public.banco_config (id) values (1)
on conflict (id) do nothing;
alter table public.banco_config enable row level security;
-- Sem policies: leitura via banco_configuracao(), escrita só admin.

-- ------------------------------------------------------- movimentações
create table if not exists public.banco_movimentacoes (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users (id) on delete cascade,
  tipo            text not null
                    check (tipo in ('lancamento', 'consumo', 'ajuste', 'estorno')),
  minutos         int not null check (minutos <> 0),
  descricao       text not null default '',
  data_referencia date,
  marcacao_id     uuid references public.marcacoes (id) on delete set null,
  -- referência estável da marcação (sobrevive à exclusão dela, para o
  -- estorno não duplicar nem perder o vínculo no extrato)
  marcacao_ref    uuid,
  origem          text not null default 'usuario'
                    check (origem in ('usuario', 'admin', 'sistema')),
  criado_por      text,
  criado_em       timestamptz not null default now()
);

create index if not exists banco_mov_user_criado_idx
  on public.banco_movimentacoes (user_id, criado_em desc);
create index if not exists banco_mov_ref_idx
  on public.banco_movimentacoes (marcacao_ref)
  where marcacao_ref is not null;

-- Um consumo e um estorno por marcação, no máximo (idempotência do
-- trigger e do backfill).
create unique index if not exists banco_mov_consumo_unico_idx
  on public.banco_movimentacoes (marcacao_ref)
  where marcacao_ref is not null and tipo = 'consumo';
create unique index if not exists banco_mov_estorno_unico_idx
  on public.banco_movimentacoes (marcacao_ref)
  where marcacao_ref is not null and tipo = 'estorno';

alter table public.banco_movimentacoes enable row level security;

drop policy if exists "banco_mov: ler as próprias" on public.banco_movimentacoes;
create policy "banco_mov: ler as próprias"
  on public.banco_movimentacoes for select
  using (auth.uid() = user_id);

revoke all on public.banco_movimentacoes from anon;
revoke insert, update, delete on public.banco_movimentacoes from authenticated;
grant select on public.banco_movimentacoes to authenticated;

-- ------------------------------------------------------------ helpers
create or replace function public.banco_minutos_por_dia()
returns int
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select minutos_por_dia from public.banco_config where id = 1), 440);
$$;

create or replace function public.banco_saldo_de(p_user_id uuid)
returns int
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(sum(minutos), 0)::int
  from public.banco_movimentacoes
  where user_id = p_user_id;
$$;

-- Quanto já foi consumido (líquido) por uma marcação: consumo + ajustes
-- ligados a ela, sem contar o estorno. Negativo = consumiu.
create or replace function public.banco_consumo_liquido(p_ref uuid)
returns int
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(sum(minutos), 0)::int
  from public.banco_movimentacoes
  where marcacao_ref = p_ref and tipo in ('consumo', 'ajuste');
$$;

-- ------------------------------------------------- trigger de consumo
create or replace function public.banco_sincronizar_marcacao()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_minutos int;
  v_liquido int;
  v_desejado int;
  v_actor text := auth.jwt() ->> 'email';
begin
  if tg_op = 'INSERT' then
    if new.tipo = 'banco_horas' then
      v_minutos := coalesce(new.minutos_banco, public.banco_minutos_por_dia());
      insert into public.banco_movimentacoes
        (user_id, tipo, minutos, descricao, data_referencia,
         marcacao_id, marcacao_ref, origem, criado_por)
      values (
        new.user_id, 'consumo', -v_minutos,
        case when new.origem = 'admin'
             then 'Banco de horas agendado pela gestão'
             else 'Banco de horas tirado' end,
        new.data, new.id, new.id, 'sistema',
        coalesce(new.criado_por, v_actor)
      )
      on conflict (marcacao_ref)
        where marcacao_ref is not null and tipo = 'consumo'
        do nothing;
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if old.tipo = 'banco_horas' then
      v_liquido := public.banco_consumo_liquido(old.id);
      -- Só estorna o que foi consumido; banco antigo (pré-migração,
      -- sem consumo) não inventa hora do nada. E não notifica/estorna
      -- para usuário que está sendo apagado.
      -- v_actor null = exclusão por fora do app (ex.: apagar usuário no
      -- painel do Supabase): não estorna, para não travar o cascade.
      if v_liquido < 0 and v_actor is not null
         and exists (select 1 from auth.users u where u.id = old.user_id) then
        insert into public.banco_movimentacoes
          (user_id, tipo, minutos, descricao, data_referencia,
           marcacao_id, marcacao_ref, origem, criado_por)
        values (
          old.user_id, 'estorno', -v_liquido,
          case when old.origem = 'admin'
               then 'Banco cancelado pela gestão — horas devolvidas'
               else 'Banco cancelado — horas devolvidas' end,
          old.data, null, old.id, 'sistema', v_actor
        )
        on conflict (marcacao_ref)
          where marcacao_ref is not null and tipo = 'estorno'
          do nothing;
      end if;
    end if;
    return old;
  end if;

  -- UPDATE
  if old.tipo <> 'banco_horas' and new.tipo = 'banco_horas' then
    -- virou banco: consome (se já houve consumo+estorno antes, o
    -- índice único impede duplicar; nesse caso lança o ajuste)
    v_minutos := coalesce(new.minutos_banco, public.banco_minutos_por_dia());
    insert into public.banco_movimentacoes
      (user_id, tipo, minutos, descricao, data_referencia,
       marcacao_id, marcacao_ref, origem, criado_por)
    values (
      new.user_id, 'consumo', -v_minutos, 'Banco de horas tirado',
      new.data, new.id, new.id, 'sistema', v_actor
    )
    on conflict (marcacao_ref)
      where marcacao_ref is not null and tipo = 'consumo'
      do nothing;
    v_liquido := public.banco_consumo_liquido(new.id);
    if v_liquido <> -v_minutos then
      insert into public.banco_movimentacoes
        (user_id, tipo, minutos, descricao, data_referencia,
         marcacao_id, marcacao_ref, origem, criado_por)
      values (
        new.user_id, 'ajuste', -v_minutos - v_liquido,
        'Ajuste do banco de horas', new.data, new.id, new.id,
        'sistema', v_actor
      );
    end if;
  elsif old.tipo = 'banco_horas' and new.tipo <> 'banco_horas' then
    -- deixou de ser banco: devolve o consumo líquido como ajuste
    -- (a marcação continua existindo, então não é "estorno" de exclusão)
    v_liquido := public.banco_consumo_liquido(old.id);
    if v_liquido < 0 then
      insert into public.banco_movimentacoes
        (user_id, tipo, minutos, descricao, data_referencia,
         marcacao_id, marcacao_ref, origem, criado_por)
      values (
        old.user_id, 'ajuste', -v_liquido,
        'Marcação deixou de ser banco — horas devolvidas',
        old.data, old.id, old.id, 'sistema', v_actor
      );
    end if;
  elsif old.tipo = 'banco_horas' and new.tipo = 'banco_horas' then
    -- continua banco: se as horas explícitas mudaram, ajusta a diferença;
    -- minutos_banco null mantém o consumo original (config nova não
    -- reescreve o passado). Data nova só atualiza a referência.
    if new.minutos_banco is not null then
      v_desejado := -new.minutos_banco;
      v_liquido := public.banco_consumo_liquido(new.id);
      if v_liquido <> v_desejado then
        insert into public.banco_movimentacoes
          (user_id, tipo, minutos, descricao, data_referencia,
           marcacao_id, marcacao_ref, origem, criado_por)
        values (
          new.user_id, 'ajuste', v_desejado - v_liquido,
          'Ajuste das horas do banco', new.data, new.id, new.id,
          'sistema', v_actor
        );
      end if;
    end if;
    if new.data is distinct from old.data then
      update public.banco_movimentacoes
      set data_referencia = new.data
      where marcacao_ref = new.id and tipo = 'consumo';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists marcacoes_banco_saldo on public.marcacoes;
create trigger marcacoes_banco_saldo
  after insert or update or delete on public.marcacoes
  for each row
  execute function public.banco_sincronizar_marcacao();

-- Backfill: bancos de hoje em diante já marcados/agendados consomem.
-- Bancos passados ficam fora (o saldo da empresa já os reflete).
insert into public.banco_movimentacoes
  (user_id, tipo, minutos, descricao, data_referencia,
   marcacao_id, marcacao_ref, origem, criado_por)
select
  m.user_id, 'consumo',
  -coalesce(m.minutos_banco, public.banco_minutos_por_dia()),
  case when m.origem = 'admin'
       then 'Banco de horas agendado pela gestão'
       else 'Banco de horas tirado' end,
  m.data, m.id, m.id, 'sistema', m.criado_por
from public.marcacoes m
where m.tipo = 'banco_horas'
  and m.data >= (now() at time zone 'America/Sao_Paulo')::date
on conflict (marcacao_ref)
  where marcacao_ref is not null and tipo = 'consumo'
  do nothing;

-- ------------------------------------------------------------ RPCs do usuário
create or replace function public.banco_configuracao()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object('minutos_por_dia', public.banco_minutos_por_dia());
$$;

create or replace function public.minha_turma()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select turma from public.colaborador_turmas where user_id = auth.uid();
$$;

create or replace function public.meu_banco_resumo()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
set statement_timeout = '8s'
as $$
begin
  if auth.uid() is null then
    raise exception 'acesso negado' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'saldo_minutos', public.banco_saldo_de(auth.uid()),
    'minutos_por_dia', public.banco_minutos_por_dia(),
    'movimentacoes', (select count(*) from public.banco_movimentacoes
                      where user_id = auth.uid())
  );
end;
$$;

-- p_modo 'adicionar': p_minutos > 0 soma ao saldo (lançamento).
-- p_modo 'atualizar': p_minutos é o saldo certo (pode ser negativo);
-- a diferença vira lançamento de ajuste. Histórico nunca é apagado.
create or replace function public.banco_lancar(
  p_modo text,
  p_minutos int,
  p_descricao text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
set statement_timeout = '8s'
as $$
declare
  v_saldo int;
  v_delta int;
  v_tipo text;
begin
  if auth.uid() is null then
    raise exception 'acesso negado' using errcode = '42501';
  end if;
  if p_minutos is null or abs(p_minutos) > 600000 then
    raise exception 'valor de horas inválido' using errcode = '22023';
  end if;
  v_saldo := public.banco_saldo_de(auth.uid());
  if p_modo = 'adicionar' then
    if p_minutos <= 0 then
      raise exception 'adicione um valor maior que zero' using errcode = '22023';
    end if;
    v_delta := p_minutos;
    v_tipo := 'lancamento';
  elsif p_modo = 'atualizar' then
    v_delta := p_minutos - v_saldo;
    v_tipo := 'ajuste';
    if v_delta = 0 then
      return jsonb_build_object('saldo_minutos', v_saldo, 'delta_minutos', 0);
    end if;
  else
    raise exception 'modo inválido (use adicionar ou atualizar)' using errcode = '22023';
  end if;
  insert into public.banco_movimentacoes
    (user_id, tipo, minutos, descricao, origem, criado_por)
  values (
    auth.uid(), v_tipo, v_delta,
    coalesce(nullif(trim(p_descricao), ''),
      case when v_tipo = 'lancamento'
           then 'Horas adicionadas do sistema da empresa'
           else 'Saldo atualizado pelo sistema da empresa' end),
    'usuario', auth.jwt() ->> 'email'
  );
  return jsonb_build_object(
    'saldo_minutos', v_saldo + v_delta, 'delta_minutos', v_delta);
end;
$$;

-- ------------------------------------------------------------ RPCs do admin
create or replace function public.admin_banco_saldos()
returns table (
  user_id uuid,
  saldo_minutos int,
  movimentacoes bigint,
  ultima_movimentacao timestamptz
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
  select u.id,
         coalesce(sum(m.minutos), 0)::int,
         count(m.id),
         max(m.criado_em)
  from auth.users u
  left join public.banco_movimentacoes m on m.user_id = u.id
  group by u.id;
end;
$$;

create or replace function public.admin_banco_movimentacoes(p_user_id uuid)
returns table (
  id uuid,
  tipo text,
  minutos int,
  descricao text,
  data_referencia date,
  origem text,
  criado_por text,
  criado_em timestamptz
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
  select m.id, m.tipo, m.minutos, m.descricao, m.data_referencia,
         m.origem, m.criado_por, m.criado_em
  from public.banco_movimentacoes m
  where m.user_id = p_user_id
  order by m.criado_em desc
  limit 100;
end;
$$;

-- Admin lança/ajusta o saldo de um colaborador (mesmos modos do usuário).
create or replace function public.admin_banco_lancar(
  p_user_id uuid,
  p_modo text,
  p_minutos int,
  p_descricao text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
set statement_timeout = '8s'
as $$
declare
  v_saldo int;
  v_delta int;
  v_tipo text;
begin
  if not public.eh_admin() then
    raise exception 'acesso negado' using errcode = '42501';
  end if;
  if not exists (select 1 from auth.users u where u.id = p_user_id) then
    raise exception 'colaborador não encontrado' using errcode = '22023';
  end if;
  if p_minutos is null or abs(p_minutos) > 600000 then
    raise exception 'valor de horas inválido' using errcode = '22023';
  end if;
  v_saldo := public.banco_saldo_de(p_user_id);
  if p_modo = 'adicionar' then
    if p_minutos <= 0 then
      raise exception 'adicione um valor maior que zero' using errcode = '22023';
    end if;
    v_delta := p_minutos;
    v_tipo := 'lancamento';
  elsif p_modo = 'atualizar' then
    v_delta := p_minutos - v_saldo;
    v_tipo := 'ajuste';
    if v_delta = 0 then
      return jsonb_build_object('saldo_minutos', v_saldo, 'delta_minutos', 0);
    end if;
  else
    raise exception 'modo inválido (use adicionar ou atualizar)' using errcode = '22023';
  end if;
  insert into public.banco_movimentacoes
    (user_id, tipo, minutos, descricao, origem, criado_por)
  values (
    p_user_id, v_tipo, v_delta,
    coalesce(nullif(trim(p_descricao), ''),
      case when v_tipo = 'lancamento'
           then 'Horas adicionadas pela gestão'
           else 'Saldo atualizado pela gestão' end),
    'admin', auth.jwt() ->> 'email'
  );
  return jsonb_build_object(
    'saldo_minutos', v_saldo + v_delta, 'delta_minutos', v_delta);
end;
$$;

create or replace function public.admin_definir_banco_config(p_minutos_por_dia int)
returns jsonb
language plpgsql
security definer
set search_path = public
set statement_timeout = '8s'
as $$
begin
  if not public.eh_admin() then
    raise exception 'acesso negado' using errcode = '42501';
  end if;
  if p_minutos_por_dia is null
     or p_minutos_por_dia <= 0 or p_minutos_por_dia > 1440 then
    raise exception 'horas por dia inválidas' using errcode = '22023';
  end if;
  insert into public.banco_config (id, minutos_por_dia, atualizado_por, updated_at)
  values (1, p_minutos_por_dia, auth.jwt() ->> 'email', now())
  on conflict (id) do update
    set minutos_por_dia = excluded.minutos_por_dia,
        atualizado_por = excluded.atualizado_por,
        updated_at = now();
  return jsonb_build_object('minutos_por_dia', p_minutos_por_dia);
end;
$$;

-- ------------------------------------------------------------ permissões
revoke execute on function public.banco_minutos_por_dia()              from public, anon;
revoke execute on function public.banco_saldo_de(uuid)                 from public, anon, authenticated;
revoke execute on function public.banco_consumo_liquido(uuid)          from public, anon, authenticated;
revoke execute on function public.banco_configuracao()                 from public, anon;
revoke execute on function public.minha_turma()                        from public, anon;
revoke execute on function public.meu_banco_resumo()                   from public, anon;
revoke execute on function public.banco_lancar(text, int, text)        from public, anon;
revoke execute on function public.admin_banco_saldos()                 from public, anon;
revoke execute on function public.admin_banco_movimentacoes(uuid)      from public, anon;
revoke execute on function public.admin_banco_lancar(uuid, text, int, text) from public, anon;
revoke execute on function public.admin_definir_banco_config(int)      from public, anon;

grant execute on function public.banco_minutos_por_dia()               to authenticated;
grant execute on function public.banco_configuracao()                  to authenticated;
grant execute on function public.minha_turma()                         to authenticated;
grant execute on function public.meu_banco_resumo()                    to authenticated;
grant execute on function public.banco_lancar(text, int, text)         to authenticated;
grant execute on function public.admin_banco_saldos()                  to authenticated;
grant execute on function public.admin_banco_movimentacoes(uuid)       to authenticated;
grant execute on function public.admin_banco_lancar(uuid, text, int, text) to authenticated;
grant execute on function public.admin_definir_banco_config(int)       to authenticated;
