"use client";

import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { CheckCircle2, AlertCircle, X } from "lucide-react";
import styles from "./avisos.module.css";

type Tipo = "sucesso" | "erro";
type Aviso = { id: number; texto: string; tipo: Tipo };

// O "contexto" deixa qualquer tela do app chamar mostrarAviso(...)
// sem precisar passar a função de componente em componente.
const ContextoAvisos = createContext<(texto: string, tipo?: Tipo) => void>(() => {});

export function useAviso() {
  return useContext(ContextoAvisos);
}

export function AvisosProvider({ children }: { children: ReactNode }) {
  const [avisos, setAvisos] = useState<Aviso[]>([]);

  const fechar = useCallback((id: number) => {
    setAvisos((lista) => lista.filter((a) => a.id !== id));
  }, []);

  const mostrar = useCallback(
    (texto: string, tipo: Tipo = "sucesso") => {
      const id = Date.now() + Math.random();
      setAvisos((lista) => [...lista, { id, texto, tipo }]);
      setTimeout(() => fechar(id), 4500); // some sozinho depois de 4,5 s
    },
    [fechar]
  );

  return (
    <ContextoAvisos.Provider value={mostrar}>
      {children}
      <div className={styles.pilha} aria-live="polite">
        {avisos.map((a) => (
          <div key={a.id} className={a.tipo === "sucesso" ? styles.sucesso : styles.falha} role="status">
            {a.tipo === "sucesso" ? <CheckCircle2 size={20} /> : <AlertCircle size={20} />}
            <span>{a.texto}</span>
            <button type="button" aria-label="Fechar aviso" onClick={() => fechar(a.id)}>
              <X size={16} />
            </button>
          </div>
        ))}
      </div>
    </ContextoAvisos.Provider>
  );
}
