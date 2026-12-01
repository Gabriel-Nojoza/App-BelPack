"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, ChevronRight, Clock, Users, Wallet } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { moeda } from "@/lib/formato";
import Carteira, { FAIXAS_DIAS } from "./Carteira";
import Esqueleto from "./Esqueleto";
import tela from "./tela.module.css";
import carteira from "./carteira.module.css";
import styles from "./equipe.module.css";

// Uma linha por vendedor, já somada pelo banco (função bigo_resumo_equipe).
type LinhaEquipe = {
  codusur: number;
  nome: string;
  clientes: number;
  sem_compra: number;
  disponivel: number;
  acima_limite: number;
  atualizado_em: string | null;
};

// "equipe": visão geral da equipe. "semcompra": quem tem mais clientes parados.
export type ModoEquipe = "equipe" | "semcompra";

type Props = {
  modo: ModoEquipe;
  equipe: string; // nome da equipe, ex.: "Equipe Leste"
};

function quando(iso: string): string {
  const d = new Date(iso);
  const opcoes = { timeZone: "America/Fortaleza" } as const;
  const dia = d.toLocaleDateString("pt-BR", { ...opcoes, day: "2-digit", month: "2-digit" });
  const hora = d.toLocaleTimeString("pt-BR", { ...opcoes, hour: "2-digit", minute: "2-digit" });
  return `${dia} às ${hora}`;
}

function iniciais(nome: string): string {
  const partes = nome.trim().split(/\s+/);
  return ((partes[0]?.[0] ?? "") + (partes.at(-1)?.[0] ?? "")).toUpperCase();
}

const porcento = (parte: number, todo: number) => (todo > 0 ? Math.round((parte / todo) * 100) : 0);
const plural = (n: number, um: string, varios: string) => `${n.toLocaleString("pt-BR")} ${n === 1 ? um : varios}`;

// Qual vendedor está aberto, pelo endereço (?rca=345): assim o "voltar" do celular funciona.
function rcaDoEndereco(): number | null {
  const n = Number(new URLSearchParams(window.location.search).get("rca"));
  return Number.isInteger(n) && n > 0 ? n : null;
}

export default function Equipe({ modo, equipe }: Props) {
  const [linhas, setLinhas] = useState<LinhaEquipe[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [dias, setDias] = useState<number>(modo === "semcompra" ? 30 : 90);
  const [rca, setRca] = useState<number | null>(null);
  const abriuPorAqui = useRef(false);

  const carregar = useCallback(async (faixa: number) => {
    const { data, error } = await supabase.rpc("bigo_resumo_equipe", { p_dias: faixa });
    if (error) {
      setErro("Não foi possível carregar a equipe. Recarregue a página para tentar de novo.");
    } else {
      setErro("");
      setLinhas(
        (data ?? []).map((l: LinhaEquipe) => ({
          ...l,
          clientes: Number(l.clientes),
          sem_compra: Number(l.sem_compra),
          disponivel: Number(l.disponivel),
          acima_limite: Number(l.acima_limite),
        })),
      );
    }
    setCarregando(false);
  }, []);

  useEffect(() => {
    carregar(dias);
  }, [carregar, dias]);

  // Abre no vendedor que está no endereço e acompanha o "voltar".
  useEffect(() => {
    const sincronizar = () => setRca(rcaDoEndereco());
    sincronizar();
    window.addEventListener("popstate", sincronizar);
    return () => window.removeEventListener("popstate", sincronizar);
  }, []);

  function abrirVendedor(codusur: number) {
    window.history.pushState(null, "", `?rca=${codusur}`);
    // Na tela "Sem compra", já abre a lista de clientes parados daquele vendedor, na mesma faixa.
    // (são dois passos no histórico: "voltar" leva à carteira dele e, de novo, à equipe)
    if (modo === "semcompra") window.history.pushState(null, "", `?rca=${codusur}&lista=inativos&dias=${dias}`);
    abriuPorAqui.current = true;
    setRca(codusur);
    window.scrollTo({ top: 0 });
  }

  const aberto = rca === null ? null : linhas.find((l) => l.codusur === rca);
  if (aberto) {
    return (
      <Carteira
        key={aberto.codusur}
        vendedor={{ codusur: aberto.codusur, nome: aberto.nome }}
        onVoltarEquipe={() => {
          // Se o vendedor foi aberto por esta tela, "voltar" é o mesmo que o voltar do celular.
          // Se a página foi aberta já no vendedor (recarregou), só limpa o endereço.
          if (abriuPorAqui.current) {
            abriuPorAqui.current = false;
            window.history.back();
          } else {
            window.history.replaceState(null, "", window.location.pathname);
            setRca(null);
          }
        }}
      />
    );
  }

  // Vendedores sem cliente (ex.: "Área aberta") não entram na lista nem nas contas.
  const comClientes = linhas.filter((l) => l.clientes > 0);
  const semClientes = linhas.length - comClientes.length;
  const ordenados = [...comClientes].sort((a, b) =>
    modo === "semcompra" ? b.sem_compra - a.sem_compra || a.nome.localeCompare(b.nome) : a.nome.localeCompare(b.nome),
  );

  const totalClientes = comClientes.reduce((s, l) => s + l.clientes, 0);
  const totalParados = comClientes.reduce((s, l) => s + l.sem_compra, 0);
  const totalDisponivel = comClientes.reduce((s, l) => s + l.disponivel, 0);
  const totalAcima = comClientes.reduce((s, l) => s + l.acima_limite, 0);
  const atualizacao = linhas.reduce<string | null>(
    (maior, l) => (l.atualizado_em && (maior === null || l.atualizado_em > maior) ? l.atualizado_em : maior),
    null,
  );
  const traco = (texto: string) => (carregando ? "–" : texto);

  return (
    <section>
      <div className={tela.cabecalho}>
        <div>
          <h1>{modo === "semcompra" ? "Clientes sem compra" : equipe}</h1>
          <p>
            {modo === "semcompra" ? `${equipe} · por vendedor` : plural(comClientes.length, "vendedor", "vendedores")}
            {atualizacao && <> · saldos de {quando(atualizacao)}</>}
          </p>
        </div>
      </div>

      {modo === "semcompra" && (
        <div className={carteira.faixas} role="group" aria-label="Dias sem comprar">
          {FAIXAS_DIAS.map((d) => (
            <button
              key={d}
              type="button"
              className={d === dias ? carteira.faixaAtiva : carteira.faixa}
              aria-pressed={d === dias}
              onClick={() => setDias(d)}
            >
              +{d} dias
            </button>
          ))}
        </div>
      )}

      {modo === "semcompra" ? (
        <div className={tela.kpis3}>
          <div className={tela.kpi}>
            <span className={tela.kpiIcone} style={{ background: "var(--perigo-claro)", color: "var(--perigo)" }}>
              <Clock size={20} />
            </span>
            <span className={tela.kpiTexto}>
              <strong>{traco(totalParados.toLocaleString("pt-BR"))}</strong>
              <span>sem comprar há +{dias} dias</span>
            </span>
          </div>
          <div className={tela.kpi}>
            <span className={tela.kpiIcone} style={{ background: "var(--laranja-claro)", color: "var(--laranja)" }}>
              <AlertTriangle size={20} />
            </span>
            <span className={tela.kpiTexto}>
              <strong>{traco(`${porcento(totalParados, totalClientes)}%`)}</strong>
              <span>da carteira da equipe</span>
            </span>
          </div>
          <div className={`${tela.kpi} ${tela.kpiLargo}`}>
            <span className={tela.kpiIcone} style={{ background: "var(--azul-claro)", color: "var(--azul)" }}>
              <Users size={20} />
            </span>
            <span className={tela.kpiTexto}>
              <strong>{traco(totalClientes.toLocaleString("pt-BR"))}</strong>
              <span>clientes na equipe</span>
            </span>
          </div>
        </div>
      ) : (
        <div className={tela.kpis3}>
          <div className={tela.kpi}>
            <span className={tela.kpiIcone} style={{ background: "var(--azul-claro)", color: "var(--azul)" }}>
              <Users size={20} />
            </span>
            <span className={tela.kpiTexto}>
              <strong>{traco(totalClientes.toLocaleString("pt-BR"))}</strong>
              <span>clientes na equipe</span>
            </span>
          </div>
          <div className={tela.kpi}>
            <span className={tela.kpiIcone} style={{ background: "var(--laranja-claro)", color: "var(--laranja)" }}>
              <AlertTriangle size={20} />
            </span>
            <span className={tela.kpiTexto}>
              <strong>{traco(totalAcima.toLocaleString("pt-BR"))}</strong>
              <span>acima do limite</span>
            </span>
          </div>
          <div className={`${tela.kpi} ${tela.kpiLargo}`}>
            <span className={tela.kpiIcone} style={{ background: "var(--verde-claro)", color: "var(--verde)" }}>
              <Wallet size={20} />
            </span>
            <span className={tela.kpiTexto}>
              <strong>{traco(moeda(totalDisponivel))}</strong>
              <span>disponível para vender</span>
            </span>
          </div>
        </div>
      )}

      {carregando ? (
        <Esqueleto linhas={4} />
      ) : erro ? (
        <p className={tela.erroCarregar}>{erro}</p>
      ) : ordenados.length === 0 ? (
        <div className={tela.vazio}>
          <Users size={28} />
          <strong>Nenhum vendedor com clientes</strong>
          <span>Os vendedores da equipe aparecem aqui depois da próxima atualização do Power BI.</span>
        </div>
      ) : (
        <ul className={styles.lista}>
          {ordenados.map((l) => {
            const pct = porcento(l.sem_compra, l.clientes);
            return (
              <li key={l.codusur}>
                <button type="button" className={styles.vendedor} onClick={() => abrirVendedor(l.codusur)}>
                  <span className={styles.avatar}>{iniciais(l.nome)}</span>
                  <span className={styles.nomes}>
                    <strong>{l.nome}</strong>
                    <small>
                      RCA {l.codusur} · {plural(l.clientes, "cliente", "clientes")}
                    </small>
                    {modo === "semcompra" && (
                      <span className={styles.trilho} aria-hidden="true">
                        <span
                          className={styles.uso}
                          style={{ width: `${pct}%`, background: pct >= 50 ? "var(--perigo)" : "var(--laranja)" }}
                        />
                      </span>
                    )}
                  </span>
                  {modo === "semcompra" ? (
                    <span className={styles.valores}>
                      <strong style={{ color: pct >= 50 ? "var(--perigo)" : "var(--texto)" }}>
                        {l.sem_compra.toLocaleString("pt-BR")}
                      </strong>
                      <small>{pct}% parados</small>
                    </span>
                  ) : (
                    <span className={styles.valores}>
                      <strong style={{ color: "var(--verde)" }}>{moeda(l.disponivel)}</strong>
                      <small>
                        {l.acima_limite > 0 ? plural(l.acima_limite, "acima do limite", "acima do limite") : "disponível"}
                      </small>
                    </span>
                  )}
                  <ChevronRight size={20} className={styles.seta} />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {!carregando && !erro && semClientes > 0 && (
        <p className={styles.rodape}>
          {semClientes === 1
            ? "1 vendedor da equipe não tem clientes no Winthor e não aparece aqui."
            : `${semClientes} vendedores da equipe não têm clientes no Winthor e não aparecem aqui.`}
        </p>
      )}
    </section>
  );
}
