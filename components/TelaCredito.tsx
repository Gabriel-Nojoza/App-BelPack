"use client";

import { useState } from "react";
import Carteira from "./Carteira";
import MeusPedidos from "./MeusPedidos";
import v from "./vendedor.module.css";

// "Pedir crédito / limite" (cartão da Capa): a carteira com o saldo de cada cliente
// e o botão "Pedir", mais o histórico das solicitações enviadas para a aprovação.
export default function TelaCredito() {
  const [parte, setParte] = useState<"pedir" | "minhas">("pedir");
  return (
    <div>
      <div className={v.chips} role="group" aria-label="Crédito" style={{ marginTop: 18 }}>
        <button type="button" className={parte === "pedir" ? v.chipAtivo : v.chip} aria-pressed={parte === "pedir"} onClick={() => setParte("pedir")}>
          Pedir para um cliente
        </button>
        <button type="button" className={parte === "minhas" ? v.chipAtivo : v.chip} aria-pressed={parte === "minhas"} onClick={() => setParte("minhas")}>
          Minhas solicitações
        </button>
      </div>
      {parte === "pedir" ? <Carteira titulo="Pedir crédito ou limite" subtitulo="Escolha o cliente e toque em Pedir" /> : <MeusPedidos />}
    </div>
  );
}
