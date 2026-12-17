# SmartLogix Jenkins controller

Use a dedicated checkout. In PowerShell change to infra/azure/jenkins, run az login, then ./setup.ps1. Use -AdminIPv4 with your own public IPv4 to skip the default HTTPS lookup at api.ipify.org. Optional -Location and -Size override centralindia and Standard_B2s. Keep the same overrides on subsequent runs. A region or size may be restricted by subscription quota or policy. Check Azure pricing and your credit balance first.

The script checks provider registration and prints commands for missing providers. It generates a dedicated RSA key under ~/.ssh, writes only the public key to ignored inputs and runs Terraform init, validate and plan. Use a key passphrase. Keep the local state and private key secure and backed up outside Git. Use only one working copy for this environment.

Review the subscription and expected nine additions on first deployment. Run terraform apply and approve only the intended plan. If an apply fails, inspect the resource group for partial charges. Rerun from this directory after correcting the error. Never reuse an existing resource group for unrelated resources.

## Access

Verify the SSH host key before accepting it. In the Azure portal open the VM, Run command, RunShellScript and run ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub to compare an ED25519 fingerprint. Run ./connect.ps1 and follow the terminal instructions. Cloud-init may need several minutes. Check sudo docker ps and sudo cloud-init status --long for failures. Open http://127.0.0.1:19090 with the tunnel running. Keep the unlock password private. Install suggested plugins, create the admin user and set built-in executors to zero. Provision a separate trusted smartlogix-linux agent for the Jenkinsfile. No host Docker socket is mounted on the controller.

If your public IP changes, rerun setup.ps1 with the original location and size and review the NSG change before applying. Do not allow SSH from everywhere.

## Cost controls

Daily shutdown at 22:00 India time can interrupt running jobs. Verify the schedule and VM power state in Azure. No automatic startup. Use the original subscription for these commands.

- Start with az vm start -g rg-smartlogix-jenkins-dev -n vm-smartlogix-jenkins
- Deallocate with az vm deallocate -g rg-smartlogix-jenkins-dev -n vm-smartlogix-jenkins
- Disks and static public IP can still incur charges. Jenkins data is on the VM OS disk. Back it up before replacement or removal. To remove the whole dedicated environment use terraform destroy, review all deletions first and confirm only if no other resources belong to the group.
