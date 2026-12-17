"use client";

import { useEffect, useState } from "react";
import { FileText, MessageCircle, Phone, Search } from "lucide-react";
import { normalizar } from "@/lib/formato";
import { quemFala } from "@/lib/empresa";
import { buscarTudo, dataCurta, diasEntre, doVendedor, hojeISO, linkLigar, linkWhatsApp, numero, pct, reais } from "@/lib/telas";
import Esqueleto from "./Esqueleto";
import v from "./vendedor.module.css";
import styles from "./clientes.module.css";

type Cliente = {
  codcli: number;
  nome: string;
  fantasia: string | null;
  cidade: string | null;
  telefone: string | null;
  ultima_compra: string | null;
  media_mensal: number;
  disponivel: number;
  bloqueado: boolean;
};
type Titulo = { codcli: number; valor: number; vencimento: string };
type Ordem = "media" | "mais_dias" | "menos_dias" | "nome";

const FAIXAS = [0, 20, 30, 60, 90]; // 0 = todos

function iniciais(nome: string): string {
  const p = nome.trim().split(/\s+/);
  return ((p[0]?.[0] ?? "") + (p[1]?.[0] ?? "")).toUpperCase();
}

type Props = { onFicha: (codcli: number) => void; codusur?: number }; // codusur: supervisor vendo um vendedor

export default function TelaClientes({ onFicha, codusur }: Props) {
  const [clientes, setClientes] = useState<Cliente[] | null>(null);
  const [vencido, setVencido] = useState<Map<number, number>>(new Map());
  const [erro, setErro] = useState(false);
  const [faixa, setFaixa] = useState(30);
  const [busca, setBusca] = useState("");
  const [ordem, setOrdem] = useState<Ordem>("media");
  const [mostrar, setMostrar] = useState(60);

  useEffect(() => {
    const hoje = hojeISO();
    Promise.all([
      buscarTudo<Cliente>("bigo_clientes", "codcli, nome, fantasia, cidade, telefone, ultima_compra, media_mensal, disponivel, bloqueado", "codcli", doVendedor(codusur)),
      buscarTudo<Titulo>("bigo_titulos", "codcli, valor, vencimento", "vencimento", doVendedor(codusur)),
    ])
      .then(([c, t]) => {
        setClientes(c.map((x) => ({ ...x, media_mensal: Number(x.media_mensal ?? 0), disponivel: Number(x.disponivel) })));
        const mapa = new Map<number, number>();
        for (const tit of t) if (tit.vencimento < hoje) mapa.set(tit.codcli, (mapa.get(tit.codcli) ?? 0) + Number(tit.valor));
        setVencido(mapa);
      })
      .catch(() => {
        setErro(true);
        setClientes([]);
      });
  }, [codusur]);

  if (clientes === null) {
    return (
      <section className={v.tela}>
        <Esqueleto linhas={1} altura={50} />
        <Esqueleto linhas={4} altura={130} />
      </section>
    );
  }
  if (erro) return <p className={v.erro}>Não foi possível carregar os clientes agora. Tente de novo em instantes.</p>;

  const hoje = hojeISO();
  const dias = (c: Cliente) => (c.ultima_compra ? diasEntre(c.ultima_compra, hoje) : null);
  // Parado = sem comprar há mais de "faixa" dias (ou sem compra no período que o Power BI guarda)
  const parado = (c: Cliente) => {
    const d = dias(c);
    return d === null || d > faixa;
  };
  const base = faixa === 0 ? clientes : clientes.filter(parado);
  const termo = normalizar(busca);
  const filtrados = termo
    ? base.filter((c) => String(c.codcli).includes(termo) || normalizar(`${c.nome} ${c.fantasia ?? ""} ${c.cidade ?? ""}`).includes(termo))
    : base;
  const ordenados = [...filtrados].sort((a, b) => {
    if (ordem === "media") return b.media_mensal - a.media_mensal;
    if (ordem === "nome") return (a.fantasia ?? a.nome).localeCompare(b.fantasia ?? b.nome, "pt-BR");
    const da = dias(a) ?? 9999;
    const db = dias(b) ?? 9999;
    return ordem === "mais_dias" ? db - da : da - db;
  });
  const emRisco = base.reduce((s, c) => s + c.media_mensal, 0);

  return (
    <section className={v.tela}>
      <div className={v.topo}>
        <h1>{faixa === 0 ? "Clientes" : "Clientes sem compra"}</h1>
        <p>{numero(clientes.length)} clientes na carteira</p>
      </div>

      <div>
        <p className={styles.rotulo}>Sem comprar há mais de</p>
        <div className={v.chips} role="group" aria-label="Dias sem comprar">
          {FAIXAS.map((f) => (
            <button
              key={f}
              type="button"
              className={f === faixa ? v.chipAtivo : v.chip}
              aria-pressed={f === faixa}
              onClick={() => {
                setFaixa(f);
                setMostrar(60);
              }}
            >
              {f === 0 ? "Todos" : `${f} dias`}
            </button>
          ))}
        </div>
      </div>

      {faixa > 0 && (
        <div className={styles.dois}>
          <div className={v.numero}>
            <span>Clientes parados</span>
            <strong>{numero(base.length)}</strong>
            <small>{clientes.length ? pct((base.length / clientes.length) * 100, 0) : "–"} da carteira</small>
          </div>
          <div className={v.numero}>
            <span>Compravam por mês</span>
            <strong style={{ color: "var(--perigo)" }}>{reais(emRisco)}</strong>
            <small>venda em risco</small>
          </div>
        </div>
      )}

      <label className={styles.busca}>
        <Search size={18} aria-hidden="true" />
        <input type="search" placeholder="Buscar por nome, código ou cidade" aria-label="Buscar cliente" value={busca} onChange={(e) => setBusca(e.target.value)} />
      </label>

      <div className={styles.ordenar}>
        <label>
          Ordenar:{" "}
          <select value={ordem} onChange={(e) => setOrdem(e.target.value as Ordem)}>
            <option value="media">maior compra média</option>
            <option value="mais_dias">mais dias sem comprar</option>
            <option value="menos_dias">menos dias sem comprar</option>
            <option value="nome">nome</option>
          </select>
        </label>
        <span>
          {Math.min(mostrar, ordenados.length)} de {numero(ordenados.length)}
        </span>
      </div>

      {ordenados.length === 0 ? (
        <p className={styles.vazio}>{termo ? "Nenhum cliente encontrado." : "Nenhum cliente nessa faixa. Boa!"}</p>
      ) : (
        <ul className={styles.lista}>
          {ordenados.slice(0, mostrar).map((c) => {
            const nome = c.fantasia ?? c.nome;
            const d = dias(c);
            const venc = vencido.get(c.codcli) ?? 0;
            const whats = linkWhatsApp(c.telefone, `Olá! Aqui é da ${quemFala()}.`);
            const ligar = linkLigar(c.telefone);
            return (
              <li key={c.codcli} className={styles.cartao}>
                <div className={styles.cabeca}>
                  <span className={styles.avatar}>{iniciais(nome)}</span>
                  <span className={styles.nomes}>
                    <strong>{nome}</strong>
                    <small>
                      Cód. {c.codcli}
                      {c.cidade ? ` · ${c.cidade}` : ""}
                    </small>
                  </span>
                  <span className={d === null || d > 60 ? v.seloVermelho : d > 30 ? v.seloLaranja : v.seloVerde}>
                    {d === null ? "+90 dias" : d === 0 ? "hoje" : `${d} dias`}
                  </span>
                </div>
                <div className={styles.tres}>
                  <div>
                    <span>Última compra</span>
                    <b>{c.ultima_compra ? dataCurta(c.ultima_compra) : "+90 dias"}</b>
                  </div>
                  <div>
                    <span>Média/mês</span>
                    <b>{c.media_mensal > 0 ? reais(c.media_mensal) : "–"}</b>
                  </div>
                  <div>
                    <span>Vencido</span>
                    <b style={{ color: venc > 0 ? "var(--perigo)" : "var(--verde)" }}>{venc > 0 ? reais(venc) : "em dia"}</b>
                  </div>
                </div>
                <div className={v.acoes}>
                  <a className={v.acaoWhats} href={whats ?? undefined} target="_blank" rel="noreferrer" aria-disabled={!whats}>
                    <MessageCircle size={16} /> WhatsApp
                  </a>
                  <a className={v.acao} href={ligar ?? undefined} aria-disabled={!ligar}>
                    <Phone size={16} /> Ligar
                  </a>
                  <button type="button" className={v.acao} onClick={() => onFicha(c.codcli)}>
                    <FileText size={16} /> Ficha
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {ordenados.length > mostrar && (
        <button type="button" className={styles.mais} onClick={() => setMostrar((m) => m + 60)}>
          Mostrar mais {Math.min(60, ordenados.length - mostrar)}
        </button>
      )}
    </section>
  );
}
