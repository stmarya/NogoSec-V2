# CTI Agent Data Standard

This document defines the standard JSON structure for data collected by the CTI Agent and stored in the `agent_inventory` table.

## 1. Overview

The agent collects three main categories of data:
1.  **Hardware**: CPU, Memory, Disk, and System details.
2.  **Software**: Installed applications and versions.
3.  **Network**: Interfaces and IP addresses.

All data is stored in the `data` column (JSONB) of the `agent_inventory` table.

## 2. Hardware Inventory (`hardware`)

**Structure:**
```json
{
  "cpu_model": "Intel(R) Core(TM) i7-10700 CPU @ 2.90GHz",
  "cpu_cores": 16,            // Logical cores
  "cpu_physical_cores": 8,    // Physical cores
  "cpu_freq": {
    "current": 2900.0,
    "min": 0.0,
    "max": 2901.0
  },
  "memory": {
    "total_gb": 32.0,
    "available_gb": 16.5,
    "percent_used": 48.5
  },
  "disks": [
    {
      "device": "C:\\",
      "mountpoint": "C:\\",
      "fstype": "NTFS",
      "total_gb": 512.0,
      "used_gb": 200.0,
      "free_gb": 312.0,
      "percent_used": 39.1
    }
  ]
}
```

## 3. Software Inventory (`software`)

**Structure:**
```json
{
  "total_count": 150,
  "items": [
    {
      "name": "Google Chrome",
      "version": "120.0.6099.130",
      "publisher": "Google LLC",
      "install_date": "2024-01-15" // Optional
    },
    {
      "name": "Visual Studio Code",
      "version": "1.85.1",
      "publisher": "Microsoft Corporation"
    }
  ]
}
```

> **Note:** The backend supports large payloads, but agents should ensure JSON size does not exceed practical limits (e.g., 10MB) to ensure reliable transmission.

## 4. Network Inventory (`network`)

**Structure:**
```json
{
  "Ethernet": [
    {
      "address": "192.168.1.105",
      "family": "AddressFamily.AF_INET",
      "netmask": "255.255.255.0"
    },
    {
      "address": "fe80::...%4",
      "family": "AddressFamily.AF_INET6",
      "netmask": null
    }
  ],
  "Loopback Pseudo-Interface 1": [
    {
      "address": "127.0.0.1",
      "family": "AddressFamily.AF_INET",
      "netmask": "255.0.0.0"
    }
  ]
}
```

## 5. Heartbeat Metrics

Sent every 60 seconds (default) to `api/agents/heartbeat`.

**Structure:**
```json
{
  "cpu_percent": 12.5,
  "memory_percent": 45.0,
  "disk_percent": 39.1,
  "status": "healthy", // active, healthy, degraded, or error
  "metrics": {
    "boot_time": "2024-02-13T08:00:00.000000",
    "load_avg": [0.5, 0.3, 0.1] // Linux only
  }
}
```
