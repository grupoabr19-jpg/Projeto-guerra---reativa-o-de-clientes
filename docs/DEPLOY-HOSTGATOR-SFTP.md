# Publicação do frontend na HostGator via SFTP

## Pelo VS Code

### Node.js portátil

Se o Node.js não estiver instalado no Windows, execute uma vez no terminal do VS Code:

```powershell
.\scripts\setup-node-portable.ps1
```

Isso mantém o Node dentro de `.tools`, sem instalação global. A ativação vale para a sessão atual do terminal; se abrir outro terminal, execute o script novamente.

1. Instale a extensão **SFTP** (`Natizyskunk.sftp`) no VS Code.
2. A configuração `.vscode/sftp.json` contém um único contexto local: `dist`. Confira o `remotePath` para que ele aponte para o Document Root correto do subdomínio. Não adicione senha ao arquivo; a extensão deve solicitá-la.
3. Execute no terminal do VS Code:

```powershell
.\.tools\pnpm.cmd build
```

4. No painel de comandos, execute `SFTP: Upload Folder` e selecione somente a pasta `dist` (nunca a raiz do projeto).

Se precisar ajustar a conexão FTPS, altere somente:
   - `host`: hostname FTP/FTPS fornecido pela HostGator;
   - `username`: usuário da conta HostGator;
   - `remotePath`: pasta raiz do subdomínio. Confirme o caminho real no cPanel/Document Root antes de publicar.

A extensão envia os arquivos individualmente e não faz publicação transacional: uma queda de conexão pode deixar uma versão parcial no servidor. Se isso ocorrer, reconecte e envie novamente a pasta `dist`. Para garantir troca atômica entre versões, é necessário um processo de publicação com staging e promoção no servidor.

## Pelo script

O script compila e envia somente o conteúdo de `dist`:

```powershell
.\scripts\deploy-hostgator.ps1 `
  -HostName "HOST_SFTP_DA_HOSTGATOR" `
  -UserName "USUARIO_HOSTGATOR" `
  -RemotePath "/public_html/abr-guerra.agenciaverticale.com.br"
```

Com chave SSH:

```powershell
.\scripts\deploy-hostgator.ps1 `
  -HostName "HOST_SFTP_DA_HOSTGATOR" `
  -UserName "USUARIO_HOSTGATOR" `
  -IdentityFile "C:\caminho\da\chave"
```

O script usa o `sftp.exe` do OpenSSH do Windows (SSH, normalmente porta 22); ele é uma conexão diferente da configuração FTPS da extensão (FTP com TLS, porta 21). Para o primeiro acesso SSH, confirme a impressão digital do servidor com a HostGator.

## Observações

- O frontend deve usar `https://api-guerra.agenciaverticale.com.br` como URL pública do PocketBase no `.env.production` antes do build.
- Não envie `.env`, `pocketbase`, `node_modules`, `src` ou chaves SSH para a HostGator.
- O perfil do VS Code está limitado ao contexto `dist`; confirme a pasta selecionada antes de iniciar qualquer upload.
- Se o subdomínio mostrar listagem de arquivos ou erro 404, confirme no cPanel o **Document Root** real e ajuste `remotePath`.
