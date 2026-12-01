// =====================================================================
// Solução Inteligente: robô "creditos-bi" (Edge Function do Supabase)
//
// O "link de dados" do Power BI. O Power BI chama este link com uma chave
// e recebe a lista de pedidos de crédito do app (JSON). O Power BI NÃO entra no banco.
//
//   GET .../functions/v1/creditos-bi?tabela=creditos          -> um pedido por linha
//   GET .../functions/v1/creditos-bi?tabela=limite_previsto   -> limite do Winthor + aprovado e não lançado
//   Cabeçalho obrigatório:  x-chave: <a chave do segredo CHAVE_BI>
//
// Publicar com "Verify JWT" DESLIGADO (o Power BI não tem login do Supabase; quem protege é a chave).
// Segredo necessário: CHAVE_BI (40+ letras e números). Trocar a chave = trocar o segredo.
// Precisa do supabase/11-power-bi.sql rodado no banco.
// Sem bibliotecas (só fetch), para colar no editor do Supabase.
// =====================================================================

const TABELAS = {
  creditos: "bi_creditos",
  limite_previsto: "bi_limite_previsto",
};

const CHAVE_MINIMA = 32; // chave curta demais = robô desligado (evita chave fraca por engano)

// ---------------------------------------------------------------- chaves do Supabase
function prepararEnv(original) {
  const env = { ...original };
  // Projetos com as chaves novas do Supabase: a secreta vem em SUPABASE_SECRET_KEYS.
  if (!env.SUPABASE_SERVICE_ROLE_KEY && env.SUPABASE_SECRET_KEYS) {
    try {
      const chaves = JSON.parse(env.SUPABASE_SECRET_KEYS);
      env.SUPABASE_SERVICE_ROLE_KEY = chaves.default ?? Object.values(chaves)[0];
    } catch {
      // cai no erro de segredo faltando
    }
  }
  return env;
}

// Compara as chaves sem "vazar" pelo tempo de resposta quantas letras estão certas.
function chavesIguais(recebida, certa) {
  const a = new TextEncoder().encode(String(recebida ?? ""));
  const b = new TextEncoder().encode(String(certa ?? ""));
  let diferenca = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) diferenca |= (a[i] ?? 0) ^ b[i];
  return diferenca === 0;
}

// ---------------------------------------------------------------- o trabalho
// Separado da porta de entrada para poder ser testado fora do Supabase.
export async function responder(envOriginal, http, pedido) {
  const env = prepararEnv(envOriginal);
  const { metodo, chave, tabela } = pedido;

  if (metodo !== "GET") return { status: 405, json: { erro: "Use GET." } };

  const certa = env.CHAVE_BI ?? "";
  if (certa.length < CHAVE_MINIMA) {
    return { status: 503, json: { erro: `Robô sem chave: crie o segredo CHAVE_BI com ${CHAVE_MINIMA} ou mais caracteres.` } };
  }
  if (!chavesIguais(chave, certa)) return { status: 401, json: { erro: "Chave inválida." } };

  const nome = tabela || "creditos";
  const funcao = TABELAS[nome];
  if (!funcao) {
    return { status: 400, json: { erro: `Tabela desconhecida: use ${Object.keys(TABELAS).join(" ou ")}.` } };
  }
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    return { status: 500, json: { erro: "Faltam SUPABASE_URL / chave secreta no robô." } };
  }

  const r = await http(`${env.SUPABASE_URL}/rest/v1/rpc/${funcao}`, {
    method: "POST",
    headers: {
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
    },
    body: "{}",
  });
  const texto = await r.text();
  if (!r.ok) {
    return { status: 500, json: { erro: "O banco não respondeu. Confira se o 11-power-bi.sql foi rodado.", detalhe: texto.slice(0, 300) } };
  }
  let linhas;
  try {
    linhas = JSON.parse(texto);
  } catch {
    return { status: 500, json: { erro: "Resposta estranha do banco.", detalhe: texto.slice(0, 300) } };
  }
  return { status: 200, json: Array.isArray(linhas) ? linhas : [] };
}

// ---------------------------------------------------------------- porta de entrada (só no Supabase)
if (typeof Deno !== "undefined") {
  Deno.serve(async (req) => {
    const url = new URL(req.url);
    const r = await responder(Deno.env.toObject(), fetch, {
      metodo: req.method,
      chave: req.headers.get("x-chave"),
      tabela: url.searchParams.get("tabela"),
    });
    return new Response(JSON.stringify(r.json), {
      status: r.status,
      headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
    });
  });
}
