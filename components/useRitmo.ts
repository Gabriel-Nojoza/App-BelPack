"use client";

// Estado das telas que perguntam ao Power BI pelo robô ritmo-bi: filtros (na memória do app; reabrir = limpo),
// dados, painel de filtros e opções do painel.
// O supervisor usa a MESMA chave ("equipe") em Equipe, Clientes, Pedidos, Títulos e Raio-x:
// escolheu o vendedor Gabriel numa tela, as outras também mostram só ele.
import { useCallback, useEffect, useMemo, useState } from "react";
import { buscarBI, buscarOpcoes, guardarFiltros, lerFiltros, type Acao, type FiltrosRitmo, type Opcoes, type Ritmo, type Situacao } from "@/lib/ritmo";

// O que cada tela manda para o robô (o resto dos filtros não muda a conta dela)
function chaveDaBusca(acao: Acao, f: FiltrosRitmo): string {
  const comum = [f.empresa, f.filial, f.vendedor?.cod];
  if (acao === "clientes") return JSON.stringify([...comum, f.tipos, f.fornecedor?.cod]);
  if (acao === "titulos") return JSON.stringify([...comum, f.vencimento]);
  if (acao === "fornecedores") return JSON.stringify([...comum, f.tipos, f.periodo, f.de, f.ate]);
  return JSON.stringify([...comum, f.tipos, f.periodo, f.de, f.ate, f.fornecedor?.cod]);
}

export function useRitmo<T = Ritmo>(tela: string, codusur?: number, situacaoInicial?: Situacao, acao: Acao = "ritmo") {
  const [filtros, setFiltros] = useState<FiltrosRitmo>(() => {
    const f = lerFiltros(tela);
    if (!situacaoInicial) return f;
    const comSituacao = { ...f, situacao: situacaoInicial };
    guardarFiltros(tela, comSituacao); // veio da capa ("Abaixo do ritmo"): vale nas outras telas também
    return comSituacao;
  });
  const [dados, setDados] = useState<T | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [tentativa, setTentativa] = useState(0);
  const [painel, setPainel] = useState(false);
  const [opcoes, setOpcoes] = useState<Opcoes | null>(null);
  const [erroOpcoes, setErroOpcoes] = useState<string | null>(null);

  // Só o que muda a conta vai para o robô ("situação" só filtra a lista na tela)
  const chave = useMemo(() => chaveDaBusca(acao, filtros), [acao, filtros]);

  useEffect(() => {
    let vivo = true;
    setCarregando(true);
    setErro(null);
    buscarBI<T>(acao, filtros, codusur)
      .then((d) => vivo && setDados(d))
      .catch((e: Error) => vivo && setErro(e.message))
      .finally(() => vivo && setCarregando(false));
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- "chave" resume os filtros que importam
  }, [chave, acao, codusur, tentativa]);

  // Opções do painel (filiais, tipos, fornecedores): só quando abrir pela primeira vez
  useEffect(() => {
    if (!painel || opcoes) return;
    let vivo = true;
    setErroOpcoes(null);
    buscarOpcoes(codusur)
      .then((o) => vivo && setOpcoes(o))
      .catch((e: Error) => vivo && setErroOpcoes(e.message));
    return () => {
      vivo = false;
    };
  }, [painel, opcoes, codusur]);

  const aplicar = useCallback(
    (f: FiltrosRitmo) => {
      setFiltros(f);
      guardarFiltros(tela, f);
      setPainel(false);
    },
    [tela],
  );
  const abrir = useCallback(() => setPainel(true), []);
  const fechar = useCallback(() => setPainel(false), []);
  const tentarDeNovo = useCallback(() => setTentativa((n) => n + 1), []);

  return { filtros, aplicar, dados, erro, carregando, painel, abrir, fechar, opcoes, erroOpcoes, tentarDeNovo };
}
