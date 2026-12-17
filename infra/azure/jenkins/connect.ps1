$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$ip = terraform output -raw public_ip
if ($LASTEXITCODE -ne 0 -or -not $ip) { throw 'No VM IP. Check terraform apply.' }
$key = Join-Path $HOME '.ssh\smartlogix_azure'
Write-Host 'Keep this window open. Browse to http://127.0.0.1:19090 when Jenkins is ready.'
Write-Host 'For first login run the following inside the VM after cloud-init finishes:'
Write-Host 'sudo cloud-init status --wait'
Write-Host 'sudo docker exec smartlogix-jenkins cat /var/jenkins_home/secrets/initialAdminPassword'
ssh -o ExitOnForwardFailure=yes -i $key -L 127.0.0.1:19090:127.0.0.1:9090 "azureuser@$ip"
