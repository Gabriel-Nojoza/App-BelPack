"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, FileCheck2, History, Inbox, Wallet } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { moeda } from "@/lib/formato";
import CartaoPedido, { type Solicitacao } from "./CartaoPedido";
import Esqueleto from "./Esqueleto";
import tela from "./tela.module.css";
import styles from "./painel.module.css";

// Traz junto o cliente e o nome do vendedor de cada pedido.
// "vendedor:bigo_perfis!vendedor_id" = "busque em bigo_perfis pela coluna vendedor_id
// e chame o resultado de vendedor" (precisa dizer a coluna porque aprovador_id
// também aponta para bigo_perfis).
const CAMPOS =
  "id, tipo, valor, valor_aprovado, status, motivo, num_pedido, valor_pedido, nf, observacao, " +
  "criado_em, decidido_em, lancado_em, " +
  "cliente:bigo_clientes(codcli, nome, fantasia, limite, credito, disponivel), " +
  "vendedor:bigo_perfis!vendedor_id(nome, codusur)";

export type Filtro = "pendente" | "aprovado" | "historico";

const TITULOS: Record<Filtro, { titulo: string; vazio: string; dica: string }> = {
  pendente: { titulo: "Fila de aprovação", vazio: "Nenhum pedido esperando", dica: "Quando um vendedor pedir, aparece aqui na hora." },
  aprovado: { titulo: "Para lançar no Winthor", vazio: "Nada para lançar", dica: "Os pedidos aprovados aparecem aqui até você lançar." },
  historico: { titulo: "Histórico", vazio: "Histórico vazio", dica: "Pedidos recusados e lançados aparecem aqui." },
};

type Props = {
  filtro: Filtro;
  // Avisa a tela de cima quantos pedidos tem, para mostrar o número no menu.
  onContagem?: (contagem: { fila: number; lancar: number }) => void;
};

function ehHoje(iso: string | null): boolean {
  return !!iso && new Date(iso).toDateString() === new Date().toDateString();
}

export default function PainelAprovacao({ filtro, onContagem }: Props) {
  const [pedidos, setPedidos] = useState<Solicitacao[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [aoVivo, setAoVivo] = useState(false);

  const carregar = useCallback(async () => {
    const { data, error } = await supabase
      .from("bigo_solicitacoes")
      .select(CAMPOS)
      .order("criado_em", { ascending: false })
      .limit(200);

    if (error) {
      setErro("Não foi possível carregar os pedidos. Recarregue a página para tentar de novo.");
    } else {
      setErro("");
      setPedidos((data ?? []) as unknown as Solicitacao[]);
    }
    setCarregando(false);
  }, []);

  useEffect(() => {
    carregar();

    // TEMPO REAL: quando qualquer pedido é criado ou muda no banco,
    // o Supabase avisa e a lista é recarregada sozinha.
    const canal = supabase
      .channel("painel-aprovacao")
      .on("postgres_changes", { event: "*", schema: "public", table: "bigo_solicitacoes" }, () => carregar())
      .subscribe((situacao) => setAoVivo(situacao === "SUBSCRIBED"));

    // Ao sair da tela, desliga o aviso (senão ele fica ligado à toa).
    return () => {
      supabase.removeChannel(canal);
    };
  }, [carregar]);

  const pendentes = pedidos
    .filter((p) => p.status === "pendente")
    .sort((a, b) => a.criado_em.localeCompare(b.criado_em)); // o mais antigo primeiro
  const paraLancar = pedidos.filter((p) => p.status === "aprovado");
  const historico = pedidos.filter((p) => p.status === "recusado" || p.status === "lancado");
  const decididosHoje = pedidos.filter((p) => p.status !== "pendente" && ehHoje(p.decidido_em)).length;
  const totalPendente = pendentes.reduce((soma, p) => soma + p.valor, 0);

  useEffect(() => {
    onContagem?.({ fila: pendentes.length, lancar: paraLancar.length });
  }, [onContagem, pendentes.length, paraLancar.length]);

  const lista = filtro === "pendente" ? pendentes : filtro === "aprovado" ? paraLancar : historico;
  const textos = TITULOS[filtro];

  return (
    <section>
      <div className={tela.cabecalho}>
        <div>
          <h1>{textos.titulo}</h1>
          <p>
            {filtro === "pendente"
              ? "Pedidos de crédito e limite esperando sua decisão"
              : filtro === "aprovado"
                ? "Aprovados que ainda precisam ser lançados no Winthor"
                : "Os últimos pedidos recusados e lançados"}
          </p>
        </div>
        <span
          className={tela.selo}
          style={
            aoVivo
              ? { background: "var(--verde-claro)", color: "var(--verde)" }
              : { background: "var(--fundo)", color: "var(--texto-fraco)" }
          }
          title={aoVivo ? "A lista se atualiza sozinha" : "Sem atualização automática"}
        >
          <span className={aoVivo ? styles.pulso : styles.pulsoParado} />
          {aoVivo ? "Ao vivo" : "Offline"}
        </span>
      </div>

      <div className={tela.kpis4}>
        <div className={tela.kpi}>
          <span className={tela.kpiIcone} style={{ background: "var(--laranja-claro)", color: "var(--laranja)" }}>
            <Inbox size={20} />
          </span>
          <span className={tela.kpiTexto}>
            <strong>{carregando ? "–" : pendentes.length}</strong>
            <span>pendentes</span>
          </span>
        </div>
        <div className={tela.kpi}>
          <span className={tela.kpiIcone} style={{ background: "var(--info-claro)", color: "var(--info)" }}>
            <FileCheck2 size={20} />
          </span>
          <span className={tela.kpiTexto}>
            <strong>{carregando ? "–" : paraLancar.length}</strong>
            <span>para lançar</span>
          </span>
        </div>
        <div className={tela.kpi}>
          <span className={tela.kpiIcone} style={{ background: "var(--verde-claro)", color: "var(--verde)" }}>
            <CheckCircle2 size={20} />
          </span>
          <span className={tela.kpiTexto}>
            <strong>{carregando ? "–" : decididosHoje}</strong>
            <span>decididos hoje</span>
          </span>
        </div>
        <div className={`${tela.kpi} ${tela.kpiLargo}`}>
          <span className={tela.kpiIcone} style={{ background: "var(--azul-claro)", color: "var(--azul)" }}>
            <Wallet size={20} />
          </span>
          <span className={tela.kpiTexto}>
            <strong>{carregando ? "–" : moeda(totalPendente)}</strong>
            <span>valor esperando na fila</span>
          </span>
        </div>
      </div>

      {carregando ? (
        <Esqueleto linhas={3} altura={180} />
      ) : erro ? (
        <p className={tela.erroCarregar}>{erro}</p>
      ) : lista.length === 0 ? (
        <div className={tela.vazio}>
          {filtro === "historico" ? <History size={28} /> : <Inbox size={28} />}
          <strong>{textos.vazio}</strong>
          <span>{textos.dica}</span>
        </div>
      ) : (
        <ul className={styles.lista}>
          {lista.map((p) => (
            <CartaoPedido key={p.id} pedido={p} onMudou={carregar} />
          ))}
        </ul>
      )}
    </section>
  );
}
