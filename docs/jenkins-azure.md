# SmartLogix CI and Azure preparation

## First Jenkins build

Use a dedicated disposable Linux agent with label `smartlogix-linux`, Git, Bash, Node 24, npm, Docker Engine and Docker Compose v2 with --wait support. Keep this agent separate from the application host. Docker access is privileged. Run only trusted commits and keep Azure credentials off the CI agent.

1. Create a Jenkins Pipeline job. Choose Pipeline script from SCM and Git.
2. Use https://github.com/ajmalpvmail-glitch/smartlogix-first-version.git with read-only checkout credentials if private.
3. Set the branch specifier to `*/devops/jenkins-azure-start` and script path to `Jenkinsfile`. Save and click Build Now.
4. Check Console Output for the test summary and "Frontend and proxied API ready" with the commit ID. The frontend Dockerfile runs the Vite build. The smoke test starts a fresh MySQL volume, runs backend migrations and checks the Nginx home page and proxied /ready. It removes only the randomly named CI stack and its volume on exit. The opt-in MySQL integration suites and browser tests are separate from this smoke test.
5. Images stay on the agent until it is recycled. No registry push or deployment occurs. If the agent is offline the job will queue.

## Azure inventory

In PowerShell run `az login`, verify the active subscription with `az account show --query name -o tsv`, then run `./infra/azure/check.ps1`. It lists provider states without registering providers. It does not check quotas, deployment permissions or credit balance. Review the current credit expiry and set a budget alert before provisioning.

## Deployment work still needed

- Plan infrastructure with Terraform after choosing a subscription, region and cost limit. Start with a private Azure Container Registry and separate staging resource group.
- Publish the tested image pair by commit SHA using a separate trusted release job and scoped identity. Require explicit approval for staging.
- Use Azure Database for MySQL Flexible Server with TLS, a migration job and Key Vault secrets. Keep local demo data separate. The backend image starts the server directly, so run migrations before routing traffic.
- Use external ingress for the web Container App and internal ingress for the API. Replace the Compose-only backend:3000 Nginx upstream with the internal endpoint and configure its host header. Validate /ready through the web ingress before shifting traffic. Keep the prior healthy revision for rollback.
