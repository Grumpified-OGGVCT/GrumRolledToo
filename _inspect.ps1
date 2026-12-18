Write-Output "== package.json =="
Get-Content -Raw package.json
Write-Output "== top-level =="
Get-ChildItem -Force | Select-Object Name, Mode
