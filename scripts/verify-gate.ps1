$ErrorActionPreference = "Continue"

$startTime = (Get-Date).ToUniversalTime()
$commitHead = (git rev-parse HEAD).Trim()
$results = @()
$allPassed = $true

function Run-Gate {
    param([string]$Name, [string]$Command)
    Write-Host "==> [$Name] $Command"
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    Invoke-Expression $Command
    $code = $LASTEXITCODE
    $sw.Stop()
    $ok = ($code -eq 0)
    if (-not $ok) { $script:allPassed = $false }
    $script:results += [ordered]@{
        name = $Name
        command = $Command
        exitCode = $code
        status = if ($ok) { "PASS" } else { "FAIL" }
        elapsedMs = [int]$sw.ElapsedMilliseconds
    }
}

Run-Gate "cargo_test" "cargo test --manifest-path src-tauri/Cargo.toml --offline --quiet"
Run-Gate "unit_tests" "npm run test:unit"
Run-Gate "frontend_build" "npm run build"
Run-Gate "tauri_debug_build" "cargo build --manifest-path src-tauri/Cargo.toml --features tauri/custom-protocol --offline --quiet"
Run-Gate "wdio_e2e" "npx wdio run wdio.conf.ts"

# 런타임 로그 검증 (파일 없음 / 빈 출력 / ERROR > 0 / TEMP_DBG > 0 모두 FAIL)
$logPath = Join-Path $env:APPDATA "com.glance.browser\logs\glance-runtime.log"
$logCheck = [ordered]@{
    name = "runtime_log_check"
    path = $logPath
    exists = $false
    recentLines = 0
    errorCount = -1
    tempDbgCount = -1
    status = "FAIL"
}

if (Test-Path $logPath) {
    $logCheck.exists = $true
    $cutoff = $startTime.ToString("yyyy-MM-ddTHH:mm:")
    $recent = Get-Content $logPath -Tail 1500 | Where-Object { $_ -match '"timestamp":"' }
    if ($recent.Count -gt 0) {
        $tailRun = $recent | Select-Object -Last 200
        $errCount = ($tailRun | Select-String '"level":"ERROR"').Count
        $dbgCount = ($tailRun | Select-String '\[TEMP_DBG\]').Count
        $logCheck.recentLines = $tailRun.Count
        $logCheck.errorCount = $errCount
        $logCheck.tempDbgCount = $dbgCount
        if ($errCount -eq 0 -and $dbgCount -eq 0) {
            $logCheck.status = "PASS"
        } else {
            $allPassed = $false
        }
    } else {
        $allPassed = $false
    }
} else {
    $allPassed = $false
}

$results += $logCheck

$report = [ordered]@{
    status = if ($allPassed) { "PASS" } else { "FAIL" }
    commitHead = $commitHead
    generatedAtUtc = (Get-Date).ToUniversalTime().ToString("o")
    gates = $results
}

$reportJson = $report | ConvertTo-Json -Depth 5
Set-Content -Path "verify-report.json" -Value $reportJson -Encoding UTF8
Write-Host $reportJson

if (-not $allPassed) {
    exit 1
}
exit 0
