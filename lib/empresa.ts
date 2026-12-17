// As duas empresas do app: BelPack e Nortão. A empresa de quem entrou é a da equipe dele (banco: 17-nortao.sql).
// Aprovadora, diretoria e gerente trabalham com as duas.
import { MARCA } from "./marca";
import { supabase } from "./supabase";

export type CodEmpresa = "belpack" | "nortao";
export type EmpresaDoApp = { cod: CodEmpresa; nome: string };

// "fala" = como a empresa se apresenta ao cliente no WhatsApp
const EMPRESAS: Record<CodEmpresa, { nome: string; fala: string }> = {
  belpack: { nome: "BelPack", fala: MARCA.empresa },
  nortao: { nome: "Nortão", fala: "Nortão" },
};
const ehEmpresa = (x: unknown): x is CodEmpresa => x === "belpack" || x === "nortao";
export const nomeDaEmpresa = (cod: unknown) => (ehEmpresa(cod) ? EMPRESAS[cod].nome : null);

let atual: CodEmpresa = "belpack";

// Chamada uma vez depois do login. null = trabalha com as duas (ou o 17-nortao.sql ainda não foi rodado)
export async function carregarMinhaEmpresa(): Promise<CodEmpresa | null> {
  const { data } = await supabase.rpc("bigo_minha_empresa");
  if (!ehEmpresa(data)) return null;
  atual = data;
  return data;
}

// "Olá! Aqui é da ..."
export const quemFala = () => EMPRESAS[atual].fala;
