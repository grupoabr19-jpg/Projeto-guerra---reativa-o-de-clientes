param(
  [Parameter(Mandatory = $false)]
  [string]$HostName,

  [Parameter(Mandatory = $false)]
  [string]$UserName,

  [Parameter(Mandatory = $false)]
  [int]$Port = 22,

  [Parameter(Mandatory = $false)]
  [string]$RemotePath = "/public_html/abr-guerra.agenciaverticale.com.br",

  [Parameter(Mandatory = $false)]
  [string]$IdentityFile
)

$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent $PSScriptRoot
Set-Location $projectRoot

$nodeRoot = Join-Path $projectRoot ".tools\node"
$corepackHome = Join-Path $projectRoot ".tools\corepack"
$pnpmCmd = Join-Path $projectRoot ".tools\pnpm.cmd"
if (-not (Test-Path (Join-Path $nodeRoot "node.exe"))) {
  throw "Node portátil não encontrado em $nodeRoot."
}
if (-not (Test-Path $pnpmCmd)) {
  throw "pnpm portátil não encontrado em $pnpmCmd."
}

$env:Path = "$nodeRoot;$env:Path"
$env:COREPACK_HOME = $corepackHome

Write-Host "Construindo o frontend..." -ForegroundColor Cyan
& $pnpmCmd build
if ($LASTEXITCODE -ne 0) {
  throw "O build falhou; upload cancelado."
}

if (-not (Test-Path (Join-Path $projectRoot "dist\index.html"))) {
  throw "dist/index.html não foi gerado."
}

if ([string]::IsNullOrWhiteSpace($HostName)) {
  $HostName = Read-Host "Host SFTP da HostGator"
}
if ([string]::IsNullOrWhiteSpace($UserName)) {
  $UserName = Read-Host "Usuário SFTP da HostGator"
}

$batchFile = Join-Path $env:TEMP ("abr-guerra-sftp-" + [guid]::NewGuid().ToString("N") + ".txt")
try {
  $remote = $RemotePath.TrimEnd('/')
  @(
    "cd `"$remote`"",
    "put -r `"$projectRoot\dist\*`"",
    "bye"
  ) | Set-Content -LiteralPath $batchFile -Encoding ascii

  $sftpArgs = @("-b", $batchFile, "-P", $Port)
  if (-not [string]::IsNullOrWhiteSpace($IdentityFile)) {
    $sftpArgs += @("-i", $IdentityFile)
  }
  $sftpArgs += "$UserName@$HostName"

  Write-Host "Enviando dist para $UserName@$HostName`:$remote ..." -ForegroundColor Cyan
  & sftp @sftpArgs
  if ($LASTEXITCODE -ne 0) {
    throw "O upload SFTP falhou."
  }
  Write-Host "Publicação concluída." -ForegroundColor Green
}
finally {
  Remove-Item -LiteralPath $batchFile -Force -ErrorAction SilentlyContinue
}
