// =====================================================================
// Descobrir o que a chave do Power BI enxerga (workspaces, modelos, tabelas)
//
// Só LÊ. Não muda nada no Power BI e não mostra nenhuma senha.
//
// Como rodar (na pasta do projeto):
//   1) Lista os workspaces e os conjuntos de dados (datasets):
//        node --env-file=.env.local scripts/powerbi-descobrir.mjs
//   2) Lista as tabelas e colunas de um dataset:
//        node --env-file=.env.local scripts/powerbi-descobrir.mjs <dataset-id>
//   3) Mostra 5 linhas de exemplo de uma tabela:
//        node --env-file=.env.local scripts/powerbi-descobrir.mjs <dataset-id> "Nome da Tabela"
//
// Precisa no .env.local: PBI_TENANT_ID, PBI_CLIENT_ID e PBI_CLIENT_SECRET.
// =====================================================================

const API = "https://api.powerbi.com/v1.0/myorg";
const { PBI_TENANT_ID, PBI_CLIENT_ID, PBI_CLIENT_SECRET } = process.env;

if (!PBI_TENANT_ID || !PBI_CLIENT_ID || !PBI_CLIENT_SECRET) {
  console.error("Faltam PBI_TENANT_ID, PBI_CLIENT_ID ou PBI_CLIENT_SECRET no .env.local.");
  process.exit(1);
}

// 1) Pede um "crachá" (token) à Microsoft usando a chave do aplicativo.
async function pegarToken() {
  const corpo = new URLSearchParams({
    grant_type: "client_credentials",
    client_id: PBI_CLIENT_ID,
    client_secret: PBI_CLIENT_SECRET,
    scope: "https://analysis.windows.net/powerbi/api/.default",
  });
  const r = await fetch(`https://login.microsoftonline.com/${PBI_TENANT_ID}/oauth2/v2.0/token`, {
    method: "POST",
    body: corpo,
  });
  const json = await r.json();
  if (!r.ok) throw new Error(`A Microsoft recusou a chave: ${json.error_description ?? json.error}`);
  return json.access_token;
}

async function chamar(token, caminho, opcoes = {}) {
  const r = await fetch(API + caminho, {
    ...opcoes,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
  });
  const texto = await r.text();
  if (!r.ok) throw new Error(`Power BI respondeu ${r.status} em ${caminho}: ${texto.slice(0, 400)}`);
  return texto ? JSON.parse(texto) : {};
}

// Roda uma consulta DAX (a "linguagem de pergunta" do Power BI) e devolve as linhas.
async function consultar(token, datasetId, dax) {
  const json = await chamar(token, `/datasets/${datasetId}/executeQueries`, {
    method: "POST",
    body: JSON.stringify({ queries: [{ query: dax }], serializerSettings: { includeNulls: true } }),
  });
  return json.results?.[0]?.tables?.[0]?.rows ?? [];
}

const [datasetId, tabela] = process.argv.slice(2);
const token = await pegarToken();
console.log("Chave aceita pela Microsoft.\n");

if (!datasetId) {
  const { value: workspaces } = await chamar(token, "/groups");
  if (workspaces.length === 0) console.log("A chave não enxerga nenhum workspace.");
  for (const w of workspaces) {
    console.log(`WORKSPACE: ${w.name}  (id ${w.id})`);
    const { value: datasets } = await chamar(token, `/groups/${w.id}/datasets`);
    for (const d of datasets) console.log(`   dataset: ${d.name}  (id ${d.id})`);
    if (datasets.length === 0) console.log("   (sem datasets)");
  }
  console.log("\nAgora rode de novo passando o id do dataset dos clientes.");
} else if (!tabela) {
  // COLUMNSTATISTICS lista todas as colunas de todas as tabelas (funciona só com permissão de leitura).
  const linhas = await consultar(token, datasetId, "EVALUATE COLUMNSTATISTICS()");
  const porTabela = new Map();
  for (const l of linhas) {
    const t = l["[Table Name]"];
    if (!porTabela.has(t)) porTabela.set(t, []);
    porTabela.get(t).push(`${l["[Column Name]"]} (${l["[Cardinality]"]} valores)`);
  }
  for (const [t, colunas] of porTabela) {
    if (t.startsWith("DateTableTemplate") || t.startsWith("LocalDateTable")) continue;
    console.log(`TABELA: ${t}`);
    for (const c of colunas) if (!c.startsWith("RowNumber")) console.log(`   - ${c}`);
  }
} else {
  const nome = tabela.replace(/'/g, "''");
  const linhas = await consultar(token, datasetId, `EVALUATE TOPN(5, '${nome}')`);
  console.log(JSON.stringify(linhas, null, 2));
}
