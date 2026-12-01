-- =====================================================================
-- BelPack (BIGO): agenda o robô "sincronizar-clientes" a cada 15 minutos
-- das 07:00 às 20:45 (horário de Fortaleza). O cron do Supabase usa UTC:
-- "10-23" em UTC = 07h às 20h em Fortaleza.
--
-- ANTES DE RODAR: troque COLE-A-ANON-KEY pela NEXT_PUBLIC_SUPABASE_ANON_KEY
-- do .env.local (é a chave pública, a mesma que o app já usa).
-- Uma cópia já preenchida fica em supabase/local/ (fora do git).
-- =====================================================================

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- Se já existir um agendamento com esse nome, troca pelo novo
select cron.unschedule('belpack-sincronizar-clientes')
where exists (select 1 from cron.job where jobname = 'belpack-sincronizar-clientes');

select cron.schedule(
  'belpack-sincronizar-clientes',
  '*/15 10-23 * * *',
  $$
  select net.http_post(
    url := 'https://vmknslgcchpaqjtwogyt.supabase.co/functions/v1/sincronizar-clientes',
    headers := '{"Content-Type": "application/json", "Authorization": "Bearer COLE-A-ANON-KEY"}'::jsonb,
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
  $$
);

-- Conferir depois:
--   select * from cron.job;                                                -- o agendamento
--   select status, clientes, mensagem, iniciado_em
--     from public.bigo_sincronizacoes order by id desc limit 10;            -- o que o robô fez
