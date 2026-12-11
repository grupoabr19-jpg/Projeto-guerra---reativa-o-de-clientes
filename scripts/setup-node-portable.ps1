$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $PSScriptRoot
$toolsRoot = Join-Path $projectRoot ".tools"
$nodeRoot = Join-Path $toolsRoot "node"
$zipPath = Join-Path $toolsRoot "node-portable.zip"
$nodeVersion = "v22.14.0"
$downloadUrl = "https://nodejs.org/dist/$nodeVersion/node-$nodeVersion-win-x64.zip"
$extractRoot = Join-Path $toolsRoot "node-extract"
$pnpmVersion = "9.15.9"

New-Item -ItemType Directory -Force -Path $toolsRoot | Out-Null
Set-Location $projectRoot

if (-not (Test-Path (Join-Path $nodeRoot "node.exe"))) {
  Write-Host "Baixando Node.js portátil $nodeVersion..." -ForegroundColor Cyan
  Invoke-WebRequest -Uri $downloadUrl -OutFile $zipPath
  if (Test-Path $extractRoot) { Remove-Item -LiteralPath $extractRoot -Recurse -Force }
  Expand-Archive -LiteralPath $zipPath -DestinationPath $extractRoot -Force
  $extractedNode = Join-Path $extractRoot "node-$nodeVersion-win-x64"
  New-Item -ItemType Directory -Force -Path $nodeRoot | Out-Null
  Copy-Item -Path (Join-Path $extractedNode "*") -Destination $nodeRoot -Recurse -Force
  # A pasta extraída é temporária, mas não é necessária para bloquear o uso
  # do Node. Alguns arquivos internos do npm podem estar protegidos pelo
  # Windows; não falhe a instalação por causa da limpeza.
  Remove-Item -LiteralPath $zipPath -Force -ErrorAction SilentlyContinue
}

$env:Path = "$nodeRoot;$env:Path"
$env:COREPACK_HOME = Join-Path $toolsRoot "corepack"

Write-Host "Node portátil ativado nesta sessão." -ForegroundColor Green
node --version
npm --version
corepack enable
corepack prepare "pnpm@$pnpmVersion" --activate

$pnpmCmd = Join-Path $toolsRoot "pnpm.cmd"
if (-not (Test-Path $pnpmCmd)) {
  throw "O launcher $pnpmCmd não existe."
}

& $pnpmCmd --version
if ($LASTEXITCODE -ne 0) {
  throw "O pnpm portátil não iniciou corretamente."
}

Write-Host "Projetos localizados em: $projectRoot" -ForegroundColor Cyan
Write-Host "Agora execute: .\.tools\pnpm.cmd install; .\.tools\pnpm.cmd build" -ForegroundColor Green
