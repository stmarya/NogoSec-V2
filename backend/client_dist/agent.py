#!/usr/bin/env python3
"""
CTI Agent Client
----------------
Lightweight agent for collecting system metrics and inventory.
Usage:
  python agent.py --setup --server http://localhost:8000 --group workstations
  python agent.py (runs in daemon mode if config exists)
"""

import os
import sys
import json
import time
import socket
import platform
import argparse
import logging
import shutil
import subprocess
from datetime import datetime

# Non-standard imports (must be installed via pip install requests psutil)
try:
    import requests
    import psutil
except ImportError:
    print("Error: Missing dependencies. Please run: pip install requests psutil")
    sys.exit(1)

# Configuration
CONFIG_FILE = "agent_config.json"
LOG_FILE = "agent.log"
HEARTBEAT_INTERVAL = 60
INVENTORY_INTERVAL = 604800 # 7 days (60 * 60 * 24 * 7) 

logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(levelname)s - %(message)s',
    handlers=[
        logging.FileHandler(LOG_FILE),
        logging.StreamHandler(sys.stdout)
    ]
)
log = logging.getLogger("agent")

class AgentClient:
    def __init__(self):
        self.config = self.load_config()
        self.session = requests.Session()
        
    def load_config(self):
        if os.path.exists(CONFIG_FILE):
            try:
                with open(CONFIG_FILE, 'r') as f:
                    return json.load(f)
            except Exception as e:
                log.error(f"Failed to load config: {e}")
        return None

    def save_config(self, config):
        try:
            with open(CONFIG_FILE, 'w') as f:
                json.dump(config, f, indent=2)
            self.config = config
            log.info("Configuration saved.")
        except Exception as e:
            log.error(f"Failed to save config: {e}")

    def get_system_info(self):
        """Collect static system info for registration."""
        uname = platform.uname()
        return {
            "hostname": socket.gethostname(),
            "ip_address": self.get_ip_address(),
            "os_type": uname.system.lower(),
            "os_version": f"{uname.release} {uname.version}",
            "platform": uname.machine,
            "agent_version": "1.0.0",
            "metadata": {
                "cpu_cores": psutil.cpu_count(logical=True),
                "total_memory_gb": round(psutil.virtual_memory().total / (1024**3), 2)
            }
        }

    def get_ip_address(self):
        try:
            # Connect to a public DNS to determine default route IP
            s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            s.connect(("8.8.8.8", 80))
            ip = s.getsockname()[0]
            s.close()
            return ip
        except Exception:
            return "127.0.0.1"

    def register(self, server_url, group_name=None, tenant_id=None, token=None):
        """Register agent with the server."""
        info = self.get_system_info()
        info["group_name"] = group_name
        
        # If token provided, use it. Backend extracts tenant_id from token.
        if token:
            info["token"] = token
            # We don't need to send tenant_id if token is present, but no harm sending if known
        elif tenant_id:
             info["tenant_id"] = tenant_id
        else:
            # Fallback default
             info["tenant_id"] = 1

        
        endpoint = f"{server_url}/api/agents/register"
        log.info(f"Registering with {endpoint}...")
        
        try:
            resp = self.session.post(endpoint, json=info, timeout=60)
            resp.raise_for_status()
            data = resp.json()
            
            config = {
                "server_url": server_url,
                "agent_id": data["agent_id"],
                "api_token": data["api_token"],
                "registered_at": datetime.now().isoformat()
            }
            self.save_config(config)
            log.info(f"Registration successful! Agent ID: {data['agent_id']}")
            return True
        except Exception as e:
            log.error(f"Registration failed: {e}")
            if 'resp' in locals():
                log.error(f"Response: {resp.text}")
            return False

    def collect_metrics(self):
        """Collect minimal real-time metrics for heartbeat (Live Monitor DISABLED)."""
        # User requested to stop live monitor, so we send minimal/empty metrics.
        return {
            "status": "active",
            "cpu_percent": 0.0, 
            "memory_percent": 0.0,
            "disk_percent": 0.0,
            "metrics": {}
        }

    def collect_software_windows(self):
        """Collect installed software on Windows via registry."""
        software_list = []
        import winreg
        
        # Check both 64-bit and 32-bit registry hives
        hives = [
            (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
            (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall"),
            (winreg.HKEY_CURRENT_USER, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall")
        ]
        
        for hive, path in hives:
            try:
                registry_key = winreg.OpenKey(hive, path)
                for i in range(0, winreg.QueryInfoKey(registry_key)[0]):
                    try:
                        subkey_name = winreg.EnumKey(registry_key, i)
                        subkey = winreg.OpenKey(registry_key, subkey_name)
                        
                        try:
                            name = winreg.QueryValueEx(subkey, "DisplayName")[0]
                            version = winreg.QueryValueEx(subkey, "DisplayVersion")[0] if "DisplayVersion" in [winreg.EnumValue(subkey, j)[0] for j in range(winreg.QueryInfoKey(subkey)[1])] else "Unknown"
                            publisher = winreg.QueryValueEx(subkey, "Publisher")[0] if "Publisher" in [winreg.EnumValue(subkey, j)[0] for j in range(winreg.QueryInfoKey(subkey)[1])] else "Unknown"
                            
                            software_list.append({
                                "name": name,
                                "version": version,
                                "publisher": publisher
                            })
                        except (OSError, FileNotFoundError):
                            pass
                        finally:
                            winreg.CloseKey(subkey)
                    except Exception:
                        continue
                winreg.CloseKey(registry_key)
            except Exception:
                continue
                
        return software_list

    def collect_software_linux(self):
        """Collect installed software on Linux (Debian/Ubuntu)."""
        software_list = []
        try:
            # Try dpkg (Debian/Ubuntu)
            result = subprocess.run(['dpkg', '-l'], capture_output=True, text=True, timeout=10)
            if result.returncode == 0:
                for line in result.stdout.split('\n')[5:]:  # Skip header
                    parts = line.split()
                    if len(parts) >= 3 and parts[0] == 'ii':
                        software_list.append({
                            "name": parts[1],
                            "version": parts[2],
                            "publisher": "Debian"
                        })
        except Exception:
            # Try rpm (RedHat/CentOS)
            try:
                result = subprocess.run(['rpm', '-qa', '--queryformat', '%{NAME}|%{VERSION}|%{VENDOR}\n'], 
                                        capture_output=True, text=True, timeout=10)
                if result.returncode == 0:
                    for line in result.stdout.split('\n'):
                        parts = line.split('|')
                        if len(parts) == 3:
                            software_list.append({
                                "name": parts[0],
                                "version": parts[1],
                                "publisher": parts[2]
                            })
            except Exception:
                pass
                
        return software_list

    def collect_inventory(self):
        """Collect comprehensive system inventory."""
        # 1. Hardware
        hardware = {
            "cpu_model": platform.processor(),
            "cpu_cores": psutil.cpu_count(logical=True),
            "cpu_physical_cores": psutil.cpu_count(logical=False),
            "cpu_freq": psutil.cpu_freq()._asdict() if psutil.cpu_freq() else {},
            "memory": {
                "total_gb": round(psutil.virtual_memory().total / (1024**3), 2),
                "available_gb": round(psutil.virtual_memory().available / (1024**3), 2),
                "percent_used": psutil.virtual_memory().percent
            },
            "disks": []
        }
        
        for part in psutil.disk_partitions():
            try:
                usage = psutil.disk_usage(part.mountpoint)
                hardware["disks"].append({
                    "device": part.device,
                    "mountpoint": part.mountpoint,
                    "fstype": part.fstype,
                    "total_gb": round(usage.total / (1024**3), 2),
                    "used_gb": round(usage.used / (1024**3), 2),
                    "free_gb": round(usage.free / (1024**3), 2),
                    "percent_used": usage.percent
                })
            except Exception:
                pass

        # 2. Network Interfaces
        network = {}
        for name, addrs in psutil.net_if_addrs().items():
            network[name] = []
            for addr in addrs:
                network[name].append({
                    "address": addr.address,
                    "family": str(addr.family),
                    "netmask": getattr(addr, 'netmask', None)
                })

        # 3. Installed Software
        software_list = []
        os_type = platform.system().lower()
        
        try:
            if os_type == "windows":
                software_list = self.collect_software_windows()
            elif os_type == "linux":
                software_list = self.collect_software_linux()
            else:
                software_list = [{"note": f"Software collection not implemented for {os_type}"}]
        except Exception as e:
            log.warning(f"Software collection failed: {e}")
            software_list = [{"error": str(e)}]

        return {
            "hardware": hardware,
            "network": network,
            "software": {
                "total_count": len(software_list),
                "items": software_list  # Full list (backend handles large JSONB)
            }
        }


    def send_heartbeat(self):
        if not self.config:
            return False
            
        url = f"{self.config['server_url']}/api/agents/heartbeat"
        headers = {"Authorization": f"Bearer {self.config['api_token']}"}
        payload = self.collect_metrics()
        payload["agent_id"] = self.config["agent_id"]
        
        try:
            resp = self.session.post(url, json=payload, headers=headers, timeout=5)
            resp.raise_for_status()
            data = resp.json()
            log.info("Heartbeat sent.")
            
            # Process commands if any
            commands = data.get("commands", [])
            if commands:
                log.info(f"Received {len(commands)} command(s) from server")
                for cmd in commands:
                    self.process_command(cmd)
            
            return True
        except Exception as e:
            log.error(f"Heartbeat failed: {e}")
            return False

    def process_command(self, command):
        """Process a command received from the server."""
        cmd_type = command.get("type")
        cmd_id = command.get("id")
        parameters = command.get("parameters", {})
        
        log.info(f"Processing command: {cmd_type} (ID: {cmd_id})")
        
        try:
            if cmd_type == "refresh_inventory":
                log.info("Executing: Refresh Inventory")
                self.send_inventory()
                
            elif cmd_type == "restart":
                log.warning("Executing: Restart Agent")
                # Send confirmation then restart
                self.report_command_status(cmd_id, "completed")
                time.sleep(2)
                os.execv(sys.executable, [sys.executable] + sys.argv)
                
            elif cmd_type == "update_config":
                log.info("Executing: Update Config")
                # Update configuration (e.g., heartbeat interval)
                for key, value in parameters.items():
                    if hasattr(self, key):
                        setattr(self, key, value)
                        log.info(f"Updated {key} = {value}")
                        
            else:
                log.warning(f"Unknown command type: {cmd_type}")
                
        except Exception as e:
            log.error(f"Command execution failed: {e}")
            self.report_command_status(cmd_id, "failed", str(e))
    
    def report_command_status(self, cmd_id, status, error_message=None):
        """Report command execution status back to server."""
        if not self.config:
            return
            
        url = f"{self.config['server_url']}/api/agents/command/{cmd_id}/status"
        headers = {"Authorization": f"Bearer {self.config['api_token']}"}
        payload = {
            "status": status,
            "error_message": error_message
        }
        
        try:
            resp = self.session.post(url, json=payload, headers=headers, timeout=5)
            resp.raise_for_status()
            log.info(f"Command {cmd_id} status reported: {status}")
        except Exception as e:
            log.error(f"Failed to report command status: {e}")


    def send_inventory(self):
        if not self.config:
            return False

        url = f"{self.config['server_url']}/api/agents/inventory"
        headers = {"Authorization": f"Bearer {self.config['api_token']}"}
        
        data = self.collect_inventory()
        payload = {
            "agent_id": self.config["agent_id"],
            "inventory_type": "full_scan",
            "data": data
        }
        
        try:
            resp = self.session.post(url, json=payload, headers=headers, timeout=120)
            resp.raise_for_status()
            log.info("Inventory sent.")
            return True
        except Exception as e:
            log.error(f"Inventory failed: {e}")
            return False

    def run(self):
        if not self.config:
            log.error("Agent not configured. Run with --setup first.")
            return

        log.info("Agent starting...")
        last_inventory = 0
        
        while True:
            # Heartbeat
            self.send_heartbeat()
            
            # Inventory
            if time.time() - last_inventory > INVENTORY_INTERVAL:
                self.send_inventory()
                last_inventory = time.time()
                
            time.sleep(HEARTBEAT_INTERVAL)

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="CTI Agent")
    parser.add_argument("--setup", action="store_true", help="Run setup/registration")
    parser.add_argument("--server", help="Server URL (e.g. http://192.168.1.10:8000)")
    parser.add_argument("--group", help="Agent group")
    parser.add_argument("--tenant", type=str, default=None, help="Tenant ID (Legacy)")
    parser.add_argument("--token", help="Registration Token (Secure)")

    
    args = parser.parse_args()
    agent = AgentClient()
    
    if args.setup:
        if not args.server:
            print("Error: --server required for setup")
            sys.exit(1)
        if agent.register(args.server, args.group, args.tenant, args.token):
            print("Setup complete. Agent registered.")
            
            # Check if pending
            if agent.config.get("status") == "pending_approval":
                 print("WARNING: Agent is in PENDING APPROVAL state.")
                 print("An administrator must approve this agent in the Dashboard before it becomes active.")
            
            print("Starting agent service...")
            try:
                agent.run()
            except KeyboardInterrupt:
                print("Agent stopped.")
    else:
        try:
            agent.run()
        except KeyboardInterrupt:
            print("Agent stopped.")
