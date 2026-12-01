"use client";

import { useState, type FormEvent } from "react";
import { Receipt, TrendingUp, X, Send } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { moeda } from "@/lib/formato";
import { useAviso } from "./Avisos";
import CampoDinheiro from "./CampoDinheiro";
import styles from "./modal.module.css";

type Props = {
  cliente: {
    codcli: number;
    nome: string;
    fantasia: string | null;
    disponivel: number;
    credito: number;
  };
  onFechar: () => void;
  onEnviado: () => void;
};

export default function ModalPedido({ cliente, onFechar, onEnviado }: Props) {
  const mostrarAviso = useAviso();
  const [tipo, setTipo] = useState<"credito" | "limite">("credito");
  const [valor, setValor] = useState(0); // em centavos
  const [numPedido, setNumPedido] = useState("");
  const [valorPedido, setValorPedido] = useState(0); // em centavos
  const [nf, setNf] = useState("");
  const [observacao, setObservacao] = useState("");
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);

  const nome = cliente.fantasia ?? cliente.nome;

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    setErro("");

    if (valor <= 0) {
      setErro("Digite o valor que você está pedindo.");
      return;
    }
    if (tipo === "credito" && numPedido.trim() === "") {
      setErro("Crédito no pedido precisa do número do pedido.");
      return;
    }

    setEnviando(true);

    // O banco preenche sozinho: quem pediu, a hora e o status "pendente".
    const { error } = await supabase.from("bigo_solicitacoes").insert({
      codcli: cliente.codcli,
      tipo,
      valor: valor / 100,
      num_pedido: tipo === "credito" ? numPedido.trim() : null,
      valor_pedido: tipo === "credito" && valorPedido > 0 ? valorPedido / 100 : null,
      nf: nf.trim() || null,
      observacao: observacao.trim() || null,
    });

    setEnviando(false);

    if (error) {
      setErro("Não foi possível enviar o pedido. Tente de novo.");
      return;
    }

    mostrarAviso(`Pedido de ${moeda(valor / 100)} para ${nome} enviado para aprovação.`);
    onEnviado();
  }

  return (
    <div className={styles.fundo} onClick={onFechar}>
      <form
        className={styles.janela}
        role="dialog"
        aria-modal="true"
        aria-labelledby="titulo-pedido"
        onSubmit={enviar}
        onClick={(e) => e.stopPropagation()}
        noValidate
      >
        <div className={styles.topo}>
          <div>
            <h2 id="titulo-pedido">Novo pedido de crédito</h2>
            <p>
              {nome} · Cód. {cliente.codcli}
            </p>
          </div>
          <button type="button" className={styles.fechar} aria-label="Fechar" onClick={onFechar}>
            <X size={20} />
          </button>
        </div>

        <div className={styles.saldos}>
          <div>
            <span>Disponível</span>
            <strong style={{ color: cliente.disponivel < 0 ? "var(--perigo)" : undefined }}>
              {moeda(cliente.disponivel)}
            </strong>
          </div>
          <div>
            <span>Crédito do cliente</span>
            <strong>{moeda(cliente.credito)}</strong>
          </div>
        </div>

        <p className={styles.rotulo}>Tipo de pedido</p>
        <div className={styles.tipos}>
          <button
            type="button"
            className={tipo === "credito" ? styles.tipoAtivo : styles.tipo}
            aria-pressed={tipo === "credito"}
            onClick={() => setTipo("credito")}
          >
            <Receipt size={20} />
            <span>
              <strong>Crédito no pedido</strong>
              <small>Abater num pedido</small>
            </span>
          </button>
          <button
            type="button"
            className={tipo === "limite" ? styles.tipoAtivo : styles.tipo}
            aria-pressed={tipo === "limite"}
            onClick={() => setTipo("limite")}
          >
            <TrendingUp size={20} />
            <span>
              <strong>Aumento de limite</strong>
              <small>Mais limite ao cliente</small>
            </span>
          </button>
        </div>

        {/* O rótulo muda conforme o tipo, para não confundir com o "valor total do pedido" lá embaixo */}
        <label htmlFor="valor" className={styles.rotulo}>
          {tipo === "credito" ? "Quanto de crédito?" : "Quanto de limite a mais?"}
        </label>
        <CampoDinheiro id="valor" centavos={valor} onChange={setValor} />

        {tipo === "credito" && (
          <div className={styles.duas}>
            <div>
              <label htmlFor="num-pedido" className={styles.rotulo}>
                Nº do pedido (Winthor)
              </label>
              <input
                id="num-pedido"
                inputMode="numeric"
                value={numPedido}
                onChange={(e) => setNumPedido(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="valor-pedido" className={styles.rotulo}>
                Total do pedido <span className={styles.opcional}>(opcional)</span>
              </label>
              <CampoDinheiro id="valor-pedido" centavos={valorPedido} onChange={setValorPedido} />
            </div>
          </div>
        )}

        <label htmlFor="nf" className={styles.rotulo}>
          NF <span className={styles.opcional}>(opcional)</span>
        </label>
        <input id="nf" value={nf} onChange={(e) => setNf(e.target.value)} />

        <label htmlFor="observacao" className={styles.rotulo}>
          Observação <span className={styles.opcional}>(opcional)</span>
        </label>
        <textarea
          id="observacao"
          rows={3}
          maxLength={500}
          placeholder="Ex.: crédito de devolução, cliente vai aumentar as compras..."
          value={observacao}
          onChange={(e) => setObservacao(e.target.value)}
        />

        {erro && (
          <p className={styles.erro} role="alert">
            {erro}
          </p>
        )}

        <div className={styles.botoes}>
          <button type="button" className={styles.cancelar} onClick={onFechar}>
            Cancelar
          </button>
          <button type="submit" className={styles.enviar} disabled={enviando}>
            <Send size={17} />
            {enviando ? "Enviando..." : "Enviar pedido"}
          </button>
        </div>
      </form>
    </div>
  );
}
