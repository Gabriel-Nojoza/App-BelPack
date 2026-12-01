"use client";

import { moeda } from "@/lib/formato";

type Props = {
  id: string;
  centavos: number;
  onChange: (centavos: number) => void;
};

// Campo de dinheiro "estilo banco": a pessoa digita só números
// e os centavos se ajeitam sozinhos. Digitar 5 0 0 0 vira R$ 50,00.
export default function CampoDinheiro({ id, centavos, onChange }: Props) {
  return (
    <input
      id={id}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      value={moeda(centavos / 100)}
      onChange={(e) => {
        const soNumeros = e.target.value.replace(/\D/g, "");
        onChange(Math.min(Number(soNumeros || "0"), 99999999999));
      }}
    />
  );
}
