-- Migração: central de atualizações (v32)
-- Cole no Supabase: SQL Editor > New query > Run. Idempotente.
-- Pré-requisito: 20261218070000_notificacoes.sql (sininho) já rodada.
-- Sem esta migração o app segue funcionando: o aviso de novidades
-- nasce e fica neste aparelho, uma vez por versão; com ela, o aviso
-- grava no banco e a versão fica marcada como "já avisada" para o
-- usuário — limpar a caixa não faz o aviso voltar, em nenhum aparelho.
--
-- O que ela faz (SÓ adições):
-- 1) notificacoes passa a aceitar o tipo 'novidades_app' (aviso
--    "✨ Novidades no Escala Fácil", uma vez por versão).
-- 2) Tabela novidades_avisadas (user_id, versao): marca quem já foi
--    avisado de cada versão. RLS ligado e nenhuma policy direta —
--    só a RPC abaixo enxerga.
-- 3) RPC registrar_novidades_app(versao, titulo, corpo): o próprio
--    colaborador grava o aviso dele na primeira abertura após a
--    atualização. Se a versão já foi avisada, não cria nada.
--
-- Segurança: RPC security definer que só mexe no próprio usuário
-- (auth.uid()). Ninguém grava notificação para outra pessoa.

-- --------------------------------------- tipo novo no sininho
do $$
begin
  if to_regclass('public.notificacoes') is not null then
    alter table public.notificacoes
      drop constraint if exists notificacoes_tipo_check;
    alter table public.notificacoes
      add constraint notificacoes_tipo_check
      check (tipo in ('banco_agendado', 'banco_cancelado', 'folga_chegou',
                      'feriado_semana', 'novidades_app'));
  end if;
end $$;

-- Um aviso por versão (o título carrega a versão, ex. "· v32").
do $$
begin
  if to_regclass('public.notificacoes') is not null then
    create unique index if not exists notificacoes_novidades_unica_idx
      on public.notificacoes (user_id, titulo)
      where tipo = 'novidades_app';
  end if;
end $$;

-- --------------------------------------- quem já foi avisado
create table if not exists public.novidades_avisadas (
  user_id   uuid not null,
  versao    text not null,
  avisado_em timestamptz not null default now(),
  primary key (user_id, versao)
);
alter table public.novidades_avisadas enable row level security;
-- Nenhuma policy: acesso direto negado para anon/authenticated.
-- Só a RPC security definer abaixo lê e grava.

-- --------------------------------------- registrar o aviso da versão
create or replace function public.registrar_novidades_app(
  p_versao text, p_titulo text, p_corpo text
)
returns void
language plpgsql
security definer
set search_path = public
set statement_timeout = '8s'
as $$
declare
  v_marcou integer;
begin
  if auth.uid() is null or coalesce(trim(p_versao), '') = '' then
    return;
  end if;
  -- Marca a versão como avisada; se já estava marcada, não avisa de novo
  -- (mesmo que a pessoa tenha limpado a caixa de notificações).
  insert into public.novidades_avisadas (user_id, versao)
  values (auth.uid(), left(trim(p_versao), 32))
  on conflict (user_id, versao) do nothing;
  get diagnostics v_marcou = row_count;
  if v_marcou = 0 then
    return;
  end if;
  insert into public.notificacoes (user_id, tipo, titulo, corpo, data_evento)
  values (
    auth.uid(),
    'novidades_app',
    left(coalesce(nullif(trim(p_titulo), ''), '✨ Novidades no Escala Fácil'), 160),
    left(coalesce(trim(p_corpo), ''), 600),
    null
  )
  on conflict (user_id, titulo) where tipo = 'novidades_app' do nothing;
end;
$$;

revoke execute on function public.registrar_novidades_app(text, text, text) from public, anon;
grant execute on function public.registrar_novidades_app(text, text, text)  to authenticated;
