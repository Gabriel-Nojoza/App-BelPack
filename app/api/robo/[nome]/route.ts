// =====================================================================
// SÓ NO COMPUTADOR (npm run dev): roda os robôs do Supabase aqui mesmo, para testar o app
// inteiro sem publicar nada. O app manda as chamadas para cá quando o .env.local tem
// NEXT_PUBLIC_ROBOS_LOCAIS=1 (ver lib/supabase.ts).
//
// Precisa no .env.local: as chaves PBI_* e a SUPABASE_SERVICE_ROLE_KEY (a chave secreta,
// que no Supabase de verdade fica nos "Secrets"; aqui fica só no seu computador, fora do git).
// No servidor (npm run build / start) esta rota responde 404.
// =====================================================================
import { responder as ritmoBi } from "@/supabase/functions/ritmo-bi/index";
import { gerenciar } from "@/supabase/functions/gerenciar-vendedores/index";
import { sincronizar } from "@/supabase/functions/sincronizar-clientes/index";

const ligado = () => process.env.NODE_ENV !== "production" && process.env.NEXT_PUBLIC_ROBOS_LOCAIS === "1";

// Os mesmos nomes que o Supabase entrega aos robôs
function envDosRobos(): Record<string, string | undefined> {
  return {
    ...process.env,
    SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  };
}

// Um robô chamando outro (o de acessos chama o de cópia): roda aqui também
async function httpLocal(url: RequestInfo | URL, opcoes?: RequestInit): Promise<Response> {
  const endereco = String(url);
  if (endereco.includes("/functions/v1/sincronizar-clientes")) {
    const r = await sincronizar(envDosRobos(), { http: httpLocal, forcar: endereco.includes("forcar=1") });
    return Response.json(r, { status: r.status === "erro" ? 500 : 200 });
  }
  return fetch(url, opcoes);
}

export async function POST(request: Request, { params }: { params: Promise<{ nome: string }> }) {
  if (!ligado()) return new Response("Não encontrado", { status: 404 });
  const { nome } = await params;
  let corpo: unknown = null;
  try {
    corpo = await request.json();
  } catch {
    corpo = null;
  }
  const authorization = request.headers.get("authorization");
  const env = envDosRobos();

  if (nome === "ritmo-bi") {
    const r = await ritmoBi(env, httpLocal, { authorization, corpo });
    return Response.json(r.json, { status: r.status });
  }
  if (nome === "gerenciar-vendedores") {
    const r = await gerenciar(env, { http: httpLocal, authorization, corpo });
    return Response.json(r.json, { status: r.status });
  }
  if (nome === "sincronizar-clientes") {
    const forcar = new URL(request.url).searchParams.get("forcar") === "1";
    const r = await sincronizar(env, { http: httpLocal, forcar });
    return Response.json(r, { status: r.status === "erro" ? 500 : 200 });
  }
  return Response.json({ erro: `Robô ${nome} não existe aqui.` }, { status: 404 });
}
