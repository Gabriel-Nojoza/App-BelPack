"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, ClipboardList, Clock, FileCheck2, XCircle, type LucideIcon } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { moeda, dataHora } from "@/lib/formato";
import Esqueleto from "./Esqueleto";
import tela from "./tela.module.css";
import styles from "./pedidos.module.css";

type Pedido = {
  id: number;
  tipo: "credito" | "limite";
  valor: number;
  valor_aprovado: number | null;
  status: "pendente" | "aprovado" | "recusado" | "lancado";
  motivo: string | null;
  num_pedido: string | null;
  criado_em: string;
  bigo_clientes: { fantasia: string | null; nome: string } | null;
};

const TIPOS = { credito: "Crédito no pedido", limite: "Aumento de limite" };

const SITUACOES: Record<Pedido["status"], { texto: string; cor: string; fundo: string; icone: LucideIcon }> = {
  pendente: { texto: "Aguardando", cor: "var(--laranja)", fundo: "var(--laranja-claro)", icone: Clock },
  aprovado: { texto: "Aprovado", cor: "var(--verde)", fundo: "var(--verde-claro)", icone: CheckCircle2 },
  recusado: { texto: "Recusado", cor: "var(--perigo)", fundo: "var(--perigo-claro)", icone: XCircle },
  lancado: { texto: "Lançado no Winthor", cor: "var(--info)", fundo: "var(--info-claro)", icone: FileCheck2 },
};

export default function MeusPedidos() {
  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");

  useEffect(() => {
    async function carregar() {
      // "bigo_clientes(...)" traz junto o nome do cliente de cada pedido.
      // A segurança do banco já devolve só os pedidos de quem está logado.
      const { data, error } = await supabase
        .from("bigo_solicitacoes")
        .select("id, tipo, valor, valor_aprovado, status, motivo, num_pedido, criado_em, bigo_clientes(fantasia, nome)")
        .order("criado_em", { ascending: false })
        .limit(50);

      if (error) {
        setErro("Não foi possível carregar seus pedidos. Recarregue a página para tentar de novo.");
      } else {
        setPedidos((data ?? []) as unknown as Pedido[]);
      }
      setCarregando(false);
    }

    carregar();
  }, []);

  const aguardando = pedidos.filter((p) => p.status === "pendente").length;

  return (
    <section>
      <div className={tela.cabecalho}>
        <div>
          <h1>Meus pedidos</h1>
          <p>
            {carregando
              ? "Carregando..."
              : aguardando > 0
                ? `${aguardando} aguardando aprovação`
                : "Nenhum pedido aguardando aprovação"}
          </p>
        </div>
      </div>

      {carregando ? (
        <Esqueleto linhas={4} altura={76} />
      ) : erro ? (
        <p className={tela.erroCarregar}>{erro}</p>
      ) : pedidos.length === 0 ? (
        <div className={tela.vazio}>
          <ClipboardList size={28} />
          <strong>Você ainda não fez nenhum pedido</strong>
          <span>Em &quot;Clientes&quot;, toque no + de um cliente para pedir crédito.</span>
        </div>
      ) : (
        <ul className={styles.lista}>
          {pedidos.map((p) => {
            const s = SITUACOES[p.status];
            const Icone = s.icone;
            return (
              <li key={p.id} className={styles.pedido}>
                <span className={styles.icone} style={{ background: s.fundo, color: s.cor }}>
                  <Icone size={20} />
                </span>

                <div className={styles.meio}>
                  <strong>{p.bigo_clientes?.fantasia ?? p.bigo_clientes?.nome ?? "Cliente"}</strong>
                  <small>
                    {TIPOS[p.tipo]}
                    {p.num_pedido ? ` · pedido ${p.num_pedido}` : ""} · {dataHora(p.criado_em)}
                  </small>
                  {p.status === "recusado" && p.motivo && <span className={styles.motivo}>Motivo: {p.motivo}</span>}
                </div>

                <div className={styles.direita}>
                  <strong>{moeda(p.valor)}</strong>
                  {p.valor_aprovado !== null && p.valor_aprovado !== p.valor && (
                    <small className={styles.aprovado}>aprovado {moeda(p.valor_aprovado)}</small>
                  )}
                  <span className={styles.selo} style={{ background: s.fundo, color: s.cor }}>
                    {s.texto}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
