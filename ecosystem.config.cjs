// PM2 (mantém o app ligado no servidor e religa se cair ou se o servidor reiniciar).
// BIGO da BelPack na porta 3030 (3000 = plataforma, 3010 = robô do WhatsApp, 3020 = demonstração).
// Uso no servidor, dentro da pasta do projeto:  pm2 start ecosystem.config.cjs && pm2 save
module.exports = {
  apps: [
    {
      name: "belpack",
      script: "node_modules/next/dist/bin/next",
      args: "start -p 3030 -H 0.0.0.0",
      cwd: __dirname,
      env: { NODE_ENV: "production" },
      max_memory_restart: "400M",
    },
  ],
};
