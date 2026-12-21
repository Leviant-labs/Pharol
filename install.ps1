$ErrorActionPreference = 'Stop'

$repo = if ($env:PHAROL_REPO) { $env:PHAROL_REPO } else { 'Leviant-labs/Pharol' }
$installDir = if ($env:PHAROL_INSTALL_DIR) { $env:PHAROL_INSTALL_DIR } else { Join-Path $env:LOCALAPPDATA 'Pharol\cli' }
$binDir = if ($env:PHAROL_BIN_DIR) { $env:PHAROL_BIN_DIR } else { Join-Path $env:LOCALAPPDATA 'Pharol\bin' }
$noModifyPath = ($env:PHAROL_NO_MODIFY_PATH -eq '1')
$requestedVersion = if ($env:PHAROL_VERSION) { $env:PHAROL_VERSION } else { '' }

function Fail([string]$message) {
  Write-Error "pharol-install error: $message"
  exit 1
}

# 1. Verify Node.js >= 20.18.1
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
  Fail 'Node.js >= 20.18.1 is required. Install Node.js from https://nodejs.org/ and re-run.'
}

& $nodeCmd.Source -e '
  const [maj, min, pat] = process.versions.node.split(".").map(Number);
  const ok = maj > 20 || (maj === 20 && (min > 18 || (min === 18 && pat >= 1)));
  if (!ok) {
    console.error("Found Node.js " + process.versions.node + ", require >= 20.18.1");
    process.exit(1);
  }
'
if ($LASTEXITCODE -ne 0) {
  exit $LASTEXITCODE
}

# 2. Resolve npm-cli.js directly from Node installation to avoid broken npm wrappers.
$nodeDir = Split-Path -Parent $nodeCmd.Source
$npmCliCandidates = @(
  (Join-Path $nodeDir 'node_modules\npm\bin\npm-cli.js'),
  (Join-Path $nodeDir '..\lib\node_modules\npm\bin\npm-cli.js')
)
$npmCli = $npmCliCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1

function Invoke-Npm([string[]]$npmArgs) {
  if ($npmCli) {
    & $nodeCmd.Source $npmCli @npmArgs
  } else {
    $npmCmd = Get-Command npm.cmd -ErrorAction SilentlyContinue
    if (-not $npmCmd) { $npmCmd = Get-Command npm -ErrorAction SilentlyContinue }
    if (-not $npmCmd) { Fail 'npm is required alongside Node.js.' }
    & $npmCmd.Source @npmArgs
  }
  if ($LASTEXITCODE -ne 0) {
    Fail "npm exited with code $LASTEXITCODE"
  }
}

function Resolve-LatestTag([string]$targetRepo) {
  $latestUrl = "https://github.com/$targetRepo/releases/latest"
  try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $req = [System.Net.HttpWebRequest]::Create($latestUrl)
    $req.Method = 'HEAD'
    $req.AllowAutoRedirect = $true
    $req.UserAgent = 'pharol-installer'
    $resp = $req.GetResponse()
    try {
      $finalUri = $resp.ResponseUri.AbsoluteUri
    } finally {
      $resp.Close()
    }
    if ($finalUri -match '/releases/tag/([^/?#]+)') {
      return $matches[1]
    }
  } catch {
    # Fall through to GitHub Releases API
  }

  try {
    $apiResp = Invoke-RestMethod -Uri "https://api.github.com/repos/$targetRepo/releases/latest" -Headers @{ 'User-Agent' = 'pharol-installer' }
    if ($apiResp.tag_name) {
      return [string]$apiResp.tag_name
    }
  } catch {
    # Handled below
  }

  Fail "Could not determine the latest release tag for $targetRepo. Set `$env:PHAROL_VERSION (e.g. '0.2.1')."
}

$tempDir = $null
try {
  if ($env:PHAROL_TARBALL_PATH) {
    if (-not (Test-Path $env:PHAROL_TARBALL_PATH)) {
      Fail "PHAROL_TARBALL_PATH does not exist: $($env:PHAROL_TARBALL_PATH)"
    }
    $tarballFile = (Resolve-Path $env:PHAROL_TARBALL_PATH).Path
    Write-Host "Installing Pharol CLI from local tarball: $tarballFile"
  } else {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    if ($requestedVersion) {
      $ver = $requestedVersion.TrimStart('v')
      $tag = "v$ver"
    } else {
      $tag = Resolve-LatestTag $repo
      $ver = $tag.TrimStart('v')
    }

    $tarballName = "leviant-labs-pharol-cli-$ver.tgz"
    $baseUrl = "https://github.com/$repo/releases/download/$tag"
    $tempDir = Join-Path ([System.IO.Path]::GetTempPath()) ("pharol-install-" + [Guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $tempDir -Force | Out-Null

    $tarballFile = Join-Path $tempDir $tarballName
    $sumsFile = Join-Path $tempDir 'SHA256SUMS.txt'

    Write-Host "Downloading Pharol CLI $tag from $repo..."
    Invoke-WebRequest -Uri "$baseUrl/$tarballName" -OutFile $tarballFile -UseBasicParsing
    Invoke-WebRequest -Uri "$baseUrl/SHA256SUMS.txt" -OutFile $sumsFile -UseBasicParsing

    $expectedLine = Get-Content $sumsFile | Where-Object {
      $_ -match ('^([0-9a-fA-F]{64})\s+\*?' + [regex]::Escape($tarballName) + '\s*$')
    } | Select-Object -First 1

    if (-not $expectedLine) {
      Fail "Checksum entry for $tarballName not found in SHA256SUMS.txt."
    }
    $expectedHash = ($expectedLine -split '\s+')[0].ToLowerInvariant()
    $actualHash = (Get-FileHash -Path $tarballFile -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($actualHash -ne $expectedHash) {
      Fail "SHA-256 checksum mismatch for ${tarballName}: expected $expectedHash, got $actualHash."
    }
    Write-Host "Verified SHA-256 checksum for $tarballName."
  }

  New-Item -ItemType Directory -Path $installDir -Force | Out-Null
  Write-Host "Installing into $installDir..."
  Invoke-Npm @('install', '--no-audit', '--no-fund', '--omit=dev', '--prefix', $installDir, $tarballFile)

  $entryJs = Join-Path $installDir 'node_modules\@leviant-labs\pharol-cli\dist\cli.js'
  if (-not (Test-Path $entryJs)) {
    Fail "Installed CLI entry not found: $entryJs"
  }

  New-Item -ItemType Directory -Path $binDir -Force | Out-Null
  $cmdShim = Join-Path $binDir 'pharol.cmd'
  $ps1Shim = Join-Path $binDir 'pharol.ps1'

  $cmdContent = "@echo off`r`nnode `"$entryJs`" %*`r`nexit /b %ERRORLEVEL%`r`n"
  Set-Content -Path $cmdShim -Value $cmdContent -Encoding Ascii -NoNewline

  $ps1Content = "node `"$entryJs`" @args`r`nexit `$LASTEXITCODE`r`n"
  Set-Content -Path $ps1Shim -Value $ps1Content -Encoding Utf8

  if (-not $noModifyPath) {
    $normBin = $binDir.TrimEnd('\')
    $userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
    $userEntries = @()
    if ($userPath) {
      $userEntries = $userPath -split ';' | Where-Object { $_ }
    }
    $hasUserEntry = $userEntries | Where-Object { $_.TrimEnd('\') -ieq $normBin }
    if (-not $hasUserEntry) {
      $newUserPath = (@($userEntries) + @($binDir)) -join ';'
      [Environment]::SetEnvironmentVariable('Path', $newUserPath, 'User')
      Write-Host "Added $binDir to your User PATH."
    }

    $sessionEntries = @()
    if ($env:Path) {
      $sessionEntries = $env:Path -split ';' | Where-Object { $_ }
    }
    $hasSessionEntry = $sessionEntries | Where-Object { $_.TrimEnd('\') -ieq $normBin }
    if (-not $hasSessionEntry) {
      $env:Path = (@($binDir) + @($sessionEntries)) -join ';'
    }
  }

  $versionOut = (& $cmdShim --version).Trim()
  Write-Host ''
  Write-Host "Pharol CLI $versionOut installed successfully!"
  Write-Host "Binary: $cmdShim"
  if (-not $noModifyPath) {
    Write-Host 'New terminals will have `pharol` on PATH automatically (and it is active in this session).'
  }
  Write-Host ''
  Write-Host 'Next steps:'
  Write-Host '  pharol --help'
  Write-Host '  pharol plugin install antigravity   # or: claude | opencode | cursor'
} finally {
  if ($tempDir -and (Test-Path $tempDir)) {
    Remove-Item -Path $tempDir -Recurse -Force -ErrorAction SilentlyContinue
  }
}
