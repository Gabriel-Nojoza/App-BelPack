# Publicar o BIGO da BelPack na VPS (sem domínio, pelo IP)

Endereço final: **http://72.60.12.165:3030**
Não mexe na plataforma (porta 3000), no robô do WhatsApp (3010) nem na demonstração (3020).
Os comandos são para o terminal da VPS (Hostinger > VPS > Terminal do navegador, ou SSH como root).

## 1. Conferir o Node no servidor
```bash
node -v
```
Precisa ser **20.9 ou mais novo** (o Next.js 16 exige). A demonstração já roda com v20.20.2, então está ok.

## 2. Trazer o código
O repositório é público (decisão do Gabriel em 01/12/2026): baixa sem senha nem chave.
```bash
cd /root
git clone https://github.com/Gabriel-Nojoza/App-BelPack.git belpack
cd belpack
```
Como é público, **nenhuma senha pode entrar em commit** (o `.env.local` fica fora do git).

## 3. Configuração (só a parte pública)
```bash
nano .env.local
```
Colar estas 2 linhas e salvar (Ctrl+O, Enter, Ctrl+X):
```
NEXT_PUBLIC_SUPABASE_URL=https://vmknslgcchpaqjtwogyt.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=(a "anon" / publishable key do projeto belpack no Supabase)
```
Nada mais: as chaves do Power BI e a chave secreta do Supabase **não** vão para o servidor (ficam no Supabase,
em Edge Functions > Secrets). O `NEXT_PUBLIC_ROBOS_LOCAIS` também não: no servidor o app usa os robôs publicados.

## 4. Instalar e montar
```bash
npm ci
npm run build
```

## 5. Ligar com o PM2
```bash
pm2 start ecosystem.config.cjs
pm2 save
pm2 list
```
Deve aparecer `belpack` como **online**, ao lado do `solucao-demo` e do `dashpro-app`.

## 6. Abrir a porta 3030
```bash
ufw status
ufw allow 3030/tcp
```
(Se o `ufw status` disser "inactive", pule o `ufw allow`.)
No painel da Hostinger: VPS > Firewall > se existir regra, adicionar **TCP 3030** liberado.

## 7. Testar
No navegador (computador ou celular): **http://72.60.12.165:3030**

## Atualizar depois (quando o código mudar)
```bash
cd /root/belpack
git pull
npm ci
npm run build
pm2 restart belpack
```

## Domínio: belpackbigo.com.br (com https)
Domínio exclusivo da BelPack, comprado na Hostinger em 01/12/2026 (renova a R$ 64,99/ano em 01/12/2027).

### 1. Apontar o domínio para a VPS (painel da Hostinger)
Domínios > belpackbigo.com.br > **DNS / Zona DNS**:
- registro **A**, nome **@**, aponta para **72.60.12.165** (apagar outros registros A do @, se houver)
- registro **CNAME**, nome **www**, aponta para **belpackbigo.com.br**
Leva de alguns minutos a algumas horas. Para conferir (no PC ou na VPS): `nslookup belpackbigo.com.br` deve mostrar 72.60.12.165.

### 2. nginx (na VPS)
```bash
cd /root/belpack && git pull
cp deploy/nginx-belpackbigo.conf /etc/nginx/sites-available/belpackbigo
ln -s /etc/nginx/sites-available/belpackbigo /etc/nginx/sites-enabled/belpackbigo
nginx -t && systemctl reload nginx
```
`nginx -t` tem que dizer "syntax is ok" e "test is successful".

### 3. Cadeado (https) com o certbot
Só depois que o nslookup já mostrar 72.60.12.165:
```bash
certbot --nginx -d belpackbigo.com.br -d www.belpackbigo.com.br
```
Quando perguntar, escolher **redirecionar** o http para o https. O certificado renova sozinho.

### 4. Testar e fechar a porta 3030
Abrir **https://belpackbigo.com.br** (cadeado no navegador). Funcionando, a porta 3030 não precisa mais ficar aberta:
```bash
ufw delete allow 3030/tcp
```
