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
