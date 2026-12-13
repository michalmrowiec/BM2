# Publishes BM2 to Webio: asks for the WebDeploy password, uploads, then checks the site.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Set-Location $PSScriptRoot

# Not in the repo: it holds the host and user name (docs/deploy-webio.md).
$profilePath = 'src/BM2.Server/Properties/PublishProfiles/Webio.pubxml'
if (-not (Test-Path $profilePath)) { throw "Missing $profilePath" }
$site = ([xml](Get-Content $profilePath)).Project.PropertyGroup.SiteUrlToLaunchAfterPublish.TrimEnd('/')

Write-Host "Deploying $(git log -1 --format='%h %s') ($(git branch --show-current)) to $site"
if (git status --porcelain) { Write-Host 'Uncommitted changes will be deployed too.' -ForegroundColor Yellow }
Write-Host 'Back up the database first: new migrations run on the first start. Ctrl+C cancels.' -ForegroundColor Yellow

$password = [Net.NetworkCredential]::new('', (Read-Host 'WebDeploy password' -AsSecureString)).Password
if (-not $password) { throw 'Empty password.' }

# Escaped, because MSBuild gives % ; and , a meaning of their own.
$escaped = [uri]::EscapeDataString($password)
Write-Host 'Building and uploading, this takes a few minutes...'
dotnet publish src/BM2.Server -p:PublishProfile=Webio "-p:Password=$escaped" -tl:off -v:n |
    Select-String 'Adding|Updating|Deleting|Publish Succeeded|error|ERROR_' |
    ForEach-Object { $_.Line.Replace($password, '***').Replace($escaped, '***') }
if ($LASTEXITCODE -ne 0) {
    Write-Host 'Publish FAILED. ERROR_USER_UNAUTHORIZED means a wrong WebDeploy password.' -ForegroundColor Red
    exit 1
}

$failed = $false
foreach ($check in @(@('/health', 200), @('/Account/Login', 200), @('/api/wallets', 401))) {
    $status = curl.exe -s -m 180 -o NUL -w '%{http_code}' "$site$($check[0])"
    $ok = $status -eq $check[1]
    if (-not $ok) { $failed = $true }
    Write-Host "$($check[0]) $status" -ForegroundColor $(if ($ok) { 'Green' } else { 'Red' })
}
if ($failed) {
    Write-Host 'Published, but the site does not answer as expected.' -ForegroundColor Red
    exit 1
}
Write-Host 'Done.' -ForegroundColor Green
