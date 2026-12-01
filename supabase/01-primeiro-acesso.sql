-- =====================================================================
-- Solução Inteligente (demonstração): PRIMEIRO ACESSO (a aprovadora)
--
-- O primeiro login precisa ser criado à mão; os outros (Carlos, Sandra...)
-- a aprovadora cria pela tela "Acessos" do app.
--
-- Antes de rodar:
--   Supabase > Authentication > Users > Add user > Create new user
--   E-mail: aprovacao@demo.solucaointeligente.com   (ou outro que você preferir)
--   Senha:  a que você quiser (guarde com você)
--   Marque "Auto Confirm User"
-- Se usar outro e-mail, troque abaixo.
-- =====================================================================

insert into public.fca_perfis (id, nome, papel, codusur, ativo)
select id, 'Aprovação (demonstração)', 'aprovador', null, true
from auth.users
where email = 'aprovacao@demo.solucaointeligente.com'
returning nome, papel;
-- Deve mostrar 1 linha. Se não mostrar nada, o e-mail não bate com o que foi criado em Users.
