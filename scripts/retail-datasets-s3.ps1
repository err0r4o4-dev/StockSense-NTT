[CmdletBinding()]
param(
    [ValidateSet('demo', 'favorita-full', 'm5', 'uci', 'all')]
    [string]$Dataset = 'demo',
    [string]$Bucket,
    [string]$Region = 'ap-southeast-1',
    [string]$Profile = 'stocksense-datasets',
    [switch]$IncludeRaw,
    [switch]$Execute
)

$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$awsDir = Join-Path $repo '.local/aws'
New-Item -ItemType Directory -Force $awsDir | Out-Null
$env:AWS_CONFIG_FILE = Join-Path $awsDir 'config'
$env:AWS_SHARED_CREDENTIALS_FILE = Join-Path $awsDir 'credentials'

function Invoke-Aws {
    param([Parameter(Mandatory)][string[]]$Arguments)
    & aws @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "AWS CLI failed (exit $LASTEXITCODE): aws $($Arguments -join ' ')"
    }
}

function Resolve-Source {
    param([Parameter(Mandatory)][string]$Path)
    $resolved = Join-Path $repo $Path
    if (-not (Test-Path -LiteralPath $resolved -PathType Container)) {
        throw "Dataset source directory not found: $resolved"
    }
    (Resolve-Path -LiteralPath $resolved).Path
}

function Get-Sha256Base64 {
    param([Parameter(Mandatory)][string]$Path)
    $hex = (Get-FileHash -Algorithm SHA256 -LiteralPath $Path).Hash
    $bytes = [byte[]]::new($hex.Length / 2)
    for ($i = 0; $i -lt $bytes.Length; $i++) {
        $bytes[$i] = [Convert]::ToByte($hex.Substring($i * 2, 2), 16)
    }
    [Convert]::ToBase64String($bytes)
}

$definitions = @{
    demo = @(
        @{ Source = '.local/datasets/favorita/evaluation-subset-v1/demo-import'; Prefix = 'stocksense/retail/favorita/evaluation-subset-v1/demo-import' },
        @{ Source = '.local/datasets/favorita/evaluation-subset-v1'; Prefix = 'stocksense/retail/favorita/evaluation-subset-v1/provenance'; Include = @('report.json', 'synthetic-scenarios.json') }
    )
    'favorita-full' = @(
        @{ Source = '.local/datasets/favorita/prepared-full-v1'; Prefix = 'stocksense/retail/favorita/prepared-full-v1' }
    )
    m5 = @(
        @{ Source = '.local/datasets/m5/prepared-v1'; Prefix = 'stocksense/retail/m5/prepared-v1' }
    )
    uci = @(
        @{ Source = '.local/datasets/uci/prepared-v3'; Prefix = 'stocksense/retail/uci/prepared-v3' }
    )
}

if (-not $Bucket -and $Execute) {
    throw '-Bucket is required with -Execute. Use a globally unique, non-sensitive bucket name.'
}

$selected = if ($Dataset -eq 'all') { @('demo', 'favorita-full', 'm5', 'uci') } else { @($Dataset) }
$records = [System.Collections.Generic.List[object]]::new()

foreach ($name in $selected) {
    $datasetDefinitions = @($definitions[$name])
    if ($IncludeRaw -and $name -eq 'favorita-full') {
        $datasetDefinitions += @{ Source = '.local/datasets/favorita/raw'; Prefix = 'stocksense/retail/favorita/raw' }
    }
    if ($IncludeRaw -and $name -eq 'm5') {
        $datasetDefinitions += @{ Source = '.local/datasets/m5/raw'; Prefix = 'stocksense/retail/m5/raw' }
    }
    if ($IncludeRaw -and $name -eq 'uci') {
        $datasetDefinitions += @{ Source = '.local/datasets/uci/raw'; Prefix = 'stocksense/retail/uci/raw' }
    }
    foreach ($definition in $datasetDefinitions) {
        $root = Resolve-Source $definition.Source
        $files = if ($definition.ContainsKey('Include')) {
            @($definition.Include | ForEach-Object { Join-Path $root $_ } | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf })
        } else {
            @(Get-ChildItem -LiteralPath $root -File -Recurse | ForEach-Object { $_.FullName })
        }
        foreach ($file in $files) {
            $relative = [IO.Path]::GetRelativePath($root, $file).Replace('\', '/')
            $item = Get-Item -LiteralPath $file
            $records.Add([pscustomobject]@{
                dataset = $name
                local_path = [IO.Path]::GetRelativePath($repo, $file).Replace('\', '/')
                key = "$($definition.Prefix)/$relative"
                bytes = [int64]$item.Length
                sha256 = (Get-FileHash -Algorithm SHA256 -LiteralPath $file).Hash.ToLowerInvariant()
            })
        }
    }
}

$manifest = [ordered]@{
    schema = 'stocksense.retail.s3-upload-manifest.v1'
    generated_at_utc = (Get-Date).ToUniversalTime().ToString('o')
    dataset = $Dataset
    region = $Region
    bucket = if ($Bucket) { $Bucket } else { '<set-at-execute>' }
    files = $records
    total_files = $records.Count
    total_bytes = ($records | Measure-Object -Property bytes -Sum).Sum
}
$manifestDir = Join-Path $repo '.local/datasets/s3-manifests'
New-Item -ItemType Directory -Force $manifestDir | Out-Null
$manifestPath = Join-Path $manifestDir "$Dataset-$((Get-Date).ToUniversalTime().ToString('yyyyMMddTHHmmssZ')).json"
$manifest | ConvertTo-Json -Depth 8 | Set-Content -Encoding UTF8 -LiteralPath $manifestPath
Write-Output ("DRY-RUN manifest: {0}" -f $manifestPath)
Write-Output ("Files: {0}; bytes: {1}" -f $records.Count, $manifest.total_bytes)

if (-not $Execute) {
    Write-Output 'No AWS write performed. Re-run with -Execute -Bucket <private-bucket> after STS succeeds.'
    exit 0
}

Invoke-Aws @('sts', 'get-caller-identity', '--profile', $Profile, '--region', $Region, '--output', 'json') | Out-Null
& aws s3api head-bucket --bucket $Bucket --profile $Profile --region $Region 2>$null
if ($LASTEXITCODE -ne 0) {
    Invoke-Aws @('s3api', 'create-bucket', '--bucket', $Bucket, '--region', $Region, '--create-bucket-configuration', "LocationConstraint=$Region", '--profile', $Profile)
}
Invoke-Aws @('s3api', 'put-public-access-block', '--bucket', $Bucket, '--public-access-block-configuration', 'BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true', '--profile', $Profile, '--region', $Region)
Invoke-Aws @('s3api', 'put-bucket-ownership-controls', '--bucket', $Bucket, '--ownership-controls', 'Rules=[{ObjectOwnership=BucketOwnerEnforced}]', '--profile', $Profile, '--region', $Region)
Invoke-Aws @('s3api', 'put-bucket-encryption', '--bucket', $Bucket, '--server-side-encryption-configuration', '{"Rules":[{"ApplyServerSideEncryptionByDefault":{"SSEAlgorithm":"AES256"}}]}', '--profile', $Profile, '--region', $Region)
Invoke-Aws @('s3api', 'put-bucket-versioning', '--bucket', $Bucket, '--versioning-configuration', 'Status=Enabled', '--profile', $Profile, '--region', $Region)
$lifecyclePath = Join-Path $awsDir 'retail-lifecycle.json'
@'
{
  "Rules": [{
    "ID": "abort-incomplete-multipart-after-one-day",
    "Status": "Enabled",
    "Filter": {"Prefix": ""},
    "AbortIncompleteMultipartUpload": {"DaysAfterInitiation": 1}
  }]
}
'@ | Set-Content -Encoding UTF8 -LiteralPath $lifecyclePath
Invoke-Aws @('s3api', 'put-bucket-lifecycle-configuration', '--bucket', $Bucket, '--lifecycle-configuration', "file://$lifecyclePath", '--profile', $Profile, '--region', $Region)

foreach ($item in $records) {
    $source = Join-Path $repo $item.local_path.Replace('/', '\')
    Invoke-Aws @('s3', 'cp', $source, "s3://$Bucket/$($item.key)", '--only-show-errors', '--checksum-algorithm', 'SHA256', '--profile', $Profile, '--region', $Region)
}

$verified = 0
foreach ($item in $records) {
    $source = Join-Path $repo $item.local_path.Replace('/', '\')
    $head = Invoke-Aws @('s3api', 'head-object', '--bucket', $Bucket, '--key', $item.key, '--checksum-mode', 'ENABLED', '--query', '{bytes:ContentLength,sha256:ChecksumSHA256,sse:ServerSideEncryption}', '--output', 'json', '--profile', $Profile, '--region', $Region) | ConvertFrom-Json
    if ([int64]$head.bytes -ne [int64]$item.bytes) {
        throw "S3 byte-count mismatch for $($item.key): expected $($item.bytes), got $($head.bytes)"
    }
    $expectedChecksum = Get-Sha256Base64 $source
    if (-not $head.sha256 -or $head.sha256 -ne $expectedChecksum) {
        throw "S3 SHA-256 checksum mismatch or missing checksum for $($item.key)"
    }
    if ($head.sse -ne 'AES256') {
        throw "S3 encryption mismatch for $($item.key): expected AES256, got $($head.sse)"
    }
    $verified++
}

$manifest | ConvertTo-Json -Depth 8 | Set-Content -Encoding UTF8 -LiteralPath $manifestPath
Invoke-Aws @('s3', 'cp', $manifestPath, "s3://$Bucket/stocksense/retail/provenance/$([IO.Path]::GetFileName($manifestPath))", '--only-show-errors', '--checksum-algorithm', 'SHA256', '--profile', $Profile, '--region', $Region)
Write-Output "Uploaded and verified $verified objects to s3://$Bucket/"
Write-Output 'Bucket remains private; no StockSense operational import was performed.'
