#requires -Version 7.2
[CmdletBinding()]
param(
    [ValidateSet('demo', 'favorita-full', 'm5', 'uci', 'all')]
    [string]$Dataset = 'demo',
    [string]$Bucket = 'stocksense-retail-datasets-163362228763-ap-southeast-1',
    [ValidateSet('ap-southeast-1')][string]$Region = 'ap-southeast-1',
    [string]$Profile = 'stocksense-datasets',
    [string]$ExpectedAccount,
    [switch]$Execute
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$env:AWS_CONFIG_FILE = Join-Path $repo '.local/aws/config'
$env:AWS_SHARED_CREDENTIALS_FILE = Join-Path $repo '.local/aws/credentials'

function Invoke-Aws {
    param([Parameter(Mandatory)][string[]]$Arguments)
    $result = & aws @Arguments
    if ($LASTEXITCODE -ne 0) { throw "AWS command failed: $($Arguments[0..1] -join ' ')" }
    $result
}

if ($Execute -and ($Dataset -ne 'demo' -or $ExpectedAccount -notmatch '^\d{12}$')) {
    throw 'Execute supports the small demo only and requires -ExpectedAccount. Full datasets: use documented sync/verification commands.'
}
if ($Execute -and $Bucket -ne "stocksense-retail-datasets-$ExpectedAccount-$Region") {
    throw 'Only the dedicated retail dataset bucket is supported.'
}

$definitions = @{
    demo = @(
        @{ Source = '.local/datasets/favorita/evaluation-subset-v1/demo-import'; Prefix = 'stocksense/retail/favorita/evaluation-subset-v1/demo-import' },
        @{ Source = '.local/datasets/favorita/evaluation-subset-v1'; Prefix = 'stocksense/retail/favorita/evaluation-subset-v1/provenance'; Include = @('report.json', 'synthetic-scenarios.json') }
    )
    'favorita-full' = @(@{ Source = '.local/datasets/favorita/prepared-full-v1'; Prefix = 'stocksense/retail/favorita/prepared-full-v1' })
    m5 = @(@{ Source = '.local/datasets/m5/prepared-v1'; Prefix = 'stocksense/retail/m5/prepared-v1' })
    uci = @(@{ Source = '.local/datasets/uci/prepared-v3'; Prefix = 'stocksense/retail/uci/prepared-v3' })
}
$selected = if ($Dataset -eq 'all') { @('demo', 'favorita-full', 'm5', 'uci') } else { @($Dataset) }
$records = [System.Collections.Generic.List[object]]::new()
foreach ($name in $selected) {
    foreach ($definition in $definitions[$name]) {
        $root = (Resolve-Path -LiteralPath (Join-Path $repo $definition.Source)).Path
        $files = if ($definition.ContainsKey('Include')) {
            @($definition.Include | ForEach-Object { Get-Item -LiteralPath (Join-Path $root $_) })
        } else { @(Get-ChildItem -LiteralPath $root -File -Recurse) }
        foreach ($file in ($files | Sort-Object FullName)) {
            if ($file.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Symlink artifacts are not supported.' }
            $relative = [IO.Path]::GetRelativePath($root, $file.FullName).Replace('\', '/')
            $records.Add([pscustomobject]@{
                dataset = $name
                local_path = [IO.Path]::GetRelativePath($repo, $file.FullName).Replace('\', '/')
                key = "$($definition.Prefix)/$relative"
                bytes = [int64]$file.Length
                sha256 = (Get-FileHash -Algorithm SHA256 -LiteralPath $file.FullName).Hash.ToLowerInvariant()
            })
        }
    }
}
$manifest = [ordered]@{
    schema = 'stocksense.retail.s3-upload-manifest.v1'
    dataset = $Dataset; region = $Region; bucket = $Bucket
    files = @($records.ToArray())
    total_files = $records.Count
    total_bytes = [int64](($records | Measure-Object -Property bytes -Sum).Sum)
}
$manifestDir = Join-Path $repo '.local/datasets/s3-manifests'
New-Item -ItemType Directory -Force $manifestDir | Out-Null
$manifestText = ($manifest | ConvertTo-Json -Depth 8) + "`n"
$manifestHash = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($manifestText))).ToLowerInvariant()
$manifestPath = Join-Path $manifestDir "$Dataset-$manifestHash.json"
if (-not (Test-Path -LiteralPath $manifestPath)) {
    [IO.File]::WriteAllText($manifestPath, $manifestText, [Text.UTF8Encoding]::new($false))
}
Write-Output "Manifest: $manifestPath"
Write-Output "Files: $($records.Count); bytes: $($manifest.total_bytes)"
if (-not $Execute) { Write-Output 'Local preview only; no AWS requests or writes.'; return }

$identity = Invoke-Aws @('sts', 'get-caller-identity', '--profile', $Profile, '--region', $Region, '--output', 'json') | ConvertFrom-Json
if ($identity.Account -ne $ExpectedAccount) { throw 'Unexpected AWS account.' }
$common = @('--bucket', $Bucket, '--expected-bucket-owner', $ExpectedAccount, '--profile', $Profile, '--region', $Region, '--output', 'json')
$block = Invoke-Aws (@('s3api', 'get-public-access-block') + $common) | ConvertFrom-Json
foreach ($property in $block.PublicAccessBlockConfiguration.PSObject.Properties) {
    if ($property.Value -ne $true) { throw 'Bucket public access block must be enabled.' }
}
$ownership = Invoke-Aws (@('s3api', 'get-bucket-ownership-controls') + $common) | ConvertFrom-Json
if ($ownership.OwnershipControls.Rules[0].ObjectOwnership -ne 'BucketOwnerEnforced') { throw 'Bucket ownership control is unsafe.' }
$version = Invoke-Aws (@('s3api', 'get-bucket-versioning') + $common) | ConvertFrom-Json
if ($version.Status -ne 'Enabled') { throw 'Bucket versioning must be enabled.' }

$verified = 0
$uploaded = 0
foreach ($item in $records) {
    $source = Join-Path $repo $item.local_path
    if ($item.bytes -ge 1MB) { throw 'Demo upload is restricted to small files.' }
    $checksum = [Convert]::ToBase64String([Convert]::FromHexString($item.sha256))
    $headText = & aws s3api head-object @common --key $item.key --checksum-mode ENABLED 2>&1
    $headExit = $LASTEXITCODE
    if ($headExit -ne 0) {
        if (($headText -join "`n") -notmatch '\(404\)') { throw 'S3 head failed; no upload attempted.' }
        Invoke-Aws (@('s3api', 'put-object') + $common + @('--key', $item.key, '--body', $source,
            '--if-none-match', '*', '--checksum-sha256', $checksum, '--server-side-encryption', 'AES256')) | Out-Null
        $uploaded++
        $headText = Invoke-Aws (@('s3api', 'head-object') + $common + @('--key', $item.key, '--checksum-mode', 'ENABLED'))
    }
    $head = ($headText -join "`n") | ConvertFrom-Json
    if ($head.ContentLength -ne $item.bytes -or $head.ChecksumSHA256 -ne $checksum -or $head.ServerSideEncryption -ne 'AES256') {
        throw "Existing object differs; preserve it and review a new dataset version: $($item.key)"
    }
    $verified++
}
Write-Output "Verified $verified objects; uploaded $uploaded new objects. Existing objects and bucket settings were preserved."
