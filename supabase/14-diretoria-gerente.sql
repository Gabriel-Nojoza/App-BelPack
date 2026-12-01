-- =====================================================================
-- BelPack (BIGO): perfis DIRETORIA e GERENTE
--
-- diretoria: vê a empresa toda (meta, curva do ano, gerentes, filiais,
--            supervisores, vendedores, fornecedores) com lucro e margem.
-- gerente:   as mesmas telas, só da gerência dele (codgerente = CODGERENTE
--            do Winthor), sem lucro e margem.
-- Os números vêm do Power BI na hora (robô ritmo-bi); estas telas não leem
-- as tabelas de clientes/títulos do banco, então as regras de segurança
-- (RLS) das outras tabelas não mudam.
--
-- Pode rodar mais de uma vez sem problema (SQL Editor > New query > Run).
-- =====================================================================

alter table public.bigo_perfis add column if not exists codgerente integer;

alter table public.bigo_perfis drop constraint if exists bigo_perfis_papel_check;
alter table public.bigo_perfis add constraint bigo_perfis_papel_check
  check (papel in ('vendedor', 'aprovador', 'supervisor', 'diretoria', 'gerente'));

alter table public.bigo_perfis drop constraint if exists bigo_perfis_gerente_tem_codigo;
alter table public.bigo_perfis add constraint bigo_perfis_gerente_tem_codigo
  check (papel <> 'gerente' or codgerente is not null);

-- Conferência: deve mostrar a regra nova com 'diretoria' e 'gerente'
select conname, pg_get_constraintdef(oid) as regra
from pg_constraint
where conrelid = 'public.bigo_perfis'::regclass and conname in ('bigo_perfis_papel_check', 'bigo_perfis_gerente_tem_codigo');
