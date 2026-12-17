terraform {
  required_version = ">= 1.6, < 2.0"
  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 4.0"
    }
  }
}

provider "azurerm" {
  features {}
  subscription_id                 = var.subscription_id
  resource_provider_registrations = "none"
}

variable "subscription_id" {
  type = string
}

variable "location" {
  type    = string
  default = "centralindia"
}

variable "vm_size" {
  type    = string
  default = "Standard_B2s"
}

variable "ssh_public_key" {
  type = string
  validation {
    condition     = startswith(trimspace(var.ssh_public_key), "ssh-rsa ")
    error_message = "Supply the RSA public key only."
  }
}

variable "admin_ipv4" {
  type = string
  validation {
    condition     = can(cidrnetmask("${var.admin_ipv4}/32")) && var.admin_ipv4 != "0.0.0.0"
    error_message = "Enter a single public IPv4 address without a CIDR suffix."
  }
}

locals {
  tags = {
    Project     = "SmartLogix"
    Environment = "dev"
    ManagedBy   = "Terraform"
  }
}

resource "azurerm_resource_group" "ci" {
  name     = "rg-smartlogix-jenkins-dev"
  location = var.location
  tags     = local.tags
}

resource "azurerm_virtual_network" "ci" {
  name                = "vnet-jenkins"
  resource_group_name = azurerm_resource_group.ci.name
  location            = azurerm_resource_group.ci.location
  address_space       = ["10.61.0.0/16"]
  tags                = local.tags
}

resource "azurerm_subnet" "ci" {
  name                 = "snet-jenkins"
  resource_group_name  = azurerm_resource_group.ci.name
  virtual_network_name = azurerm_virtual_network.ci.name
  address_prefixes     = ["10.61.1.0/24"]
}

resource "azurerm_network_security_group" "ci" {
  name                = "nsg-jenkins"
  resource_group_name = azurerm_resource_group.ci.name
  location            = azurerm_resource_group.ci.location
  tags                = local.tags
  security_rule {
    name                       = "SSH-from-admin"
    priority                   = 100
    direction                  = "Inbound"
    access                     = "Allow"
    protocol                   = "Tcp"
    source_port_range          = "*"
    destination_port_range     = "22"
    source_address_prefix      = "${var.admin_ipv4}/32"
    destination_address_prefix = "*"
  }
}

resource "azurerm_public_ip" "ci" {
  name                = "pip-jenkins"
  resource_group_name = azurerm_resource_group.ci.name
  location            = azurerm_resource_group.ci.location
  allocation_method   = "Static"
  sku                 = "Standard"
  tags                = local.tags
}

resource "azurerm_network_interface" "ci" {
  name                = "nic-jenkins"
  resource_group_name = azurerm_resource_group.ci.name
  location            = azurerm_resource_group.ci.location
  tags                = local.tags
  ip_configuration {
    name                          = "primary"
    subnet_id                     = azurerm_subnet.ci.id
    private_ip_address_allocation = "Dynamic"
    public_ip_address_id          = azurerm_public_ip.ci.id
  }
}

resource "azurerm_network_interface_security_group_association" "ci" {
  network_interface_id      = azurerm_network_interface.ci.id
  network_security_group_id = azurerm_network_security_group.ci.id
}

resource "azurerm_linux_virtual_machine" "ci" {
  name                            = "vm-smartlogix-jenkins"
  resource_group_name             = azurerm_resource_group.ci.name
  location                        = azurerm_resource_group.ci.location
  size                            = var.vm_size
  admin_username                  = "azureuser"
  disable_password_authentication = true
  network_interface_ids           = [azurerm_network_interface.ci.id]
  custom_data                     = filebase64("${path.module}/cloud-init.yaml")
  tags                            = local.tags
  depends_on                      = [azurerm_network_interface_security_group_association.ci]

  admin_ssh_key {
    username   = "azureuser"
    public_key = trimspace(var.ssh_public_key)
  }
  os_disk {
    caching              = "ReadWrite"
    storage_account_type = "StandardSSD_LRS"
    disk_size_gb         = 32
  }
  source_image_reference {
    publisher = "Canonical"
    offer     = "ubuntu-24_04-lts"
    sku       = "server"
    version   = "latest"
  }
}

resource "azurerm_dev_test_global_vm_shutdown_schedule" "ci" {
  virtual_machine_id    = azurerm_linux_virtual_machine.ci.id
  location              = azurerm_resource_group.ci.location
  enabled               = true
  daily_recurrence_time = "2200"
  timezone              = "India Standard Time"
  tags                  = local.tags
  notification_settings {
    enabled = false
  }
}

output "public_ip" {
  value = azurerm_public_ip.ci.ip_address
}
