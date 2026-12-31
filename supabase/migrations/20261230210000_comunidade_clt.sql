-- Migração: Comunidade CLT (área social do Escala Fácil)
-- Cole no Supabase: SQL Editor > New query > Run. Idempotente (pode colar
-- e rodar de novo sem erro e sem duplicar nada).
--
-- O que ela cria (tudo novo, prefixo comunidade_):
-- * comunidade_perfis      — perfil social (nome, turma, regras aceitas,
--                            mostrar status, suspensão pelo admin)
-- * comunidade_posts       — posts do feed (geral, folga, troca, carona);
--                            detalhes de troca/carona/enquete vão no jsonb
--                            "dados" (ex.: vagas, reservas, status, opções)
-- * comunidade_comentarios — comentários dos posts
-- * comunidade_reacoes     — emojis em posts e mensagens do chat
-- * comunidade_mensagens   — chat por canal (geral, A, B, C, ADM)
-- * comunidade_votos       — voto em enquete (post com opções no "dados")
-- * comunidade_denuncias   — denúncias para o admin moderar
-- * comunidade_bloqueios   — quem cada usuário bloqueou (só ele enxerga)
-- * RPC comunidade_aceitar(post_id, nome)         — aceitar troca/carona
-- * RPC comunidade_reservar_carona(post_id, nome) — reservar vaga na carona
--
-- Segurança (RLS ligado em todas as tabelas):
-- * Só usuário logado (authenticated) acessa; anon não vê nada.
-- * Todos os logados leem posts/comentários/reações/mensagens/votos/perfis.
-- * Cada um só cria/edita/apaga o que é seu (auth.uid() = autor_id).
-- * Admin (public.eh_admin(), da migração 20261217020000) apaga qualquer
--   post/comentário/mensagem, lê e atualiza denúncias e pode suspender
--   perfis (comunidade_perfis.suspenso). Usuário comum NÃO consegue se
--   dessuspender: um trigger devolve o valor antigo de "suspenso" em
--   qualquer update que não venha do admin.
-- * Usuário suspenso não cria post/comentário/mensagem/reação/voto
--   (função comunidade_pode_postar()), mas continua podendo denunciar
--   e bloquear (ações de segurança não são bloqueadas).
-- * Aceitar a troca/carona de outra pessoa NÃO é update direto no post
--   (a RLS só deixa o autor editar). É pela RPC comunidade_aceitar(),
--   security definer, que só mexe nas chaves de aceite dentro de "dados"
--   (status/aceito_por/aceito_nome/aceito_em na troca; reservas[] e
--   status 'lotada' quando enche, na carona) e recusa post já aceito,
--   carona lotada, o próprio post e usuário suspenso.
-- * Anti-spam simples: no máximo 10 posts+mensagens por minuto por
--   usuário (trigger; admin isento).
--
-- Esta migração é ADITIVA: não altera escalas, marcacoes, admins nem
-- nenhuma tabela/função existente. Pré-requisito: as migrações anteriores
-- (auth.users e public.eh_admin() precisam existir).
--
-- Rollback (se um dia precisar remover a Comunidade inteira, rode isto
-- manualmente — apaga TODOS os dados sociais, sem volta):
--   drop table if exists public.comunidade_bloqueios   cascade;
--   drop table if exists public.comunidade_denuncias   cascade;
--   drop table if exists public.comunidade_votos       cascade;
--   drop table if exists public.comunidade_mensagens   cascade;
--   drop table if exists public.comunidade_reacoes     cascade;
--   drop table if exists public.comunidade_comentarios cascade;
--   drop table if exists public.comunidade_posts       cascade;
--   drop table if exists public.comunidade_perfis      cascade;
--   drop function if exists public.comunidade_aceitar(uuid, text);
--   drop function if exists public.comunidade_reservar_carona(uuid, text);
--   drop function if exists public.comunidade_pode_postar();
--   drop function if exists public.comunidade_limite_envio();
--   drop function if exists public.comunidade_proteger_suspenso();

-- ---------------------------------------------------------------- tabelas
create table if not exists public.comunidade_perfis (
  user_id          uuid primary key references auth.users (id) on delete cascade,
  nome             text not null,
  turma            text,
  aceitou_regras_em timestamptz,
  mostrar_status   boolean not null default true,
  suspenso         boolean not null default false,
  created_at       timestamptz not null default now()
);

create table if not exists public.comunidade_posts (
  id          uuid primary key default gen_random_uuid(),
  autor_id    uuid not null references auth.users (id) on delete cascade,
  autor_nome  text not null,
  autor_turma text,
  categoria   text not null check (categoria in ('geral', 'folga', 'troca', 'carona')),
  texto       text not null check (char_length(texto) <= 2000),
  dados       jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);

create table if not exists public.comunidade_comentarios (
  id          uuid primary key default gen_random_uuid(),
  post_id     uuid not null references public.comunidade_posts (id) on delete cascade,
  autor_id    uuid not null references auth.users (id) on delete cascade,
  autor_nome  text not null,
  autor_turma text,
  texto       text not null check (char_length(texto) <= 1000),
  created_at  timestamptz not null default now()
);

create table if not exists public.comunidade_reacoes (
  id         uuid primary key default gen_random_uuid(),
  alvo_tipo  text not null check (alvo_tipo in ('post', 'mensagem')),
  alvo_id    uuid not null,
  autor_id   uuid not null references auth.users (id) on delete cascade,
  emoji      text not null check (char_length(emoji) <= 8),
  created_at timestamptz not null default now(),
  unique (alvo_tipo, alvo_id, autor_id, emoji)
);

create table if not exists public.comunidade_mensagens (
  id          uuid primary key default gen_random_uuid(),
  canal       text not null check (canal in ('geral', 'A', 'B', 'C', 'ADM')),
  autor_id    uuid not null references auth.users (id) on delete cascade,
  autor_nome  text not null,
  autor_turma text,
  texto       text not null check (char_length(texto) <= 1000),
  created_at  timestamptz not null default now()
);

create table if not exists public.comunidade_votos (
  id         uuid primary key default gen_random_uuid(),
  post_id    uuid not null references public.comunidade_posts (id) on delete cascade,
  autor_id   uuid not null references auth.users (id) on delete cascade,
  opcao      int  not null check (opcao >= 0 and opcao < 10),
  created_at timestamptz not null default now(),
  unique (post_id, autor_id)
);

create table if not exists public.comunidade_denuncias (
  id         uuid primary key default gen_random_uuid(),
  autor_id   uuid not null references auth.users (id) on delete cascade,
  alvo_tipo  text not null,
  alvo_id    uuid not null,
  motivo     text,
  created_at timestamptz not null default now()
);

create table if not exists public.comunidade_bloqueios (
  autor_id     uuid not null references auth.users (id) on delete cascade,
  bloqueado_id uuid not null references auth.users (id) on delete cascade,
  created_at   timestamptz not null default now(),
  primary key (autor_id, bloqueado_id),
  check (autor_id <> bloqueado_id)
);

-- ---------------------------------------------------------------- índices
create index if not exists comunidade_posts_criado_idx
  on public.comunidade_posts (created_at desc);
create index if not exists comunidade_posts_categoria_idx
  on public.comunidade_posts (categoria, created_at desc);
create index if not exists comunidade_posts_autor_idx
  on public.comunidade_posts (autor_id, created_at desc);
create index if not exists comunidade_comentarios_post_idx
  on public.comunidade_comentarios (post_id, created_at);
create index if not exists comunidade_reacoes_alvo_idx
  on public.comunidade_reacoes (alvo_tipo, alvo_id);
create index if not exists comunidade_mensagens_canal_idx
  on public.comunidade_mensagens (canal, created_at);
create index if not exists comunidade_mensagens_autor_idx
  on public.comunidade_mensagens (autor_id, created_at desc);
create index if not exists comunidade_denuncias_criado_idx
  on public.comunidade_denuncias (created_at desc);

-- ------------------------------------------- quem pode postar (suspensão)
-- Security definer para enxergar comunidade_perfis sem esbarrar na RLS
-- (e sem recursão de policy). Sem perfil ainda = pode (o perfil nasce
-- quando a pessoa aceita as regras); perfil suspenso = não pode.
create or replace function public.comunidade_pode_postar()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null
     and not exists (
       select 1
       from public.comunidade_perfis p
       where p.user_id = auth.uid()
         and p.suspenso
     );
$$;

revoke execute on function public.comunidade_pode_postar() from public, anon;
grant  execute on function public.comunidade_pode_postar() to authenticated;

-- -------------------------------------------------------------------- RLS
alter table public.comunidade_perfis      enable row level security;
alter table public.comunidade_posts       enable row level security;
alter table public.comunidade_comentarios enable row level security;
alter table public.comunidade_reacoes     enable row level security;
alter table public.comunidade_mensagens   enable row level security;
alter table public.comunidade_votos       enable row level security;
alter table public.comunidade_denuncias   enable row level security;
alter table public.comunidade_bloqueios   enable row level security;

-- Perfis: logados leem todos (nome/turma/status); cada um cria/edita o
-- seu; admin edita qualquer um (é assim que suspende/dessuspende).
drop policy if exists "comunidade_perfis: ler"    on public.comunidade_perfis;
drop policy if exists "comunidade_perfis: criar"  on public.comunidade_perfis;
drop policy if exists "comunidade_perfis: editar" on public.comunidade_perfis;
create policy "comunidade_perfis: ler"
  on public.comunidade_perfis for select
  to authenticated
  using (true);
create policy "comunidade_perfis: criar"
  on public.comunidade_perfis for insert
  to authenticated
  with check (auth.uid() = user_id and (not suspenso or public.eh_admin()));
create policy "comunidade_perfis: editar"
  on public.comunidade_perfis for update
  to authenticated
  using (auth.uid() = user_id or public.eh_admin())
  with check (auth.uid() = user_id or public.eh_admin());

-- Posts: logados leem; autor cria (se não suspenso), edita e apaga o seu;
-- admin apaga qualquer um (moderação).
drop policy if exists "comunidade_posts: ler"    on public.comunidade_posts;
drop policy if exists "comunidade_posts: criar"  on public.comunidade_posts;
drop policy if exists "comunidade_posts: editar" on public.comunidade_posts;
drop policy if exists "comunidade_posts: apagar" on public.comunidade_posts;
create policy "comunidade_posts: ler"
  on public.comunidade_posts for select
  to authenticated
  using (true);
create policy "comunidade_posts: criar"
  on public.comunidade_posts for insert
  to authenticated
  with check (auth.uid() = autor_id and public.comunidade_pode_postar());
create policy "comunidade_posts: editar"
  on public.comunidade_posts for update
  to authenticated
  using (auth.uid() = autor_id)
  with check (auth.uid() = autor_id);
create policy "comunidade_posts: apagar"
  on public.comunidade_posts for delete
  to authenticated
  using (auth.uid() = autor_id or public.eh_admin());

-- Comentários: mesma regra dos posts.
drop policy if exists "comunidade_comentarios: ler"    on public.comunidade_comentarios;
drop policy if exists "comunidade_comentarios: criar"  on public.comunidade_comentarios;
drop policy if exists "comunidade_comentarios: editar" on public.comunidade_comentarios;
drop policy if exists "comunidade_comentarios: apagar" on public.comunidade_comentarios;
create policy "comunidade_comentarios: ler"
  on public.comunidade_comentarios for select
  to authenticated
  using (true);
create policy "comunidade_comentarios: criar"
  on public.comunidade_comentarios for insert
  to authenticated
  with check (auth.uid() = autor_id and public.comunidade_pode_postar());
create policy "comunidade_comentarios: editar"
  on public.comunidade_comentarios for update
  to authenticated
  using (auth.uid() = autor_id)
  with check (auth.uid() = autor_id);
create policy "comunidade_comentarios: apagar"
  on public.comunidade_comentarios for delete
  to authenticated
  using (auth.uid() = autor_id or public.eh_admin());

-- Reações: logados leem; cada um reage como si mesmo e tira a própria
-- reação (delete). Update do próprio registro liberado por completude.
drop policy if exists "comunidade_reacoes: ler"    on public.comunidade_reacoes;
drop policy if exists "comunidade_reacoes: criar"  on public.comunidade_reacoes;
drop policy if exists "comunidade_reacoes: editar" on public.comunidade_reacoes;
drop policy if exists "comunidade_reacoes: apagar" on public.comunidade_reacoes;
create policy "comunidade_reacoes: ler"
  on public.comunidade_reacoes for select
  to authenticated
  using (true);
create policy "comunidade_reacoes: criar"
  on public.comunidade_reacoes for insert
  to authenticated
  with check (auth.uid() = autor_id and public.comunidade_pode_postar());
create policy "comunidade_reacoes: editar"
  on public.comunidade_reacoes for update
  to authenticated
  using (auth.uid() = autor_id)
  with check (auth.uid() = autor_id);
create policy "comunidade_reacoes: apagar"
  on public.comunidade_reacoes for delete
  to authenticated
  using (auth.uid() = autor_id);

-- Mensagens do chat: mesma regra dos posts.
drop policy if exists "comunidade_mensagens: ler"    on public.comunidade_mensagens;
drop policy if exists "comunidade_mensagens: criar"  on public.comunidade_mensagens;
drop policy if exists "comunidade_mensagens: editar" on public.comunidade_mensagens;
drop policy if exists "comunidade_mensagens: apagar" on public.comunidade_mensagens;
create policy "comunidade_mensagens: ler"
  on public.comunidade_mensagens for select
  to authenticated
  using (true);
create policy "comunidade_mensagens: criar"
  on public.comunidade_mensagens for insert
  to authenticated
  with check (auth.uid() = autor_id and public.comunidade_pode_postar());
create policy "comunidade_mensagens: editar"
  on public.comunidade_mensagens for update
  to authenticated
  using (auth.uid() = autor_id)
  with check (auth.uid() = autor_id);
create policy "comunidade_mensagens: apagar"
  on public.comunidade_mensagens for delete
  to authenticated
  using (auth.uid() = autor_id or public.eh_admin());

-- Votos: logados leem (resultado da enquete); cada um vota/troca o voto/
-- retira o próprio voto. Um voto por pessoa por post (unique na tabela).
drop policy if exists "comunidade_votos: ler"    on public.comunidade_votos;
drop policy if exists "comunidade_votos: criar"  on public.comunidade_votos;
drop policy if exists "comunidade_votos: editar" on public.comunidade_votos;
drop policy if exists "comunidade_votos: apagar" on public.comunidade_votos;
create policy "comunidade_votos: ler"
  on public.comunidade_votos for select
  to authenticated
  using (true);
create policy "comunidade_votos: criar"
  on public.comunidade_votos for insert
  to authenticated
  with check (auth.uid() = autor_id and public.comunidade_pode_postar());
create policy "comunidade_votos: editar"
  on public.comunidade_votos for update
  to authenticated
  using (auth.uid() = autor_id)
  with check (auth.uid() = autor_id and public.comunidade_pode_postar());
create policy "comunidade_votos: apagar"
  on public.comunidade_votos for delete
  to authenticated
  using (auth.uid() = autor_id);

-- Denúncias: qualquer logado denuncia como si mesmo (mesmo suspenso);
-- só o autor e o admin leem; só o admin atualiza (moderação).
drop policy if exists "comunidade_denuncias: ler"    on public.comunidade_denuncias;
drop policy if exists "comunidade_denuncias: criar"  on public.comunidade_denuncias;
drop policy if exists "comunidade_denuncias: editar" on public.comunidade_denuncias;
create policy "comunidade_denuncias: ler"
  on public.comunidade_denuncias for select
  to authenticated
  using (auth.uid() = autor_id or public.eh_admin());
create policy "comunidade_denuncias: criar"
  on public.comunidade_denuncias for insert
  to authenticated
  with check (auth.uid() = autor_id);
create policy "comunidade_denuncias: editar"
  on public.comunidade_denuncias for update
  to authenticated
  using (public.eh_admin())
  with check (public.eh_admin());

-- Bloqueios: estritamente pessoais — ninguém vê nem mexe nos dos outros.
drop policy if exists "comunidade_bloqueios: só os meus" on public.comunidade_bloqueios;
create policy "comunidade_bloqueios: só os meus"
  on public.comunidade_bloqueios for all
  to authenticated
  using (auth.uid() = autor_id)
  with check (auth.uid() = autor_id);

-- ------------------------------ ninguém se dessuspende (só o admin mexe)
-- A policy de update do perfil deixa o dono editar o próprio perfil;
-- sem isto, um suspenso poderia mandar suspenso=false e se liberar.
-- O trigger devolve o valor antigo quando quem edita não é admin.
-- auth.uid() nulo = SQL Editor/service role (manutenção manual): libera.
create or replace function public.comunidade_proteger_suspenso()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not public.eh_admin() then
    new.suspenso := old.suspenso;
  end if;
  return new;
end;
$$;

drop trigger if exists comunidade_perfis_proteger_suspenso on public.comunidade_perfis;
create trigger comunidade_perfis_proteger_suspenso
  before update on public.comunidade_perfis
  for each row execute function public.comunidade_proteger_suspenso();

-- ------------------------------------------------- anti-spam (rate limit)
-- No máximo 10 posts+mensagens somados por minuto por usuário.
create or replace function public.comunidade_limite_envio()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_total int;
begin
  if public.eh_admin() then
    return new;
  end if;

  select
    (select count(*) from public.comunidade_posts
      where autor_id = new.autor_id
        and created_at > now() - interval '1 minute')
    +
    (select count(*) from public.comunidade_mensagens
      where autor_id = new.autor_id
        and created_at > now() - interval '1 minute')
  into v_total;

  if v_total >= 10 then
    raise exception 'Você enviou muita coisa em pouco tempo. Aguarde um minuto e tente de novo.';
  end if;

  return new;
end;
$$;

drop trigger if exists comunidade_posts_limite_envio on public.comunidade_posts;
create trigger comunidade_posts_limite_envio
  before insert on public.comunidade_posts
  for each row execute function public.comunidade_limite_envio();

drop trigger if exists comunidade_mensagens_limite_envio on public.comunidade_mensagens;
create trigger comunidade_mensagens_limite_envio
  before insert on public.comunidade_mensagens
  for each row execute function public.comunidade_limite_envio();

-- ------------------------------------- aceitar troca / reservar carona
-- O aceite é feito por outra pessoa, não pelo autor do post, então não
-- pode ser um update comum (a RLS barraria). Estas RPCs são security
-- definer e só mexem nas chaves de aceite dentro de comunidade_posts.dados,
-- devolvendo o "dados" já atualizado para o app redesenhar o card.

-- Reservar uma vaga numa carona: acrescenta {user_id, nome, em} em
-- dados.reservas, respeitando dados.vagas (se informado) e marcando
-- dados.status = 'lotada' quando a última vaga é preenchida.
-- Reservar de novo com a mesma conta devolve o estado atual (idempotente).
create or replace function public.comunidade_reservar_carona(post_id uuid, nome text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_post     public.comunidade_posts%rowtype;
  v_nome     text;
  v_reservas jsonb;
  v_vagas    int;
  v_dados    jsonb;
begin
  if auth.uid() is null then
    raise exception 'acesso negado' using errcode = '42501';
  end if;
  if not public.comunidade_pode_postar() then
    raise exception 'Sua conta está suspensa na Comunidade.' using errcode = '42501';
  end if;

  select p.* into v_post
  from public.comunidade_posts p
  where p.id = post_id
  for update;

  if not found then
    raise exception 'Post não encontrado.' using errcode = 'P0002';
  end if;
  if v_post.categoria <> 'carona' then
    raise exception 'Este post não é uma carona.';
  end if;
  if v_post.autor_id = auth.uid() then
    raise exception 'Você não pode reservar vaga na própria carona.';
  end if;

  v_reservas := case
    when jsonb_typeof(v_post.dados -> 'reservas') = 'array'
      then v_post.dados -> 'reservas'
    else '[]'::jsonb
  end;

  -- Já reservou? Devolve como está, sem duplicar a reserva.
  if exists (
    select 1 from jsonb_array_elements(v_reservas) r
    where r ->> 'user_id' = auth.uid()::text
  ) then
    return v_post.dados;
  end if;

  v_vagas := case
    when v_post.dados ->> 'vagas' ~ '^[0-9]+$'
      then (v_post.dados ->> 'vagas')::int
  end;

  if v_vagas is not null and jsonb_array_length(v_reservas) >= v_vagas then
    raise exception 'Essa carona já está lotada.';
  end if;

  select pf.nome into v_nome
  from public.comunidade_perfis pf
  where pf.user_id = auth.uid();
  v_nome := coalesce(nullif(trim(nome), ''), v_nome, 'Colega');

  v_reservas := v_reservas || jsonb_build_object(
    'user_id', auth.uid(),
    'nome',    v_nome,
    'em',      now()
  );

  v_dados := v_post.dados || jsonb_build_object('reservas', v_reservas);
  if v_vagas is not null and jsonb_array_length(v_reservas) >= v_vagas then
    v_dados := v_dados || jsonb_build_object('status', 'lotada');
  end if;

  update public.comunidade_posts
     set dados = v_dados
   where id = v_post.id;

  return v_dados;
end;
$$;

-- Aceitar um post de troca ou carona.
-- * troca:  marca dados.status = 'aceito' + aceito_por/aceito_nome/aceito_em.
--           Se já foi aceito por outra pessoa, recusa; se foi aceito por
--           quem está chamando, devolve o estado atual (idempotente).
-- * carona: equivale a comunidade_reservar_carona() (reserva uma vaga).
create or replace function public.comunidade_aceitar(post_id uuid, nome text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_categoria text;
  v_autor_id  uuid;
  v_post      public.comunidade_posts%rowtype;
  v_nome      text;
  v_dados     jsonb;
begin
  if auth.uid() is null then
    raise exception 'acesso negado' using errcode = '42501';
  end if;
  if not public.comunidade_pode_postar() then
    raise exception 'Sua conta está suspensa na Comunidade.' using errcode = '42501';
  end if;

  select p.categoria, p.autor_id into v_categoria, v_autor_id
  from public.comunidade_posts p
  where p.id = post_id;

  if not found then
    raise exception 'Post não encontrado.' using errcode = 'P0002';
  end if;
  if v_categoria not in ('troca', 'carona') then
    raise exception 'Este post não pode ser aceito.';
  end if;
  if v_autor_id = auth.uid() then
    raise exception 'Você não pode aceitar o próprio post.';
  end if;

  if v_categoria = 'carona' then
    return public.comunidade_reservar_carona(post_id, nome);
  end if;

  -- Troca: trava a linha e confere de novo, para duas pessoas aceitando
  -- ao mesmo tempo não passarem as duas.
  select p.* into v_post
  from public.comunidade_posts p
  where p.id = post_id
  for update;

  if v_post.dados ->> 'aceito_por' = auth.uid()::text then
    return v_post.dados;
  end if;
  if v_post.dados ->> 'status' = 'aceito'
     or v_post.dados ? 'aceito_por' then
    raise exception 'Essa troca já foi aceita por outra pessoa.';
  end if;

  select pf.nome into v_nome
  from public.comunidade_perfis pf
  where pf.user_id = auth.uid();
  v_nome := coalesce(nullif(trim(nome), ''), v_nome, 'Colega');

  v_dados := v_post.dados || jsonb_build_object(
    'status',      'aceito',
    'aceito_por',  auth.uid(),
    'aceito_nome', v_nome,
    'aceito_em',   now()
  );

  update public.comunidade_posts
     set dados = v_dados
   where id = v_post.id;

  return v_dados;
end;
$$;


-- Cancelar o próprio aceite de troca / reserva de carona (post de outro
-- colega: a RLS não deixa UPDATE direto, então também vai por RPC).
create or replace function public.comunidade_cancelar(post_id uuid, nome text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_post     public.comunidade_posts%rowtype;
  v_reservas jsonb;
  v_dados    jsonb;
begin
  if auth.uid() is null then
    raise exception 'acesso negado' using errcode = '42501';
  end if;

  select p.* into v_post
  from public.comunidade_posts p
  where p.id = post_id
  for update;

  if not found then
    raise exception 'Post não encontrado.' using errcode = 'P0002';
  end if;

  if v_post.categoria = 'troca' then
    if coalesce(v_post.dados ->> 'aceito_por', '') <> auth.uid()::text then
      raise exception 'Só quem aceitou pode cancelar o aceite.';
    end if;
    v_dados := (v_post.dados - 'aceito_por' - 'aceito_nome' - 'aceito_em')
      || jsonb_build_object('status', 'aberta');
  elsif v_post.categoria = 'carona' then
    v_reservas := case
      when jsonb_typeof(v_post.dados -> 'reservas') = 'array'
        then v_post.dados -> 'reservas'
      else '[]'::jsonb
    end;
    select coalesce(jsonb_agg(r), '[]'::jsonb) into v_reservas
    from jsonb_array_elements(v_reservas) r
    where coalesce(r ->> 'user_id', '') <> auth.uid()::text;
    v_dados := v_post.dados || jsonb_build_object(
      'reservas', v_reservas, 'status', 'aberta');
  else
    raise exception 'Este post não é troca nem carona.';
  end if;

  update public.comunidade_posts
     set dados = v_dados
   where id = v_post.id;

  return v_dados;
end;
$$;

-- Só quem está logado pode chamar; as checagens são dentro das funções.
revoke execute on function public.comunidade_aceitar(uuid, text)         from public, anon;
revoke execute on function public.comunidade_reservar_carona(uuid, text) from public, anon;
revoke execute on function public.comunidade_cancelar(uuid, text)         from public, anon;
grant  execute on function public.comunidade_aceitar(uuid, text)         to authenticated;
grant  execute on function public.comunidade_reservar_carona(uuid, text) to authenticated;
grant  execute on function public.comunidade_cancelar(uuid, text)         to authenticated;

-- ---------------------------------------------------------------- realtime
-- Feed e chat ao vivo: posts, comentários, reações e mensagens entram na
-- publicação do Supabase Realtime. O bloco do/exception torna cada linha
-- idempotente (rodar de novo não dá erro de "já está na publicação").
-- A RLS continua valendo no Realtime: só recebe quem pode ler a linha.
do $$
begin
  alter publication supabase_realtime add table public.comunidade_posts;
exception
  when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.comunidade_comentarios;
exception
  when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.comunidade_reacoes;
exception
  when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.comunidade_mensagens;
exception
  when duplicate_object then null;
end $$;

-- ---------------------------------------------------------------- v51
-- Foto nos posts/status (Storage) + tabela de status (stories 24h).
-- Aditivo e idempotente: rodar de novo não quebra nada.
insert into storage.buckets (id, name, public)
values ('comunidade', 'comunidade', true)
on conflict (id) do nothing;

drop policy if exists "comunidade fotos leitura publica" on storage.objects;
create policy "comunidade fotos leitura publica"
  on storage.objects for select
  using (bucket_id = 'comunidade');

drop policy if exists "comunidade fotos enviar na propria pasta" on storage.objects;
create policy "comunidade fotos enviar na propria pasta"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'comunidade'
    and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "comunidade fotos apagar a propria" on storage.objects;
create policy "comunidade fotos apagar a propria"
  on storage.objects for delete to authenticated
  using (bucket_id = 'comunidade'
    and (storage.foldername(name))[1] = auth.uid()::text);

create table if not exists public.comunidade_status (
  id uuid primary key default gen_random_uuid(),
  autor_id uuid not null references auth.users (id) on delete cascade,
  autor_nome text not null,
  autor_turma text,
  texto text not null default '',
  imagem text,
  fundo int not null default 0,
  created_at timestamptz not null default now()
);
alter table public.comunidade_status enable row level security;

drop policy if exists "comunidade status leitura" on public.comunidade_status;
create policy "comunidade status leitura"
  on public.comunidade_status for select to authenticated using (true);

drop policy if exists "comunidade status criar o proprio" on public.comunidade_status;
create policy "comunidade status criar o proprio"
  on public.comunidade_status for insert to authenticated
  with check (autor_id = auth.uid());

drop policy if exists "comunidade status apagar o proprio" on public.comunidade_status;
create policy "comunidade status apagar o proprio"
  on public.comunidade_status for delete to authenticated
  using (autor_id = auth.uid());

do $$
begin
  alter publication supabase_realtime add table public.comunidade_status;
exception
  when duplicate_object then null;
end $$;
