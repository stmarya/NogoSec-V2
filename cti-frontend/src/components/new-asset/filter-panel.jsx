"use client"

import { Input } from "./ui/input"
import { Label } from "./ui/label"
import { Button } from "./ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select"
import { Switch } from "./ui/switch"
import { Search, Command, RotateCcw, Save } from "lucide-react"
import { Separator } from "./ui/separator"



import { AsyncCombobox } from "./async-combobox"
import api from "../../services/api"

export function FilterPanel({ filters, onChange }) {
  const updateFilter = (key, value) => {
    // Reset dependent filters
    const next = { ...filters, [key]: value }
    if (key === 'vendor') {
        next.product = ""
        next.version = ""
    }
    if (key === 'product') {
        next.version = ""
    }
    onChange(next)
  }

  return (
    <div className="space-y-4">
      <div>
        <h3 className="font-semibold mb-3">Filters</h3>

        {/* Search */}
        <div className="relative mb-4">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search assets..."
            className="pl-9 pr-12"
            value={filters.search || ""}
            onChange={(e) => updateFilter("search", e.target.value)}
          />
         {/* ... kbd hidden on mobile implies removed or kept, user didn't ask to remove */}
         <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none inline-flex h-5 select-none items-center gap-1 rounded border bg-muted px-1.5 font-mono text-[10px] font-medium text-muted-foreground opacity-50">
            <Command className="h-3 w-3" />/
          </div>
        </div>
      </div>
      
      <Separator />

      {/* Suggestion Filters */}
      <div className="space-y-3">
         <div className="space-y-2">
            <Label>Vendor</Label>
            <AsyncCombobox 
                label="Select vendor..."
                value={filters.vendor}
                onChange={(v) => updateFilter("vendor", v)}
                fetcher={async (q) => {
                    const res = await api.suggest.vendors(q)
                    return res || []
                }}
            />
         </div>
         
         <div className="space-y-2">
            <Label>Product</Label>
            <AsyncCombobox 
                label="Select product..."
                value={filters.product}
                onChange={(v) => updateFilter("product", v)}
                disabled={!filters.vendor}
                fetcher={async (q) => {
                    if (!filters.vendor) return []
                    const res = await api.suggest.products(filters.vendor, q)
                    return res || []
                }}
            />
         </div>

         <div className="space-y-2">
            <Label>Version</Label>
            <AsyncCombobox 
                label="Select version..."
                value={filters.version}
                onChange={(v) => updateFilter("version", v)}
                disabled={!filters.vendor || !filters.product}
                fetcher={async (q) => {
                    if (!filters.vendor || !filters.product) return []
                    const res = await api.suggest.versions(filters.vendor, filters.product, q)
                    return res || []
                }}
            />
         </div>
      </div>

      <Separator />

      {/* Type Filter */}
      <div className="space-y-2">
        <Label>Type</Label>
        <Select value={filters.type || "all"} onValueChange={(v) => updateFilter("type", v)}>
          <SelectTrigger>
            <SelectValue placeholder="All types" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All types</SelectItem>
            <SelectItem value="server">Server</SelectItem>
            <SelectItem value="workstation">Workstation</SelectItem>
            <SelectItem value="container">Container</SelectItem>
            <SelectItem value="cloud">Cloud</SelectItem>
            <SelectItem value="other">Other</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Environment Filter */}
      <div className="space-y-2">
        <Label>Environment</Label>
        <div className="grid grid-cols-4 gap-1 p-1 bg-muted rounded-lg">
          {["all", "prod", "staging", "dev"].map((env) => (
            <Button
              key={env}
              variant={filters.environment === env ? "default" : "ghost"}
              size="sm"
              className="h-8 text-xs"
              onClick={() => updateFilter("environment", env)}
            >
              {env}
            </Button>
          ))}
        </div>
      </div>

      {/* Status Filter */}
      <div className="space-y-2">
        <Label>Status</Label>
        <Select value={filters.status || "all"} onValueChange={(v) => updateFilter("status", v)}>
          <SelectTrigger>
            <SelectValue placeholder="All statuses" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            <SelectItem value="active">Active</SelectItem>
            <SelectItem value="retired">Retired</SelectItem>
            <SelectItem value="unknown">Unknown</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Severity Filter */}
      <div className="space-y-2">
        <Label>Severity</Label>
        <Select value={filters.severity || "all"} onValueChange={(v) => updateFilter("severity", v)}>
          <SelectTrigger>
            <SelectValue placeholder="All severities" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All severities</SelectItem>
            <SelectItem value="critical">Critical</SelectItem>
            <SelectItem value="high">High</SelectItem>
            <SelectItem value="medium">Medium</SelectItem>
            <SelectItem value="low">Low</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <Separator />

      {/* Toggle Filters */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <Label htmlFor="internet-facing" className="text-sm font-normal">
            Internet-facing
          </Label>
          <Switch
            id="internet-facing"
            checked={filters.internetFacing || false}
            onCheckedChange={(v) => updateFilter("internetFacing", v)}
          />
        </div>

        <div className="flex items-center justify-between">
          <Label htmlFor="has-kev" className="text-sm font-normal">
            Has KEV
          </Label>
          <Switch id="has-kev" checked={filters.hasKev || false} onCheckedChange={(v) => updateFilter("hasKev", v)} />
        </div>

        <div className="flex items-center justify-between">
          <Label htmlFor="eol-only" className="text-sm font-normal">
            EOL only
          </Label>
          <Switch
            id="eol-only"
            checked={filters.eolOnly || false}
            onCheckedChange={(v) => updateFilter("eolOnly", v)}
          />
        </div>
      </div>

      <Separator />

      {/* Actions */}
      <div className="flex gap-2">
        <Button variant="outline" size="sm" className="flex-1 bg-transparent" onClick={() => onChange({})}>
          <RotateCcw className="mr-2 h-4 w-4" />
          Reset
        </Button>
      </div>
    </div>
  )
}
