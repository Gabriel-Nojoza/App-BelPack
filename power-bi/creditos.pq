// Power BI > Página Inicial > Obter dados > Consulta em branco > Editor Avançado > colar tudo.
// Troque COLE-A-CHAVE-AQUI pela chave (segredo CHAVE_BI do Supabase). Renomeie a consulta para "Créditos do app".
let
    Chave = "COLE-A-CHAVE-AQUI",
    Endereco = "https://bawubmfgctumajansgpo.supabase.co/functions/v1",
    Fonte = Json.Document(Web.Contents(Endereco, [
        RelativePath = "creditos-bi",
        Query = [tabela = "creditos"],
        Headers = [#"x-chave" = Chave]
    ])),
    Colunas = {"id_pedido", "pedido_em", "data_pedido", "tipo", "situacao", "valor_pedido", "valor_aprovado",
               "codcli", "cliente", "codusur", "vendedor", "codsupervisor", "supervisor", "aprovador",
               "decidido_em", "lancado_em", "horas_ate_decidir", "num_pedido", "valor_do_pedido_de_venda",
               "nf", "motivo_recusa", "observacao"},
    Tabela = Table.FromRecords(Fonte, Colunas, MissingField.UseNull),
    Tipos = Table.TransformColumnTypes(Tabela, {
        {"id_pedido", Int64.Type}, {"pedido_em", type datetime}, {"data_pedido", type date},
        {"tipo", type text}, {"situacao", type text},
        {"valor_pedido", Currency.Type}, {"valor_aprovado", Currency.Type},
        {"codcli", Int64.Type}, {"cliente", type text}, {"codusur", Int64.Type}, {"vendedor", type text},
        {"codsupervisor", Int64.Type}, {"supervisor", type text}, {"aprovador", type text},
        {"decidido_em", type datetime}, {"lancado_em", type datetime}, {"horas_ate_decidir", type number},
        {"num_pedido", type text}, {"valor_do_pedido_de_venda", Currency.Type},
        {"nf", type text}, {"motivo_recusa", type text}, {"observacao", type text}
    }, "en-US")
in
    Tipos
