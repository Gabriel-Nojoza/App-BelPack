"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { BarChart3, ClipboardList, FileCheck2, Gauge, History, Home, Inbox, Layers, Package, Receipt, User, UserCog, Users } from "lucide-react";
import { carregarMinhaEmpresa, nomeDaEmpresa, type CodEmpresa } from "@/lib/empresa";
import { supabase } from "@/lib/supabase";
import { esquecerFiltros } from "@/lib/ritmo";
import BarraTopo, { type ItemMenu } from "@/components/BarraTopo";
import Capa, { type Destino } from "@/components/Capa";
import Diretoria, { type AbaDiretoria } from "@/components/Diretoria";
import Esqueleto from "@/components/Esqueleto";
import Supervisor, { type AbaSupervisor } from "@/components/Supervisor";
import PainelAprovacao, { type Filtro } from "@/components/PainelAprovacao";
import TelaClientes from "@/components/TelaClientes";
import TelaCredito from "@/components/TelaCredito";
import TelaFicha from "@/components/TelaFicha";
import TelaFornecedores from "@/components/TelaFornecedores";
import TelaMeta from "@/components/TelaMeta";
import TelaPedidos from "@/components/TelaPedidos";
import TelaTitulos from "@/components/TelaTitulos";
import Vendedores from "@/components/Vendedores";
import styles from "./inicio.module.css";

type Perfil = {
  nome: string;
  papel: "vendedor" | "aprovador" | "supervisor" | "diretoria" | "gerente";
  codusur: number | null;
  codsupervisor?: number | null;
};

// Primeira tela de cada tipo de acesso
const ABA_INICIAL: Record<Perfil["papel"], string> = { vendedor: "inicio", aprovador: "fila", supervisor: "inicio", diretoria: "inicio", gerente: "inicio" };

const ABAS_DIRETORIA: AbaDiretoria[] = ["inicio", "ano", "gerentes", "filiais", "supervisores", "vendedores", "fornecedores"];
const ABAS_GERENTE: AbaDiretoria[] = ["inicio", "ano", "supervisores", "vendedores", "fornecedores"];

const ABAS_SUPERVISOR: AbaSupervisor[] = ["inicio", "equipe", "clientes", "pedidos", "titulos", "fornecedores"];

// Qual item do menu da aprovadora mostra qual parte do painel.
const FILTRO_DA_ABA: Record<string, Filtro> = { fila: "pendente", lancar: "aprovado", historico: "historico" };

export default function Inicio() {
  const router = useRouter();
  const [perfil, setPerfil] = useState<Perfil | null>(null);
  const [aba, setAba] = useState("");
  // Conta os toques no menu; muda a "key" da carteira para ela recomeçar do zero.
  const [toques, setToques] = useState(0);
  const [contagem, setContagem] = useState({ fila: 0, lancar: 0 });
  const [equipe, setEquipe] = useState("");
  const [empresa, setEmpresa] = useState<CodEmpresa | null>(null); // vendedor e supervisor: BelPack ou Nortão
  // Ficha do cliente aberta (código do cliente); fica no endereço (?cli=123) para o "voltar" funcionar
  const [ficha, setFicha] = useState<number | null>(null);
  const fichaPeloApp = useRef(false);

  useEffect(() => {
    const lerFicha = () => {
      const n = Number(new URLSearchParams(window.location.search).get("cli"));
      setFicha(Number.isInteger(n) && n > 0 ? n : null);
    };
    lerFicha();
    window.addEventListener("popstate", lerFicha);
    return () => window.removeEventListener("popstate", lerFicha);
  }, []);

  useEffect(() => {
    async function carregar() {
      // Quem está logado? Se ninguém, volta para o login.
      const { data } = await supabase.auth.getSession();
      if (!data.session) {
        router.replace("/login");
        return;
      }

      // "*" e não a lista de colunas: assim funciona antes e depois da coluna codsupervisor existir
      const { data: meuPerfil } = await supabase
        .from("bigo_perfis")
        .select("*")
        .eq("id", data.session.user.id)
        .maybeSingle<Perfil>();

      if (!meuPerfil || !(meuPerfil.papel in ABA_INICIAL)) {
        await supabase.auth.signOut();
        router.replace("/login");
        return;
      }

      if (meuPerfil.papel === "supervisor") {
        const { data: daEquipe } = await supabase
          .from("bigo_equipes")
          .select("nome")
          .eq("codsupervisor", meuPerfil.codsupervisor ?? -1)
          .maybeSingle();
        setEquipe(daEquipe?.nome ?? `Equipe ${meuPerfil.codsupervisor}`);
      }

      if (meuPerfil.papel === "vendedor" || meuPerfil.papel === "supervisor") setEmpresa(await carregarMinhaEmpresa());

      setPerfil(meuPerfil);
      // Recarregou a página dentro de um vendedor (?rca=) ou de uma lista (?lista=)? Volta para a mesma aba.
      const endereco = new URLSearchParams(window.location.search);
      if (meuPerfil.papel === "supervisor" && endereco.has("rca")) setAba("equipe");
      else if (meuPerfil.papel === "vendedor" && endereco.has("lista")) setAba("credito");
      else if (meuPerfil.papel === "vendedor" && endereco.has("cli")) setAba("clientes");
      else if (endereco.has("forn")) setAba("fornecedores");
      else setAba(ABA_INICIAL[meuPerfil.papel]);
    }

    carregar();
  }, [router]);

  async function sair() {
    esquecerFiltros(); // quem entrar depois começa sem filtro
    await supabase.auth.signOut();
    window.location.replace("/login");
  }

  if (!perfil) {
    return (
      <div className={styles.carregando}>
        <Esqueleto linhas={1} altura={60} />
        <Esqueleto linhas={3} altura={90} />
      </div>
    );
  }

  const ehVendedor = perfil.papel === "vendedor";
  const ehSupervisor = perfil.papel === "supervisor";
  const ehDiretoria = perfil.papel === "diretoria";
  const ehGerente = perfil.papel === "gerente"; // as telas da diretoria, só da gerência dele e sem margem

  // Tocar num item do menu sempre abre a tela "do começo": tira o "?lista=..." do
  // endereço e recria a carteira (sem isso, tocar em "Clientes" dentro de uma lista
  // de "sem comprar" não fazia nada).
  function trocarAba(id: string) {
    if (window.location.search) window.history.replaceState(null, "", window.location.pathname);
    setFicha(null);
    setAba(id);
    setToques((n) => n + 1);
  }

  // Atalhos da Capa. "Ficha do cliente" abre a lista de clientes para escolher qual.
  function irPara(destino: Destino | AbaSupervisor | AbaDiretoria) {
    trocarAba(destino === "ficha" ? "clientes" : destino);
    window.scrollTo({ top: 0 });
  }

  function abrirFicha(codcli: number) {
    window.history.pushState(null, "", `?cli=${codcli}`);
    fichaPeloApp.current = true;
    setFicha(codcli);
    window.scrollTo({ top: 0 });
  }

  function fecharFicha() {
    // Aberta pelo app: "Voltar" = voltar do celular. Aberta recarregando a página: só limpa o endereço.
    if (fichaPeloApp.current) {
      fichaPeloApp.current = false;
      window.history.back();
    } else {
      window.history.replaceState(null, "", window.location.pathname);
      setFicha(null);
    }
  }

  // Menu do vendedor igual ao desenho: Início · Meta · Clientes · Pedidos · Títulos
  // (o pedido de crédito fica no cartão "Pedir crédito / limite" da Capa)
  const itens: ItemMenu[] = ehGerente
    ? [
        // Menu do gerente igual ao desenho: Início · Ano · Equipe · Vendedores · Fornecedores
        { id: "inicio", rotulo: "Início", icone: Home },
        { id: "ano", rotulo: "Ano", icone: BarChart3 },
        { id: "supervisores", rotulo: "Equipe", icone: Users },
        { id: "vendedores", rotulo: "Vendedores", icone: User },
        { id: "fornecedores", rotulo: "Fornec.", icone: Package },
      ]
    : ehDiretoria
    ? [
        // Menu da diretoria igual ao desenho: Início · Ano · Gerentes · Equipe · Fornecedores
        // (Filiais e Vendedores abrem pelos cartões da Capa)
        { id: "inicio", rotulo: "Início", icone: Home },
        { id: "ano", rotulo: "Ano", icone: BarChart3 },
        { id: "gerentes", rotulo: "Gerentes", icone: Layers },
        { id: "supervisores", rotulo: "Equipe", icone: Users },
        { id: "fornecedores", rotulo: "Fornec.", icone: Package },
      ]
    : ehVendedor
    ? [
        { id: "inicio", rotulo: "Início", icone: Home },
        { id: "meta", rotulo: "Meta", icone: Gauge },
        { id: "clientes", rotulo: "Clientes", icone: Users },
        { id: "pedidos", rotulo: "Pedidos", icone: ClipboardList },
        { id: "titulos", rotulo: "Títulos", icone: Receipt },
      ]
    : ehSupervisor
      ? [
          // Menu do supervisor igual ao desenho: Início · Equipe · Clientes · Pedidos · Títulos
          { id: "inicio", rotulo: "Início", icone: Home },
          { id: "equipe", rotulo: "Equipe", icone: BarChart3 },
          { id: "clientes", rotulo: "Clientes", icone: Users },
          { id: "pedidos", rotulo: "Pedidos", icone: ClipboardList },
          { id: "titulos", rotulo: "Títulos", icone: Receipt },
        ]
      : [
          { id: "fila", rotulo: "Fila", icone: Inbox, contador: contagem.fila },
          { id: "lancar", rotulo: "Para lançar", icone: FileCheck2, contador: contagem.lancar },
          { id: "historico", rotulo: "Histórico", icone: History },
          { id: "vendedores", rotulo: "Acessos", icone: UserCog },
        ];

  const descricao = ehGerente
    ? "Gerente"
    : ehDiretoria
    ? "Diretoria"
    : ehVendedor
    ? `Vendedor · RCA ${perfil.codusur}`
    : ehSupervisor
      ? `Supervisor · ${equipe}`
      : "Aprovação de crédito";

  return (
    <>
      <BarraTopo
        nome={perfil.nome}
        descricao={descricao}
        empresa={empresa === "nortao" ? nomeDaEmpresa(empresa) : null}
        itens={itens}
        ativo={aba}
        onTrocar={trocarAba}
        onSair={sair}
      />

      <main className={styles.conteudo}>
        {ehDiretoria || ehGerente ? (
          <Diretoria
            aba={(ehGerente ? ABAS_GERENTE : ABAS_DIRETORIA).includes(aba as AbaDiretoria) ? (aba as AbaDiretoria) : "inicio"}
            toques={toques}
            nome={perfil.nome}
            onAba={irPara}
            gerente={ehGerente}
          />
        ) : ehSupervisor ? (
          <Supervisor aba={ABAS_SUPERVISOR.includes(aba as AbaSupervisor) ? (aba as AbaSupervisor) : "inicio"} toques={toques} nome={perfil.nome} onAba={irPara} />
        ) : ehVendedor && ficha !== null ? (
          <TelaFicha key={ficha} codcli={ficha} onVoltar={fecharFicha} />
        ) : aba === "inicio" && ehVendedor ? (
          <Capa
            key={toques}
            papel={ehVendedor ? "vendedor" : "supervisor"}
            nome={perfil.nome}
            codusur={perfil.codusur}
            equipe={equipe}
            onIr={irPara}
          />
        ) : ehVendedor ? (
          aba === "meta" ? (
            <TelaMeta key={toques} />
          ) : aba === "clientes" ? (
            <TelaClientes key={toques} onFicha={abrirFicha} />
          ) : aba === "pedidos" ? (
            <TelaPedidos key={toques} />
          ) : aba === "titulos" ? (
            <TelaTitulos key={toques} onFicha={abrirFicha} />
          ) : aba === "fornecedores" ? (
            <TelaFornecedores key={toques} quem={perfil.nome} />
          ) : (
            <TelaCredito key={toques} />
          )
        ) : aba === "vendedores" ? (
          <Vendedores />
        ) : (
          <PainelAprovacao filtro={FILTRO_DA_ABA[aba] ?? "pendente"} onContagem={setContagem} />
        )}
      </main>
    </>
  );
}
