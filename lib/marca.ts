// Marca do app BIGO da BelPack Embalagens (mesmo visual da demonstração).
// As CORES ficam no globals.css ([data-marca="solucao"]); o id continua "solucao" para manter o mesmo estilo.

export type Marca = {
  id: "solucao";
  nome: string; // nome do app
  empresa: string; // quem fala com o cliente (WhatsApp)
  produto: string; // texto ao lado do logo na barra
  logo: { src: string; largura: number; altura: number };
  icone: string; // ícone da aba do navegador
  iconeApple: string; // ícone ao salvar na tela do celular
  corTema: string; // cor da barra do navegador no celular
  descricao: string;
  dicaLogin: string;
  exemploEmail: string;
  dominioEmail: string; // e-mails sugeridos ao criar acessos
};

export const MARCA: Marca = {
  id: "solucao",
  nome: "BIGO", // nome do app (aba do navegador, login, topo)
  empresa: "BelPack Embalagens", // quem fala com o cliente no WhatsApp
  produto: "BIGO",
  logo: { src: "/marca/belpack/logo.png", largura: 96, altura: 34 }, // logo BelPack recortado, fundo transparente
  icone: "/marca/solucao/icone-32.png",
  iconeApple: "/marca/solucao/apple-icon.png",
  corTema: "#092332",
  descricao: "App de vendas do Power BI: meta, clientes, títulos, pedidos e crédito.",
  dicaLogin: "Use o e-mail e a senha que você recebeu.",
  exemploEmail: "seuemail@empresa.com.br",
  dominioEmail: "demo.solucaointeligente.com",
};
