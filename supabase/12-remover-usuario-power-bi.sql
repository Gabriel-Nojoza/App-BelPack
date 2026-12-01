-- =====================================================================
-- Remove o usuário de banco "powerbi_leitura" (primeira versão da ligação com o Power BI).
-- Rodar SÓ depois que o Power BI estiver funcionando pelo link (robô "creditos-bi").
-- Bancos novos não precisam disto: o usuário só existiu no teste da demonstração.
-- =====================================================================

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'powerbi_leitura') then
    revoke all on all tables in schema bi from powerbi_leitura;
    revoke usage on schema bi from powerbi_leitura;
    drop role powerbi_leitura;
  end if;
end $$;

select case when exists (select 1 from pg_roles where rolname = 'powerbi_leitura')
            then 'O usuário powerbi_leitura AINDA existe'
            else 'Pronto: o usuário powerbi_leitura foi removido' end as resultado;
