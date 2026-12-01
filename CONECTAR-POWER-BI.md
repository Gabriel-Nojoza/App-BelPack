# Power BI: os pedidos de crédito do app no relatório

O Power BI chama um **link de dados** (o robô `creditos-bi`) com uma **chave** e recebe os pedidos de crédito.
Ele não entra no banco: não precisa de certificado, de usuário de banco nem de gateway.
A cada atualização agendada (ex.: 7:30, 12:30, 14:00, 16:30) ele busca tudo até aquele momento.

| Tabela | O que tem |
|---|---|
| `creditos` | Um pedido por linha: data, tipo, situação, valor pedido e aprovado, cliente, vendedor, supervisor, aprovador, horas até decidir, motivo da recusa |
| `limite_previsto` | Por cliente com pedido: limite do Winthor + aprovado e ainda não lançado = limite que vai valer |

## 1. No Supabase (uma vez por empresa)
1. **SQL Editor** > colar `supabase/11-power-bi.sql` > Run. A conferência mostra quantas linhas cada tabela tem
   e `app_consegue_chamar = false` (o app não consegue usar as funções do Power BI).
2. **Edge Functions > Secrets** > novo segredo `CHAVE_BI` = uma chave de **40 letras e números** (gerar, não inventar).
   Guardar a chave no gerenciador de senhas. **Não salvar em arquivo nem mandar por WhatsApp/e-mail.**
3. **Edge Functions > Deploy a new function > Via Editor** > nome `creditos-bi` > colar
   `supabase/functions/creditos-bi/index.ts` > Deploy.
4. Na função > **Details** > **Verify JWT** = **desligado** > Save. (Quem protege é a chave.)

## 2. No Power BI Desktop
Para cada tabela:
1. **Página Inicial > Obter dados > Consulta em branco**.
2. **Editor Avançado** > apagar tudo > colar o arquivo `power-bi/creditos.pq` (ou `power-bi/limite-previsto.pq`).
3. Trocar `COLE-A-CHAVE-AQUI` pela chave > Concluído.
4. Se perguntar o tipo de acesso ao link: **Anônimo** > Conectar. (A chave vai no cabeçalho, não no login.)
5. Renomear a consulta ("Créditos do app" / "Limite previsto") > **Fechar e Aplicar**.
6. Relacionar com o modelo do Winthor por `codcli` (cliente) e `codusur` (vendedor).

## 3. No Power BI online (depois de publicar)
Configurações do modelo semântico > **Credenciais da fonte de dados** > a fonte `...supabase.co/functions/v1` >
Editar credenciais > **Anônimo** > marcar **"Ignorar conexão de teste"** > Entrar.
Não precisa de gateway para essa fonte. A atualização agendada que já existe passa a trazer os créditos.

## Se der erro
| Mensagem | O que fazer |
|---|---|
| `Chave inválida` (401) | A chave do Power BI está diferente do segredo `CHAVE_BI` |
| `Robô sem chave` (503) | Falta o segredo `CHAVE_BI` (ou tem menos de 32 caracteres) |
| `O banco não respondeu` (500) | Rodar o `supabase/11-power-bi.sql` |
| 401 com "JWT" na mensagem | Desligar o **Verify JWT** da função |

## Trocar a chave (se vazar ou alguém sair da empresa)
Supabase > Edge Functions > Secrets > editar `CHAVE_BI` > e trocar a chave nas 2 consultas do Power BI.
A chave antiga para de funcionar na hora.

## Outra empresa
Mesmos passos no Supabase dela; nas consultas, trocar o `Endereco` pelo do projeto dela
(`https://<código-do-projeto>.supabase.co/functions/v1`) e usar a chave dela.
