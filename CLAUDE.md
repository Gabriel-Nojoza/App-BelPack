# BelPack — app BIGO para o cliente BelPack Embalagens

Criado em 2026-11-30. **Iniciado em 2026-11-30** (passos 1 e 3 feitos; passo 2 feito: modelo 72c9f3df-aae9-4773-a715-a021b0a2ab5f,
robô SOLUCAO-N8N já é Contribuidor; passo 4 pendente). Ver NOTAS.md do projeto.

## Plano inicial (quando ele disse "vamos iniciar belpack")
1. Copiar o app de demonstração `C:\Users\gabri\solucao-demo` para esta pasta
   (sem `node_modules`, `.next`, `.git` e sem `.env.local` — segredos nunca vão para o git).
   Mesmo estilo, mesmas telas, mesmo nome BIGO.
2. Trocar o Power BI pelo do cliente (print em `referencias\power-bi-workspace.png`):
   - Workspace: **Z_BIGO_BELPACK** — id `13575d47-0f53-4a68-a4c4-4382dca85ab0` (desde 17/12/2026; antes BOT BELPACK MODELO, parado em 04/12)
   - Modelo semântico (dataset): **BELPACK_COMERCIAL_ROBO** — id `c015756e-5b30-47fc-bf23-17f68a139d19` (antes BELPACK_COMERCIAL 8774272d). Os robôs acham pelo nome se o id mudar de novo.
   - Chave: a mesma das outras empresas do Jairo (SOLUCAO-N8N não entra nesse workspace). No `.env.local`: `NOVO_PBI_*`.
3. Trocar o logo da barra do topo (o quadradinho ao lado de "BIGO") pelo logo da BelPack:
   `referencias\logo-belpack-original.png`.
4. Banco: novo projeto Supabase para a BelPack (não usar o "Portifolio" da demo).

## Decisão (01/12/2026): BelPack é a base do produto BIGO
- As tabelas e funções do banco usam o prefixo **`bigo_`** (antes `fca_`, herança do 1º cliente).
  O produto é o BIGO; FCA foi só o primeiro cliente. Próximos clientes saem DESTE código, não da demo.
- A FCA (congelada) e a demo continuam com `fca_`.

## Publicar os robôs (decisão de 01/12/2026: automático, sem copiar e colar no painel)
- Depois de mudar um robô em `supabase/functions/`, publicar com `npm run publicar -- <nome>` (ou `npm run publicar`
  para os 3). Usa a Supabase CLI com o `SUPABASE_ACCESS_TOKEN` do `.env.local` (token só de Edge Functions,
  projeto belpack, vence em 90 dias — por volta de 01/03/2027; quando vencer, gerar outro igual).
- Verify JWT: ritmo-bi e gerenciar-vendedores desligado; sincronizar-clientes ligado (o script já faz assim).
- Conferir depois: `curl -X POST .../functions/v1/ritmo-bi` sem login deve responder "Faça login de novo." (400).

## Duas empresas no mesmo app: BelPack e Nortão (decisão do Gabriel, 17/12/2026)
- Cada EQUIPE é de uma empresa (`bigo_equipes.empresa`, criado pelo `supabase/17-nortao.sql`): 1 a 4 = belpack; 5 a 8 (Pará) = nortao.
  O vendedor é da empresa da equipe dele. Equipe nova: o robô de cópia escolhe pela empresa onde ela vendeu nos últimos 15 dias.
- Modelos no workspace Z_BIGO_BELPACK: BELPACK_COMERCIAL_ROBO e NORTAO_NORTEPACK_ROBO (`09be64bd-f14b-4f9a-b1e4-aeb7d4a331f6`).
- **Nunca somar os dois modelos inteiros**: até 04/12/2026 eles têm os MESMOS pedidos. Sempre filtrar pelos vendedores da empresa.
- Vendedor e supervisor leem só o modelo da empresa deles. Diretoria e gerente têm o botão Todas / BelPack / Nortão.
- O código do cliente vale por empresa (chave `empresa, codcli`). A aprovação de crédito é uma só e mostra a empresa.
- Lucro e margem = medidas oficiais do BI (`[APP Lucro]` e lucro ÷ `[APP Venda bruta]`).
- O segredo `PBI_DATASET_ID` não é mais usado: os modelos ficam no código dos robôs.
- Teste do banco: `scripts/testar-banco-nortao.mjs`.

## Regras
- Responder em português do Brasil, de forma didática. O Gabriel não lê inglês.
- **Não mexer** em `C:\Users\gabri\fca` (congelado) nem em `C:\Users\gabri\solucao-demo` (só copiar dele).
- git com commit a cada etapa; **nunca dar push sem pedir**.
- Notas: `C:\Users\gabri\OneDrive\Desktop\claude\projetos\belpack\` (README.md e NOTAS.md),
  listar em `projetos\INDICE.md`, e registrar no `DIARIO.md`.
- Nunca apagar arquivos ou notas sem perguntar.
