"use client"

import { useState, useEffect } from "react"
import api from "../../services/api"
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "./ui/sheet"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs"
import { Badge } from "./ui/badge"
import { Button } from "./ui/button"
import { Separator } from "./ui/separator"
import { Edit, Trash2, Copy, AlertTriangle, Package, Globe, Server, Calendar, User } from "lucide-react"

export function AssetDrawer({ asset, open, onOpenChange }) {
  const [cves, setCves] = useState([])
  const [loadingCves, setLoadingCves] = useState(false)

  // Fetch CVEs when asset changes
  useEffect(() => {
    if (asset?.id && open) {
       // Fetch detailed CVEs
       fetchCves(asset.id)
    }
  }, [asset, open])

  const fetchCves = async (id) => {
    setLoadingCves(true)
    try {
      // Assuming api.assets.cves return { items: [...] } or just [...]
      const resp = await api.assets.cves(id)
      const items = Array.isArray(resp) ? resp : (resp?.items || [])
      setCves(items)
    } catch (e) {
      console.error("Failed to fetch CVEs", e)
    } finally {
      setLoadingCves(false)
    }
  }

  if (!asset) return null

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-2xl overflow-y-auto">
        <SheetHeader>
          <div className="flex items-start justify-between">
            <div className="space-y-1">
              <SheetTitle className="text-2xl">{asset.name}</SheetTitle>
              <div className="flex items-center gap-2">
                <Badge variant={asset.riskScore >= 80 ? "destructive" : "default"}>Risk: {asset.riskScore}</Badge>
                <Badge variant={asset.environment === "prod" ? "default" : "secondary"}>{asset.environment}</Badge>
              </div>
            </div>
            <div className="flex gap-2">
              <Button variant="ghost" size="icon">
                <Edit className="h-4 w-4" />
              </Button>
              <Button variant="ghost" size="icon">
                <Copy className="h-4 w-4" />
              </Button>
              <Button variant="ghost" size="icon" className="text-destructive">
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </SheetHeader>

        <Tabs defaultValue="overview" className="mt-6">
          <TabsList className="w-full">
            <TabsTrigger value="overview" className="flex-1">
              Overview
            </TabsTrigger>
            <TabsTrigger value="vulnerabilities" className="flex-1">
              Vulnerabilities
            </TabsTrigger>
            <TabsTrigger value="sbom" className="flex-1">
              SBOM
            </TabsTrigger>
            <TabsTrigger value="activity" className="flex-1">
              Activity
            </TabsTrigger>
          </TabsList>

          <TabsContent value="overview" className="space-y-6 mt-6">
            {/* Asset Details */}
            <div className="space-y-4">
              <h3 className="font-semibold">Asset Details</h3>

              <div className="grid gap-3">
                <div className="flex items-center gap-3">
                  <Server className="h-4 w-4 text-muted-foreground" />
                  <div className="flex-1">
                    <div className="text-sm font-medium">Hostname</div>
                    <div className="text-sm text-muted-foreground">{asset.hostname || "-"}</div>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <Package className="h-4 w-4 text-muted-foreground" />
                  <div className="flex-1">
                    <div className="text-sm font-medium">Product</div>
                    <div className="text-sm text-muted-foreground">
                      {asset.vendor} {asset.product} {asset.version}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <Globe className="h-4 w-4 text-muted-foreground" />
                  <div className="flex-1">
                    <div className="text-sm font-medium">Exposure</div>
                    <div className="text-sm text-muted-foreground">
                      {asset.internetFacing ? "Internet-facing" : "Internal only"}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <Calendar className="h-4 w-4 text-muted-foreground" />
                  <div className="flex-1">
                    <div className="text-sm font-medium">Last Seen</div>
                    <div className="text-sm text-muted-foreground">{new Date(asset.lastSeen).toLocaleString()}</div>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <User className="h-4 w-4 text-muted-foreground" />
                  <div className="flex-1">
                    <div className="text-sm font-medium">Owner</div>
                    <div className="text-sm text-muted-foreground">{asset.owner || "Unassigned"}</div>
                  </div>
                </div>
              </div>
            </div>

            <Separator />

            {/* Tags */}
            <div className="space-y-3">
              <h3 className="font-semibold">Tags</h3>
              <div className="flex flex-wrap gap-2">
                {(asset.tags || []).length > 0 ? (
                    asset.tags.map(t => (
                        <Badge key={t} variant="outline">{t}</Badge>
                    ))
                ) : (
                    <span className="text-sm text-muted-foreground">No tags</span>
                )}
              </div>
            </div>

            <Separator />

            {/* Risk Factors */}
            <div className="space-y-3">
              <h3 className="font-semibold">Risk Factors</h3>
              <ul className="space-y-2 text-sm">
                 {/* Derive risk factors from asset data instead of hardcoded */}
                 {(asset.riskScore >= 80 || asset.cves?.critical > 0) && (
                    <li className="flex items-start gap-2">
                        <AlertTriangle className="h-4 w-4 text-destructive mt-0.5" />
                        <span>High severity vulnerabilities detected</span>
                    </li>
                 )}
                 {asset.internetFacing && (
                    <li className="flex items-start gap-2">
                        <AlertTriangle className="h-4 w-4 text-orange-500 mt-0.5" />
                        <span>Internet-facing asset</span>
                    </li>
                 )}
                 {asset.environment === 'prod' && (
                    <li className="flex items-start gap-2">
                        <AlertTriangle className="h-4 w-4 text-yellow-500 mt-0.5" />
                        <span>Running in production environment</span>
                    </li>
                 )}
                 {!(asset.riskScore >= 80 || asset.cves?.critical > 0 || asset.internetFacing || asset.environment === 'prod') && (
                     <li className="text-muted-foreground">No critical risk factors detected.</li>
                 )}
              </ul>
            </div>
          </TabsContent>

          <TabsContent value="vulnerabilities" className="space-y-4 mt-6">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold">
                Vulnerabilities ({asset.cves?.critical + asset.cves?.high + asset.cves?.medium + asset.cves?.low || 0})
              </h3>
              <Button variant="outline" size="sm">
                Filter
              </Button>
            </div>

            {loadingCves ? (
                 <div className="py-8 text-center text-muted-foreground">Loading vulnerabilities...</div>
            ) : cves.length === 0 ? (
                 <div className="py-8 text-center text-muted-foreground">No vulnerabilities found.</div>
            ) : (
                <div className="space-y-2">
                {cves.map((vuln) => (
                    <div key={vuln.id || vuln.cve_id} className="rounded-lg border p-3 space-y-2">
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                        <Badge variant={(vuln.severity || "").toLowerCase() === "critical" ? "destructive" : "default"}>
                            {(vuln.severity || "UNKNOWN").toUpperCase()}
                        </Badge>
                        <span className="font-mono text-sm font-medium">{vuln.id || vuln.cve_id}</span>
                        </div>
                        <Badge variant="outline" className="font-mono">
                        {vuln.cvss || vuln.score || "-"}
                        </Badge>
                    </div>
                    <p className="text-sm text-muted-foreground line-clamp-2">{vuln.title || vuln.description || "No description"}</p>
                    {/* <Button variant="link" size="sm" className="h-auto p-0">
                        View details →
                    </Button> */}
                    </div>
                ))}
                </div>
            )}
          </TabsContent>

          <TabsContent value="sbom" className="space-y-4 mt-6">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold">Software Bill of Materials</h3>
              <Button variant="outline" size="sm">
                <Package className="mr-2 h-4 w-4" />
                Export SBOM
              </Button>
            </div>
            
            <div className="py-8 text-center text-muted-foreground bg-muted/20 rounded-lg border border-dashed">
                <p>SBOM data not available for this asset.</p>
            </div>
            {/* Real implementation would require fetching SBOM data explicitly if not present in list */}
          </TabsContent>

          <TabsContent value="activity" className="space-y-4 mt-6">
            <h3 className="font-semibold">Activity Timeline</h3>
            <div className="py-8 text-center text-muted-foreground bg-muted/20 rounded-lg border border-dashed">
                 <p>No recorded activity.</p>
            </div>
            {/* Replaced mock activity with empty state until activity API is available */}
          </TabsContent>
        </Tabs>
      </SheetContent>
    </Sheet>
  )
}
