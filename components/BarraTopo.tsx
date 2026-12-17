"use client";

import Image from "next/image";
import { LogOut, type LucideIcon } from "lucide-react";
import { MARCA } from "@/lib/marca";
import styles from "./barra.module.css";

export type ItemMenu = {
  id: string;
  rotulo: string;
  icone: LucideIcon;
  contador?: number;
};

type Props = {
  nome: string;
  descricao: string; // ex.: "Vendedor · RCA 101"
  empresa?: string | null; // nome no lugar do logo (empresa que ainda não mandou o logo: Nortão)
  itens: ItemMenu[];
  ativo: string;
  onTrocar: (id: string) => void;
  onSair: () => void;
};

// "João Vendedor" vira "JV"
function iniciais(nome: string): string {
  const partes = nome.trim().split(/\s+/);
  return ((partes[0]?.[0] ?? "") + (partes.length > 1 ? partes[partes.length - 1][0] : "")).toUpperCase();
}

export default function BarraTopo({ nome, descricao, empresa, itens, ativo, onTrocar, onSair }: Props) {
  // O mesmo menu aparece em dois lugares: na barra (computador) e embaixo (celular).
  const botoesMenu = (classeItem: string, classeAtivo: string) =>
    itens.map((item) => {
      const Icone = item.icone;
      const estaAtivo = item.id === ativo;
      return (
        <button
          key={item.id}
          type="button"
          className={estaAtivo ? classeAtivo : classeItem}
          aria-current={estaAtivo ? "page" : undefined}
          onClick={() => onTrocar(item.id)}
        >
          <span className={styles.icone}>
            <Icone size={20} strokeWidth={estaAtivo ? 2.4 : 2} />
            {item.contador ? <span className={styles.contador}>{item.contador}</span> : null}
          </span>
          <span>{item.rotulo}</span>
        </button>
      );
    });

  return (
    <>
      <header className={styles.barra}>
        <div className={styles.dentro}>
          <div className={styles.marca}>
            {empresa ? (
              <strong className={styles.nomeEmpresa}>{empresa}</strong>
            ) : (
              <Image src={MARCA.logo.src} alt={MARCA.empresa} width={MARCA.logo.largura} height={MARCA.logo.altura} priority />
            )}
            <span className={styles.produto}>{MARCA.produto}</span>
          </div>

          <nav className={styles.menuTopo} aria-label="Menu">
            {botoesMenu(styles.itemTopo, styles.itemTopoAtivo)}
          </nav>

          <div className={styles.usuario}>
            <span className={styles.avatar} aria-hidden="true">
              {iniciais(nome)}
            </span>
            <span className={styles.quem}>
              <strong>{nome}</strong>
              <small>{descricao}</small>
            </span>
            <button type="button" className={styles.sair} onClick={onSair} title="Sair" aria-label="Sair">
              <LogOut size={18} />
            </button>
          </div>
        </div>
      </header>

      {/* Celular: menu como barra de abas embaixo da tela */}
      <nav className={styles.menuBaixo} aria-label="Menu">
        {botoesMenu(styles.itemBaixo, styles.itemBaixoAtivo)}
      </nav>
    </>
  );
}
