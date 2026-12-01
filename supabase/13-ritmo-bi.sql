-- =====================================================================
-- Robô "ritmo-bi": guarda por 10 minutos a resposta do Power BI para cada combinação
-- de filtros (tela de Meta do vendedor e Meta por vendedor do supervisor).
-- Só o robô (chave secreta) lê e grava; o app não enxerga esta tabela.
-- Pode rodar de novo sem problema.
-- =====================================================================

create table if not exists public.bigo_ritmo_cache (
  chave     text primary key,          -- resumo (hash) de: vendedores + filtros + dia
  resposta  jsonb not null,
  criado_em timestamptz not null default now()
);

create index if not exists bigo_ritmo_cache_criado_em on public.bigo_ritmo_cache (criado_em);

alter table public.bigo_ritmo_cache enable row level security;
-- Sem nenhuma "policy": quem entra pelo app (anon / authenticated) não lê nem grava nada.
revoke all on public.bigo_ritmo_cache from anon, authenticated;

-- Conferência: deve mostrar "pronta" e "app_consegue_ler = false"
select 'pronta' as tabela,
       has_table_privilege('authenticated', 'public.bigo_ritmo_cache', 'select') as app_consegue_ler;
