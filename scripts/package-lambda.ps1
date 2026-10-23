param(
    [string]$OutputDirectory = "dist/lambda"
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    throw "Docker with Buildx is required to package the Linux arm64 Lambda artifact."
}

$repositoryRoot = Split-Path -Parent $PSScriptRoot
$destination = Join-Path $repositoryRoot $OutputDirectory
New-Item -ItemType Directory -Force -Path $destination | Out-Null

docker buildx build `
    --platform linux/arm64 `
    --target lambda-artifact `
    --output "type=local,dest=$destination" `
    --file (Join-Path $repositoryRoot "services/api/Dockerfile") `
    $repositoryRoot

if ($LASTEXITCODE -ne 0) {
    throw "Lambda Docker build failed with exit code $LASTEXITCODE."
}

$artifact = Join-Path $destination "bootstrap.zip"
if (-not (Test-Path -LiteralPath $artifact)) {
    throw "Lambda artifact was not produced: $artifact"
}

Write-Output "Lambda artifact: $artifact"
