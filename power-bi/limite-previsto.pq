// Power BI > Página Inicial > Obter dados > Consulta em branco > Editor Avançado > colar tudo.
// Troque COLE-A-CHAVE-AQUI pela chave (segredo CHAVE_BI do Supabase). Renomeie a consulta para "Limite previsto".
let
    Chave = "COLE-A-CHAVE-AQUI",
    Endereco = "https://bawubmfgctumajansgpo.supabase.co/functions/v1",
    Fonte = Json.Document(Web.Contents(Endereco, [
        RelativePath = "creditos-bi",
        Query = [tabela = "limite_previsto"],
        Headers = [#"x-chave" = Chave]
    ])),
    Colunas = {"codcli", "cliente", "codusur", "limite_winthor", "em_aberto", "disponivel_winthor",
               "limite_a_lancar", "credito_a_lancar", "limite_previsto", "pedidos_aguardando", "winthor_copiado_em"},
    Tabela = Table.FromRecords(Fonte, Colunas, MissingField.UseNull),
    Tipos = Table.TransformColumnTypes(Tabela, {
        {"codcli", Int64.Type}, {"cliente", type text}, {"codusur", Int64.Type},
        {"limite_winthor", Currency.Type}, {"em_aberto", Currency.Type}, {"disponivel_winthor", Currency.Type},
        {"limite_a_lancar", Currency.Type}, {"credito_a_lancar", Currency.Type}, {"limite_previsto", Currency.Type},
        {"pedidos_aguardando", Int64.Type}, {"winthor_copiado_em", type datetime}
    }, "en-US")
in
    Tipos
