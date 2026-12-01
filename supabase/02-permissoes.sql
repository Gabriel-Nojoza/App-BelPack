-- =====================================================================
-- Solução Inteligente (demonstração): PERMISSÕES do banco
--
-- Projetos Supabase novos podem vir sem "Grant API access to new tables
-- automatically". Aí o robô (chave service_role) recebe "permission denied".
-- Este arquivo dá a cada um só o que precisa:
--   service_role (os robôs): tudo, porque é ele que copia do Power BI;
--   authenticated (quem fez login): só usar as funções de segurança/resumo
--     (o que cada um pode ver continua definido pelo RLS e pelos GRANTs do 00).
-- Pode rodar mais de uma vez.
-- =====================================================================

grant usage on schema public to anon, authenticated, service_role;

-- Robôs
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;

-- Quem fez login: as funções usadas pela segurança (RLS) e pelas telas
grant execute on function public.fca_meu_papel() to authenticated;
grant execute on function public.fca_meu_codusur() to authenticated;
grant execute on function public.fca_meu_codsupervisor() to authenticated;
grant execute on function public.fca_rcas_da_minha_equipe() to authenticated;
grant execute on function public.fca_resumo_equipe(integer) to authenticated;
grant execute on function public.fca_resumo_capa() to authenticated;

-- Pedido de crédito (o id é gerado sozinho)
grant usage on all sequences in schema public to authenticated;

-- Conferência: o robô agora consegue ler a tabela de perfis
select count(*) as perfis from public.fca_perfis;
