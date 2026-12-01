-- =====================================================================
-- Power BI: os pedidos de crédito do app num "link de dados"
--
-- O Power BI NÃO entra no banco. Ele chama o robô "creditos-bi" (Edge Function)
-- com uma chave, e o robô devolve só o que estas 2 visões mostram:
--   bi.creditos         -> cada pedido de crédito/limite, com vendedor, supervisor e decisão
--   bi.limite_previsto  -> limite do Winthor + o que foi aprovado no app e ainda não foi lançado
--
-- Este arquivo cria a pasta "bi", as 2 visões e 2 funções que só o robô (service_role) pode usar.
-- Pode rodar de novo quantas vezes quiser.
-- =====================================================================

create schema if not exists bi;
revoke all on schema bi from public;

-- ---------------------------------------------------------------------
-- 1. Cada pedido de crédito / aumento de limite
-- ---------------------------------------------------------------------
drop view if exists bi.creditos;
create view bi.creditos as
select
  s.id                                                         as id_pedido,
  (s.criado_em at time zone 'America/Sao_Paulo')               as pedido_em,
  (s.criado_em at time zone 'America/Sao_Paulo')::date         as data_pedido,
  case s.tipo when 'credito' then 'Crédito' else 'Aumento de limite' end as tipo,
  case s.status
    when 'pendente' then 'Aguardando'
    when 'aprovado' then 'Aprovado (falta lançar)'
    when 'lancado'  then 'Lançado no Winthor'
    when 'recusado' then 'Recusado'
  end                                                          as situacao,
  s.valor                                                      as valor_pedido,
  s.valor_aprovado,
  c.codcli,
  c.nome                                                       as cliente,
  coalesce(v.codusur, c.codusur)                               as codusur,
  v.nome                                                       as vendedor,
  r.codsupervisor,
  e.nome                                                       as supervisor,
  a.nome                                                       as aprovador,
  (s.decidido_em at time zone 'America/Sao_Paulo')             as decidido_em,
  (s.lancado_em  at time zone 'America/Sao_Paulo')             as lancado_em,
  round((extract(epoch from (s.decidido_em - s.criado_em)) / 3600)::numeric, 1) as horas_ate_decidir,
  s.num_pedido,
  s.valor_pedido                                               as valor_do_pedido_de_venda,
  s.nf,
  s.motivo                                                     as motivo_recusa,
  s.observacao
from public.bigo_solicitacoes s
join public.bigo_clientes c       on c.codcli = s.codcli
left join public.bigo_perfis v    on v.id = s.vendedor_id
left join public.bigo_perfis a    on a.id = s.aprovador_id
left join public.bigo_rcas r      on r.codusur = coalesce(v.codusur, c.codusur)
left join public.bigo_equipes e   on e.codsupervisor = r.codsupervisor;

-- ---------------------------------------------------------------------
-- 2. Limite que vai valer: Winthor + aprovado no app e ainda não lançado
--    (só clientes que têm algum pedido no app; o resto já está no Winthor)
-- ---------------------------------------------------------------------
drop view if exists bi.limite_previsto;
create view bi.limite_previsto as
select
  c.codcli,
  c.nome                                                       as cliente,
  c.codusur,
  c.limite                                                     as limite_winthor,
  c.em_aberto,
  c.disponivel                                                 as disponivel_winthor,
  coalesce(sum(s.valor_aprovado) filter (where s.status = 'aprovado' and s.tipo = 'limite'), 0)  as limite_a_lancar,
  coalesce(sum(s.valor_aprovado) filter (where s.status = 'aprovado' and s.tipo = 'credito'), 0) as credito_a_lancar,
  c.limite + coalesce(sum(s.valor_aprovado) filter (where s.status = 'aprovado' and s.tipo = 'limite'), 0) as limite_previsto,
  count(*) filter (where s.status = 'pendente')                as pedidos_aguardando,
  (c.atualizado_em at time zone 'America/Sao_Paulo')           as winthor_copiado_em
from public.bigo_clientes c
join public.bigo_solicitacoes s on s.codcli = c.codcli
group by c.codcli;

-- ---------------------------------------------------------------------
-- 3. Funções que o robô chama. Devolvem a visão inteira num JSON só
--    (assim não esbarra no limite de 1000 linhas da API).
--    Só o service_role (a chave mestra, que fica no robô) pode chamar.
-- ---------------------------------------------------------------------
create or replace function public.bi_creditos() returns json
language sql stable security definer set search_path = ''
as $$
  select coalesce(json_agg(c order by c.id_pedido), '[]'::json) from bi.creditos c
$$;

create or replace function public.bi_limite_previsto() returns json
language sql stable security definer set search_path = ''
as $$
  select coalesce(json_agg(l order by l.codcli), '[]'::json) from bi.limite_previsto l
$$;

revoke all on function public.bi_creditos()        from public, anon, authenticated;
revoke all on function public.bi_limite_previsto() from public, anon, authenticated;
grant execute on function public.bi_creditos()        to service_role;
grant execute on function public.bi_limite_previsto() to service_role;

-- Conferência: quantas linhas cada visão tem e se o app (anon/authenticated) está bloqueado.
select 'bi.creditos' as visao, json_array_length(public.bi_creditos()) as linhas,
       has_function_privilege('anon', 'public.bi_creditos()', 'execute') as app_consegue_chamar
union all
select 'bi.limite_previsto', json_array_length(public.bi_limite_previsto()),
       has_function_privilege('anon', 'public.bi_limite_previsto()', 'execute');
