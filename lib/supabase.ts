import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const chave = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

if (!url || !chave) {
  throw new Error("Faltam NEXT_PUBLIC_SUPABASE_URL e NEXT_PUBLIC_SUPABASE_ANON_KEY no arquivo .env.local");
}

// Teste no computador: com NEXT_PUBLIC_ROBOS_LOCAIS=1 (só no npm run dev), as chamadas aos robôs
// (".../functions/v1/ritmo-bi" etc.) vão para app/api/robo, que roda o mesmo código aqui mesmo.
// Login e banco continuam sendo o Supabase de verdade.
const robosLocais = process.env.NODE_ENV !== "production" && process.env.NEXT_PUBLIC_ROBOS_LOCAIS === "1";

const fetchDoApp: typeof fetch = (entrada, opcoes) => {
  const endereco = typeof entrada === "string" ? entrada : entrada instanceof URL ? entrada.href : entrada.url;
  const robo = robosLocais ? endereco.match(/\/functions\/v1\/([a-z-]+)(\?.*)?$/) : null;
  if (robo) return fetch(`/api/robo/${robo[1]}${robo[2] ?? ""}`, opcoes);
  return fetch(entrada, opcoes);
};

export const supabase = createClient(url, chave, { global: { fetch: fetchDoApp } });
