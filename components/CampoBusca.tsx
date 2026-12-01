"use client";

// Barra de busca igual à da tela de Clientes ("Buscar por nome, código ou cidade").
import { Search } from "lucide-react";
import { normalizar } from "@/lib/formato";
import styles from "./clientes.module.css";

export function CampoBusca({ valor, onMudar, texto, rotulo }: { valor: string; onMudar: (v: string) => void; texto: string; rotulo: string }) {
  return (
    <label className={styles.busca}>
      <Search size={18} aria-hidden="true" />
      <input type="search" placeholder={texto} aria-label={rotulo} value={valor} onChange={(e) => onMudar(e.target.value)} />
    </label>
  );
}

// O termo bate com o código (ou número) ou com algum dos textos? Sem acento e sem maiúscula.
export function bate(busca: string, codigos: (number | string | null | undefined)[], textos: (string | null | undefined)[]): boolean {
  const termo = normalizar(busca.trim());
  if (!termo) return true;
  if (codigos.some((c) => c !== null && c !== undefined && String(c).includes(termo))) return true;
  return normalizar(textos.filter(Boolean).join(" ")).includes(termo);
}
