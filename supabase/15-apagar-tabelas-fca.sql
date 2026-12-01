-- =====================================================================
-- BelPack (BIGO): APAGA as tabelas antigas com o nome "fca_"
--
-- Por quê: o app nasceu na FCA e as tabelas tinham o prefixo "fca_".
-- O produto é o BIGO, então o nome passou a ser "bigo_" (01/12/2026).
-- Este arquivo é só para o banco da BelPack, que foi criado com os nomes
-- antigos e ainda estava praticamente vazio (1 login de Aprovação, sem
-- pedidos de crédito e sem clientes copiados).
--
-- ORDEM:
--   1) rodar ESTE arquivo  (apaga as tabelas e funções fca_)
--   2) rodar supabase/00-instalar-banco-novo.sql  (cria tudo com bigo_)
--   3) o Claude devolve o perfil da Aprovação (o login continua existindo:
--      os usuários ficam no Authentication, que este arquivo NÃO mexe)
--
-- NÃO rodar num banco que já tenha dados de verdade (pedidos, clientes).
-- =====================================================================

drop table if exists
  public.fca_solicitacoes,
  public.fca_pedidos_abertos,
  public.fca_pedidos,
  public.fca_produtos_parados,
  public.fca_titulos,
  public.fca_vendas_dia,
  public.fca_clientes,
  public.fca_rcas,
  public.fca_equipes,
  public.fca_sincronizacoes,
  public.fca_ritmo_cache,
  public.fca_perfis
  cascade;

drop function if exists
  public.fca_resumo_capa(),
  public.fca_resumo_equipe(integer),
  public.fca_rcas_da_minha_equipe(),
  public.fca_meu_codsupervisor(),
  public.fca_meu_codusur(),
  public.fca_meu_papel(),
  public.fca_ao_criar_solicitacao(),
  public.fca_ao_decidir()
  cascade;

-- Conferência: não deve sobrar nenhuma tabela nem função com "fca_" (resultado vazio)
select 'tabela' as tipo, tablename as nome from pg_tables where schemaname = 'public' and tablename like 'fca\_%'
union all
select 'função', proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and proname like 'fca\_%';
