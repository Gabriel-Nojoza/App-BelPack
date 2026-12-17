"use client";

import { useState } from "react";
import { Check, Clock, FileCheck2, Pencil, Receipt, TrendingUp, X } from "lucide-react";
import { nomeDaEmpresa } from "@/lib/empresa";
import { supabase } from "@/lib/supabase";
import { moeda, tempoRelativo, dataHora } from "@/lib/formato";
import { useAviso } from "./Avisos";
import CampoDinheiro from "./CampoDinheiro";
import styles from "./painel.module.css";

export type Solicitacao = {
  id: number;
  tipo: "credito" | "limite";
  valor: number;
  valor_aprovado: number | null;
  status: "pendente" | "aprovado" | "recusado" | "lancado";
  motivo: string | null;
  num_pedido: string | null;
  valor_pedido: number | null;
  nf: string | null;
  observacao: string | null;
  criado_em: string;
  decidido_em: string | null;
  lancado_em: string | null;
  empresa?: string; // "belpack" | "nortao"
  cliente: {
    codcli: number;
    nome: string;
    fantasia: string | null;
    limite: number;
    credito: number;
    disponivel: number;
  } | null;
  vendedor: { nome: string; codusur: number | null } | null;
};

const MOTIVOS_RAPIDOS = ["Cliente com títulos em atraso", "Sem limite disponível", "Falta informação do pedido"];

function iniciais(nome: string): string {
  const partes = nome.trim().split(/\s+/);
  return ((partes[0]?.[0] ?? "") + (partes.length > 1 ? partes[partes.length - 1][0] : "")).toUpperCase();
}

type Props = {
  pedido: Solicitacao;
  onMudou: () => void;
};

export default function CartaoPedido({ pedido, onMudou }: Props) {
  const mostrarAviso = useAviso();
  // O que está aberto no ticket: nada, "outro valor" ou "recusar".
  const [modo, setModo] = useState<"nada" | "parcial" | "recusar">("nada");
  const [valorParcial, setValorParcial] = useState(Math.round(pedido.valor * 100)); // centavos
  const [motivo, setMotivo] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");

  const cliente = pedido.cliente;
  const nomeCliente = cliente ? cliente.fantasia ?? cliente.nome : "Cliente";
  const ehCredito = pedido.tipo === "credito";

  // Grava a decisão. O banco confere se a mudança é permitida e grava quem decidiu e quando.
  async function mudar(dados: { status: string; valor_aprovado?: number; motivo?: string }, sucesso: string) {
    setSalvando(true);
    setErro("");
    const { error } = await supabase.from("bigo_solicitacoes").update(dados).eq("id", pedido.id);
    setSalvando(false);

    if (error) {
      // As mensagens das regras do banco já vêm em português.
      const doBanco = error.message.includes("permitida") || error.message.includes("motivo");
      setErro(doBanco ? error.message : "Não foi possível salvar. Tente de novo.");
      return;
    }
    mostrarAviso(sucesso);
    onMudou();
  }

  function aprovarOutroValor() {
    if (valorParcial <= 0 || valorParcial > Math.round(pedido.valor * 100)) {
      setErro(`O valor aprovado precisa ser entre R$ 0,01 e ${moeda(pedido.valor)}.`);
      return;
    }
    mudar(
      { status: "aprovado", valor_aprovado: valorParcial / 100 },
      `${nomeCliente}: aprovado ${moeda(valorParcial / 100)} de ${moeda(pedido.valor)}.`
    );
  }

  function recusar() {
    if (motivo.trim() === "") {
      setErro("Escreva ou escolha o motivo da recusa.");
      return;
    }
    mudar({ status: "recusado", motivo: motivo.trim() }, `${nomeCliente}: pedido recusado.`);
  }

  return (
    <li className={styles.ticket}>
      <div className={styles.topoTicket}>
        <span className={ehCredito ? styles.tipoCredito : styles.tipoLimite}>
          {ehCredito ? <Receipt size={14} /> : <TrendingUp size={14} />}
          {ehCredito ? "Crédito no pedido" : "Aumento de limite"}
        </span>
        <span className={styles.quando}>
          <Clock size={13} />
          {tempoRelativo(pedido.criado_em)}
        </span>
      </div>

      <h3 className={styles.clienteNome}>{nomeCliente}</h3>
      <p className={styles.codigo}>Cód. {cliente?.codcli}
        {nomeDaEmpresa(pedido.empresa) && ` · ${nomeDaEmpresa(pedido.empresa)}`}
      </p>

      <div className={styles.linhaValor}>
        <p className={styles.valorPedido}>{moeda(pedido.valor)}</p>
        <span className={styles.vendedor}>
          <span className={styles.avatarMini}>{iniciais(pedido.vendedor?.nome ?? "?")}</span>
          {pedido.vendedor?.nome ?? "Vendedor"}
          {pedido.vendedor?.codusur ? ` · RCA ${pedido.vendedor.codusur}` : ""}
        </span>
      </div>

      {(pedido.num_pedido || pedido.valor_pedido !== null || pedido.nf) && (
        <div className={styles.extras}>
          {pedido.num_pedido && <span>Pedido {pedido.num_pedido}</span>}
          {pedido.valor_pedido !== null && <span>Valor do pedido {moeda(pedido.valor_pedido)}</span>}
          {pedido.nf && <span>NF {pedido.nf}</span>}
        </div>
      )}

      {pedido.observacao && <p className={styles.obs}>{pedido.observacao}</p>}

      {cliente && pedido.status === "pendente" && (
        <dl className={styles.saldos}>
          <div>
            <dt>Disponível</dt>
            <dd style={{ color: cliente.disponivel < 0 ? "var(--perigo)" : undefined }}>{moeda(cliente.disponivel)}</dd>
          </div>
          <div>
            <dt>Crédito</dt>
            <dd>{moeda(cliente.credito)}</dd>
          </div>
          <div>
            <dt>Limite</dt>
            <dd>{moeda(cliente.limite)}</dd>
          </div>
        </dl>
      )}

      {/* ===== PENDENTE: decidir ===== */}
      {pedido.status === "pendente" && modo === "nada" && (
        <div className={styles.acoes}>
          <button className={styles.btnRecusar} disabled={salvando} onClick={() => setModo("recusar")}>
            <X size={16} />
            Recusar
          </button>
          <button className={styles.btnOutro} disabled={salvando} onClick={() => setModo("parcial")}>
            <Pencil size={15} />
            Outro valor
          </button>
          <button
            className={styles.btnAprovar}
            disabled={salvando}
            onClick={() =>
              mudar(
                { status: "aprovado", valor_aprovado: pedido.valor },
                `${nomeCliente}: aprovado ${moeda(pedido.valor)}.`
              )
            }
          >
            <Check size={17} />
            {salvando ? "Salvando..." : "Aprovar"}
          </button>
        </div>
      )}

      {pedido.status === "pendente" && modo === "parcial" && (
        <div className={styles.caixa}>
          <label htmlFor={`parcial-${pedido.id}`}>Aprovar quanto? (até {moeda(pedido.valor)})</label>
          <CampoDinheiro id={`parcial-${pedido.id}`} centavos={valorParcial} onChange={setValorParcial} />
          <div className={styles.acoesDuas}>
            <button className={styles.btnOutro} onClick={() => { setModo("nada"); setErro(""); }}>
              Voltar
            </button>
            <button className={styles.btnAprovar} disabled={salvando} onClick={aprovarOutroValor}>
              <Check size={17} />
              {salvando ? "Salvando..." : `Aprovar ${moeda(valorParcial / 100)}`}
            </button>
          </div>
        </div>
      )}

      {pedido.status === "pendente" && modo === "recusar" && (
        <div className={styles.caixa}>
          <label htmlFor={`motivo-${pedido.id}`}>Motivo da recusa (o vendedor vai ver)</label>
          <div className={styles.motivos}>
            {MOTIVOS_RAPIDOS.map((m) => (
              <button
                key={m}
                type="button"
                className={motivo === m ? styles.motivoEscolhido : styles.motivoRapido}
                onClick={() => { setMotivo(m); setErro(""); }}
              >
                {m}
              </button>
            ))}
          </div>
          <textarea
            id={`motivo-${pedido.id}`}
            rows={2}
            maxLength={300}
            placeholder="Ou escreva o motivo..."
            value={motivo}
            onChange={(e) => { setMotivo(e.target.value); setErro(""); }}
          />
          <div className={styles.acoesDuas}>
            <button className={styles.btnOutro} onClick={() => { setModo("nada"); setErro(""); }}>
              Voltar
            </button>
            <button className={styles.btnRecusarForte} disabled={salvando} onClick={recusar}>
              <X size={16} />
              {salvando ? "Salvando..." : "Confirmar recusa"}
            </button>
          </div>
        </div>
      )}

      {/* ===== APROVADO: falta lançar no Winthor ===== */}
      {pedido.status === "aprovado" && (
        <>
          <p className={styles.decisaoOk}>
            <Check size={16} />
            Aprovado {moeda(pedido.valor_aprovado ?? 0)}
            {pedido.decidido_em ? ` · ${tempoRelativo(pedido.decidido_em)}` : ""}
          </p>
          <button
            className={styles.btnLancar}
            disabled={salvando}
            onClick={() => mudar({ status: "lancado" }, `${nomeCliente}: marcado como lançado no Winthor.`)}
          >
            <FileCheck2 size={17} />
            {salvando ? "Salvando..." : "Já lancei no Winthor"}
          </button>
        </>
      )}

      {/* ===== HISTÓRICO ===== */}
      {pedido.status === "lancado" && (
        <p className={styles.decisaoLancado}>
          <FileCheck2 size={16} />
          Lançado {moeda(pedido.valor_aprovado ?? 0)}
          {pedido.lancado_em ? ` · ${dataHora(pedido.lancado_em)}` : ""}
        </p>
      )}
      {pedido.status === "recusado" && (
        <p className={styles.decisaoRecusado}>
          <X size={16} />
          <span>
            Recusado{pedido.decidido_em ? ` · ${dataHora(pedido.decidido_em)}` : ""} — {pedido.motivo}
          </span>
        </p>
      )}

      {erro && (
        <p className={styles.erro} role="alert">
          {erro}
        </p>
      )}
    </li>
  );
}
