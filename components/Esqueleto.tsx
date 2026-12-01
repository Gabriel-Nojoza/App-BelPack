import styles from "./esqueleto.module.css";

type Props = {
  linhas?: number;
  altura?: number;
};

// Blocos cinza "brilhando" enquanto os dados chegam.
// Dá a sensação de que a tela já está quase pronta (melhor que só "Carregando...").
export default function Esqueleto({ linhas = 4, altura = 68 }: Props) {
  return (
    <div className={styles.lista} aria-busy="true" aria-label="Carregando">
      {Array.from({ length: linhas }).map((_, i) => (
        <div key={i} className={styles.bloco} style={{ height: altura }} />
      ))}
    </div>
  );
}
