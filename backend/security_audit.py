#!/usr/bin/env python3
"""
Security Audit Script: Broken Access Control Detection
Analyzes all backend routes to identify missing authentication/authorization controls
"""

import os
import re
from pathlib import Path
from typing import Dict, List, Set, Tuple
import json

# Route file patterns to analyze
ROUTES_DIR = Path("c:/Users/ksml2/OneDrive/Documents/HERE/CTIAPPdrop - Copy (9)/backend/app/routes")

# Patterns for detecting auth/authz
AUTH_PATTERNS = [
    r"Depends\(get_current_user\)",
    r"Depends\(get_current_admin\)",
    r"Depends\(require_perms\(",
    r"dependencies=\[.*?Depends",
    r"dep_current_admin",
    r"dep_current_user",
    r"_user.*?Depends\(get_current",
]

ROUTER_LEVEL_AUTH_PATTERN = r"router = APIRouter\([^)]*dependencies=\[.*?Depends"

# Public endpoints that should NOT require auth
ALLOWED_PUBLIC_ENDPOINTS = {
    "/auth/login",
    "/auth/register", 
    "/api/auth/login",
    "/api/auth/register",
    "/health",
    "/",
    "/api/auth/google",
    "/api/auth/mfa/challenge",
}

class EndpointAnalyzer:
    def __init__(self):
        self.endpoints = []
        self.routers = {}
        self.issues = []
        
    def analyze_file(self, filepath: Path) -> Dict:
        """Analyze a single route file"""
        content = filepath.read_text(encoding='utf-8')
        filename = filepath.name
        
        result = {
            "file": filename,
            "router_prefix": None,
            "router_auth": False,
            "endpoints": [],
            "issues": [],
        }
        
        # Extract router configuration
        router_match = re.search(r'router = APIRouter\((.*?)\)', content, re.DOTALL)
        if router_match:
            router_config = router_match.group(1)
            
            # Get prefix
            prefix_match = re.search(r'prefix=["\']([^"\']+)["\']', router_config)
            if prefix_match:
                result["router_prefix"] = prefix_match.group(1)
            
            # Check router-level auth
            if re.search(ROUTER_LEVEL_AUTH_PATTERN, content):
                result["router_auth"] = True
        
        # Extract all endpoint decorators
        endpoint_pattern = r'@router\.(get|post|put|patch|delete)\(([^)]+)\)'
        
        for match in re.finditer(endpoint_pattern, content):
            method = match.group(1).upper()
            decorator_args = match.group(2)
            
            # Get the path
            path_match = re.search(r'["\']([^"\']*)["\']', decorator_args)
            path = path_match.group(1) if path_match else ""
            
            # Build full path
            if result["router_prefix"]:
                full_path = result["router_prefix"] + path
            else:
                full_path = path
            
            # Find the function definition (next few lines after decorator)
            decorator_pos = match.end()
            func_snippet = content[decorator_pos:decorator_pos+500]
            
            # Check for auth in function parameters
            has_func_auth = any(re.search(pattern, func_snippet) for pattern in AUTH_PATTERNS)
            
            # Check if router-level auth covers this
            has_auth = result["router_auth"] or has_func_auth
            
            endpoint_info = {
                "method": method,
                "path": full_path,
                "has_auth": has_auth,
                "router_auth": result["router_auth"],
                "func_auth": has_func_auth,
            }
            
            result["endpoints"].append(endpoint_info)
            
            # Flag issues for non-public endpoints without auth
            if not has_auth and full_path not in ALLOWED_PUBLIC_ENDPOINTS:
                # Check if it's a truly public endpoint (static, health checks, etc.)
                is_public = any(keyword in full_path.lower() for keyword in ["health", "static", "docs", "openapi"])
                
                if not is_public:
                    issue = {
                        "severity": "HIGH",
                        "file": filename,
                        "endpoint": f"{method} {full_path}",
                        "issue": "Missing authentication/authorization",
                        "recommendation": "Add Depends(get_current_user) or require_perms()"
                    }
                    result["issues"].append(issue)
                    self.issues.append(issue)
        
        return result
    
    def analyze_all(self) -> List[Dict]:
        """Analyze all route files"""
        results = []
        
        if not ROUTES_DIR.exists():
            print(f"ERROR: Routes directory not found: {ROUTES_DIR}")
            return results
        
        for filepath in ROUTES_DIR.glob("*.py"):
            if filepath.name.startswith("__"):
                continue
            
            try:
                result = self.analyze_file(filepath)
                results.append(result)
                self.routers[filepath.name] = result
            except Exception as e:
                print(f"Error analyzing {filepath.name}: {e}")
        
        return results
    
    def generate_report(self) -> str:
        """Generate markdown security report"""
        report = ["# Comprehensive Security Audit Report: Broken Access Control\n"]
        report.append(f"**Generated**: {Path(__file__).name}\n")
        report.append(f"**Routes Analyzed**: {len(self.routers)}\n")
        report.append(f"**Total Endpoints**: {sum(len(r['endpoints']) for r in self.routers.values())}\n")
        report.append(f"**Security Issues Found**: {len(self.issues)}\n\n")
        
        # Summary by severity
        high_issues = [i for i in self.issues if i["severity"] == "HIGH"]
        medium_issues = [i for i in self.issues if i["severity"] == "MEDIUM"]
        low_issues = [i for i in self.issues if i["severity"] == "LOW"]
        
        report.append("## Executive Summary\n\n")
        if high_issues:
            report.append(f"🔴 **{len(high_issues)} HIGH severity issues** - Immediate action required\n")
        if medium_issues:
            report.append(f"🟡 **{len(medium_issues)} MEDIUM severity issues** - Should be addressed\n")
        if low_issues:
            report.append(f"🟢 **{len(low_issues)} LOW severity issues** - Low priority\n")
        
        if not self.issues:
            report.append("✅ **No security issues detected!** All endpoints have proper authorization.\n")
        
        report.append("\n---\n\n")
        
        # Detailed findings
        if high_issues:
            report.append("## 🔴 HIGH Severity Issues\n\n")
            for issue in high_issues:
                report.append(f"### {issue['endpoint']}\n\n")
                report.append(f"**File**: `{issue['file']}`\n")
                report.append(f"**Issue**: {issue['issue']}\n")
                report.append(f"**Recommendation**: {issue['recommendation']}\n\n")
        
        # Router-level summary
        report.append("## Router-Level Authorization Summary\n\n")
        report.append("| Router File | Prefix | Router-Level Auth | Endpoints | Issues |\n")
        report.append("|-------------|--------|-------------------|-----------|--------|\n")
        
        for filename, data in sorted(self.routers.items()):
            prefix = data["router_prefix"] or "/"
            router_auth = "✅" if data["router_auth"] else "❌"
            endpoint_count = len(data["endpoints"])
            issue_count = len(data["issues"])
            
            report.append(f"| `{filename}` | `{prefix}` | {router_auth} | {endpoint_count} | {issue_count} |\n")
        
        report.append("\n")
        
        # Endpoint details
        report.append("## Detailed Endpoint Analysis\n\n")
        
        for filename, data in sorted(self.routers.items()):
            if not data["endpoints"]:
                continue
            
            report.append(f"### {filename}\n\n")
            report.append(f"**Router Prefix**: `{data['router_prefix'] or '/'}`\n")
            report.append(f"**Router-Level Auth**: {'✅ Yes' if data['router_auth'] else '❌ No'}\n\n")
            
            report.append("| Method | Path | Auth Status |\n")
            report.append("|--------|------|-------------|\n")
            
            for endpoint in data["endpoints"]:
                method = endpoint["method"]
                path = endpoint["path"]
                
                if endpoint["has_auth"]:
                    auth_status = "✅ Protected"
                    if endpoint["router_auth"]:
                        auth_status += " (Router)"
                    elif endpoint["func_auth"]:
                        auth_status += " (Function)"
                else:
                    # Check if it's an allowed public endpoint
                    if path in ALLOWED_PUBLIC_ENDPOINTS:
                        auth_status = "🔓 Public (Allowed)"
                    else:
                        auth_status = "🚨 **MISSING AUTH**"
                
                report.append(f"| {method} | `{path}` | {auth_status} |\n")
            
            report.append("\n")
        
        return "\n".join(report)
    
    def save_report(self, filename: str):
        """Save report to file"""
        report = self.generate_report()
        Path(filename).write_text(report, encoding='utf-8')
        print(f"Report saved to: {filename}")
        
        # Also save JSON for programmatic access
        json_data = {
            "routers": self.routers,
            "issues": self.issues,
            "summary": {
                "total_routers": len(self.routers),
                "total_endpoints": sum(len(r['endpoints']) for r in self.routers.values()),
                "total_issues": len(self.issues),
                "high_severity": len([i for i in self.issues if i["severity"] == "HIGH"]),
            }
        }
        
        json_filename = filename.replace(".md", ".json")
        Path(json_filename).write_text(json.dumps(json_data, indent=2), encoding='utf-8')
        print(f"JSON data saved to: {json_filename}")


if __name__ == "__main__":
    analyzer = EndpointAnalyzer()
    results = analyzer.analyze_all()
    
    output_dir = Path("C:/Users/ksml2/.gemini/antigravity/brain/f10a4b10-45c6-469f-b996-38caa3fc5538")
    output_dir.mkdir(parents=True, exist_ok=True)
    
    report_file = output_dir / "backend_security_audit.md"
    analyzer.save_report(str(report_file))
    
    print(f"\nAnalysis complete!")
    print(f"Total routes analyzed: {len(results)}")
    print(f"Total issues found: {len(analyzer.issues)}")
