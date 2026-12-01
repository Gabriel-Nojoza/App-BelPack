// PM2 (mantém o app ligado no servidor e religa se cair ou se o servidor reiniciar).
// Demonstração da Solução Inteligente na porta 3020 (a 3000 e a 3010 já são usadas pela plataforma).
// Uso no servidor, dentro da pasta do projeto:  pm2 start ecosystem.config.cjs && pm2 save
module.exports = {
  apps: [
    {
      name: "solucao-demo",
      script: "node_modules/next/dist/bin/next",
      args: "start -p 3020 -H 0.0.0.0",
      cwd: __dirname,
      env: { NODE_ENV: "production" },
      max_memory_restart: "400M",
    },
  ],
};
