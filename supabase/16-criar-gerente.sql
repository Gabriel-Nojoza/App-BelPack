-- =====================================================================
-- BelPack (BIGO): criar o acesso do GERENTE
--
-- Antes de rodar:
--   1. Supabase > Authentication > Users > Add user > Create new user
--      e-mail: gerente@belpack.com   senha: (a que você escolher, 8+ caracteres)
--      marque "Auto Confirm User".
--   2. Rode este arquivo (SQL Editor > New query > Run).
--
-- Na BelPack o gerente é o Mardoni Cesar (CODGERENTE = 2 no Winthor).
-- O gerente vê as telas da diretoria só com as equipes da gerência dele, sem lucro e margem.
-- Pode rodar mais de uma vez sem problema.
-- =====================================================================

insert into public.bigo_perfis (id, nome, papel, codgerente, ativo)
select id, 'Mardoni Cesar', 'gerente', 2, true
from auth.users
where email = 'gerente@belpack.com'
on conflict (id) do update
  set nome = excluded.nome, papel = 'gerente', codgerente = excluded.codgerente, ativo = true;

-- Conferência: deve aparecer 1 linha com papel "gerente" e codgerente 2
select u.email, p.nome, p.papel, p.codgerente, p.ativo
from public.bigo_perfis p
join auth.users u on u.id = p.id
where p.papel = 'gerente';
