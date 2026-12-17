# Read-only. Run after az login from a PowerShell terminal.
$ErrorActionPreference = 'Stop'
Get-Command az -ErrorAction Stop | Out-Null
$account = az account show --only-show-errors --output json
if ($LASTEXITCODE -ne 0) { throw 'Sign in with az login and select your intended subscription.' }
$subscription = $account | ConvertFrom-Json
if ($subscription.state -ne 'Enabled') { throw 'Select an enabled Azure subscription.' }
Write-Host "Active subscription: $($subscription.name)"
$raw = az provider list --subscription $subscription.id --only-show-errors --query "[].{Name:namespace,State:registrationState}" --output json
if ($LASTEXITCODE -ne 0) { throw 'Could not read resource providers. Check subscription access.' }
$providers = $raw | ConvertFrom-Json
$needed = 'Microsoft.ContainerRegistry','Microsoft.App','Microsoft.DBforMySQL','Microsoft.OperationalInsights','Microsoft.KeyVault'
foreach ($name in $needed) {
    $entry = $providers | Where-Object { $_.Name -eq $name }
    $state = if ($entry) { $entry.State } else { 'Unknown' }
    [pscustomobject]@{ Provider = $name; State = $state }
}
