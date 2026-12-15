param([switch]$DatabaseOnly, [switch]$Stop)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$cluster = Join-Path $PSScriptRoot 'data\pg'
$passwordFile = Join-Path $PSScriptRoot 'data\demo-password'
if ($Stop) {
    pg_ctl -D $cluster stop -m fast
    exit $LASTEXITCODE
}
if (!(Test-Path -LiteralPath (Join-Path $cluster 'PG_VERSION'))) {
    New-Item -ItemType Directory -Path 'data' -Force | Out-Null
    $password = [Guid]::NewGuid().ToString('N')
    Set-Content -LiteralPath $passwordFile -Value $password -Encoding ascii
    initdb -D $cluster -U anyi_demo --locale=C -E UTF8 -A scram-sha-256 --pwfile="$passwordFile"
    if ($LASTEXITCODE) { throw "initdb failed" }
}
pg_ctl -D $cluster status | Out-Null
if ($LASTEXITCODE) {
    pg_ctl -D $cluster -l "$PSScriptRoot\data\pg.log" -o "-p 55432 -h 127.0.0.1" -w start
    if ($LASTEXITCODE) { throw "PostgreSQL startup failed" }
}
$password = Get-Content -LiteralPath $passwordFile
$env:DATABASE_URL = "postgres://anyi_demo:${password}@127.0.0.1:55432/postgres?sslmode=disable"
$env:DEMO = '1'
$env:STAFF_ORIGIN = ''
$loginFile = Join-Path $PSScriptRoot 'data\demo-login.txt'
if (!(Test-Path -LiteralPath $loginFile)) {
    Set-Content -LiteralPath $loginFile -Value ([Guid]::NewGuid().ToString('N').Substring(0,16)) -Encoding ascii
}
$env:ADMIN_PASSWORD = Get-Content -LiteralPath $loginFile
if (!$DatabaseOnly) { npm.cmd start }
