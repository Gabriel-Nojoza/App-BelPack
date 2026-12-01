import { redirect } from "next/navigation";

// Esta página só manda quem abre o endereço "/" para o login, não mostra nada.
// "instant = false" desliga a checagem de "navegação instantânea" do Next 16
// nesta rota: sem isso, o Next tenta pré-desenhar a página, esbarra no redirect
// e mostra um aviso no terminal (só em desenvolvimento).
export const instant = false;

export default function Inicio() {
  redirect("/login");
}
