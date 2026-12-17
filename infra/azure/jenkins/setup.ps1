param(
    [string]$AdminIPv4,
    [string]$Location = 'centralindia',
    [string]$Size = 'Standard_B2s'
)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
foreach ($tool in 'az','terraform','ssh','ssh-keygen') {
    Get-Command $tool -ErrorAction Stop | Out-Null
}
function Confirm-CommandSuccess([string]$Step) {
    if ($LASTEXITCODE -ne 0) { throw "$Step failed. Review the output above." }
}
$accountJson = az account show --only-show-errors -o json
Confirm-CommandSuccess 'Azure account lookup (run az login first)'
$account = $accountJson | ConvertFrom-Json
if ($account.state -ne 'Enabled') { throw 'Select an enabled Azure subscription.' }
Write-Host "Subscription: $($account.name) ($($account.id))"
Write-Host "Region: $Location   Size: $Size   Daily shutdown: 22:00 IST"
if (Test-Path terraform.tfvars.json) {
    $saved = Get-Content terraform.tfvars.json -Raw | ConvertFrom-Json
    if ($saved.subscription_id -ne $account.id) { throw 'Select the original subscription using az account set.' }
}
if (-not $AdminIPv4) {
    $AdminIPv4 = ([string](Invoke-RestMethod 'https://api.ipify.org' -TimeoutSec 12)).Trim()
}
$parsedIP = $null
if ($AdminIPv4 -notmatch '^\d{1,3}(\.\d{1,3}){3}$' -or -not [ipaddress]::TryParse($AdminIPv4,[ref]$parsedIP)) {
    throw 'Supply a public IPv4 address with -AdminIPv4.'
}
Write-Host "SSH allowed from $AdminIPv4/32"
$missingProvider = $false
$providers = az provider list --subscription $account.id --query "[?registrationState=='Registered'].namespace" -o tsv
Confirm-CommandSuccess 'Provider inventory'
foreach ($provider in 'Microsoft.Compute','Microsoft.Network','Microsoft.DevTestLab') {
    if ($providers -notcontains $provider) {
        Write-Host "Missing provider. Run: az provider register --namespace $provider --wait"
        $missingProvider = $true
    }
}
if ($missingProvider) { throw 'Register the listed providers and rerun this script.' }
$key = Join-Path $HOME '.ssh\smartlogix_azure'
if (-not (Test-Path $key)) {
    if (Test-Path "$key.pub") { throw 'Existing public key has no matching private key. Restore the private key.' }
    New-Item -ItemType Directory -Force -Path (Split-Path $key) | Out-Null
    ssh-keygen -t rsa -b 4096 -f $key -C smartlogix-jenkins
    Confirm-CommandSuccess 'SSH key creation'
}
$vars = @{
    subscription_id = $account.id
    admin_ipv4 = $AdminIPv4
    ssh_public_key = (Get-Content "$key.pub" -Raw).Trim()
    location = $Location
    vm_size = $Size
}
$vars | ConvertTo-Json | Set-Content terraform.tfvars.json -Encoding ASCII
terraform init -input=false
Confirm-CommandSuccess 'Terraform init'
terraform validate
Confirm-CommandSuccess 'Terraform validate'
terraform plan -input=false
Confirm-CommandSuccess 'Terraform plan'
Write-Host 'Review the plan. To create billable resources run terraform apply and review again before typing yes.'
