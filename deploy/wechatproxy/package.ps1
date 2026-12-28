$ErrorActionPreference = 'Stop'
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$packageDirectory = Join-Path $projectRoot '.checks/wechatproxy-package'
New-Item -ItemType Directory -Path (Join-Path $packageDirectory 'cmd/wechatproxy') -Force | Out-Null
Copy-Item -LiteralPath (Join-Path $projectRoot 'Dockerfile.wechatproxy') -Destination (Join-Path $packageDirectory 'Dockerfile')
foreach ($file in @('go.mod', 'go.sum', 'cmd/wechatproxy/main.go', 'cmd/wechatproxy/storage_probe.go')) {
    Copy-Item -LiteralPath (Join-Path $projectRoot $file) -Destination (Join-Path $packageDirectory $file)
}
$archive = Join-Path $projectRoot '.checks/wechatproxy-source.zip'
Compress-Archive -Path (Join-Path $packageDirectory '*') -DestinationPath $archive -Force
Write-Output $archive
