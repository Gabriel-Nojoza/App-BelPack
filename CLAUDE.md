# BelPack — app BIGO para o cliente BelPack Embalagens

Criado em 2026-11-30. **Iniciado em 2026-11-30** (passos 1 e 3 feitos; passo 2 feito: modelo 81072f35-ee69-490e-97bc-b0fbf94da787,
robô SOLUCAO-N8N já é Contribuidor; passo 4 pendente). Ver NOTAS.md do projeto.

## Plano inicial (quando ele disse "vamos iniciar belpack")
1. Copiar o app de demonstração `C:\Users\gabri\solucao-demo` para esta pasta
   (sem `node_modules`, `.next`, `.git` e sem `.env.local` — segredos nunca vão para o git).
   Mesmo estilo, mesmas telas, mesmo nome BIGO.
2. Trocar o Power BI pelo do cliente (print em `referencias\power-bi-workspace.png`):
   - Workspace: **BOT BELPACK MODELO** — id `9be2e484-5b9b-4230-803b-4af37d70db9d`
   - Modelo semântico (dataset): **BELPACK_COMERCIAL** — id `81072f35-ee69-490e-97bc-b0fbf94da787`
     (abrir o modelo no Power BI e copiar da barra de endereço).
   - O robô (service principal) precisa ter acesso a esse workspace.
3. Trocar o logo da barra do topo (o quadradinho ao lado de "BIGO") pelo logo da BelPack:
   `referencias\logo-belpack-original.png`.
4. Banco: novo projeto Supabase para a BelPack (não usar o "Portifolio" da demo).

## Regras
- Responder em português do Brasil, de forma didática. O Gabriel não lê inglês.
- **Não mexer** em `C:\Users\gabri\fca` (congelado) nem em `C:\Users\gabri\solucao-demo` (só copiar dele).
- git com commit a cada etapa; **nunca dar push sem pedir**.
- Notas: `C:\Users\gabri\OneDrive\Desktop\claude\projetos\belpack\` (README.md e NOTAS.md),
  listar em `projetos\INDICE.md`, e registrar no `DIARIO.md`.
- Nunca apagar arquivos ou notas sem perguntar.
