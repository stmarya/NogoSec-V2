"use client"
import { useState, useMemo, useEffect } from "react"
import api from "../../services/api"
import { useAssetAnalytics } from "../../hooks/useAssetAnalytics"
import { useTimeRange, DateHelpers } from "../TimeRangeKit"

import { Card } from "./ui/card"
import { Button } from "./ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select"
import { Badge } from "./ui/badge"
import { Calendar, TrendingUp, PieChart, AlertTriangle, X } from "lucide-react"
import { Skeleton } from "./ui/skeleton"
import {
  Area,
  AreaChart,
  Pie,
  PieChart as RePieChart,
  Cell,
  ResponsiveContainer,
  XAxis,
  YAxis,
  CartesianGrid,
  Legend,
} from "recharts"
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "./ui/chart"

export function AnalyticsTab() {
  const [scope, setScope] = useState("inventory")
  const [selectedCombos, setSelectedCombos] = useState([]) // Array of strings or objects if needed
  
  // Time Range
  const { start, end } = useTimeRange()
  const { startStr, endStr } = useMemo(() => {
     if (start && end) return { startStr: DateHelpers.toISODate(start), endStr: DateHelpers.toISODate(end) }
     const e = new Date()
     const s = new Date(e)
     s.setDate(s.getDate() - 30) // default last 30 days
     return { startStr: DateHelpers.toISODate(s), endStr: DateHelpers.toISODate(e) }
  }, [start, end])

  // Analytics Hook for Top Risk & Vendors
  const query = useMemo(() => ({ scope }), [scope])
  const { topRiskAssets, assetsVendorRows, loading: analyticsLoading } = useAssetAnalytics(query, 0)

  // Trend Chart State
  const [trendData, setTrendData] = useState([])
  const [trendLoading, setTrendLoading] = useState(false)

  // Fetch Trend Data
  useEffect(() => {
    let active = true
    const fetchTrend = async () => {
      setTrendLoading(true)
      try {
        // If we have combos, we might need multiple fetches or a specific API
        // For now simplifying to base trend or handling basic combos if API supports it
        const resp = await api.get("/api/cves/trend", { 
          start: startStr, 
          end: endStr, 
          scope: scope
        })
        
        if (active) {
            const normalized = (resp || []).map(d => ({
                ...d,
                critical: d.critical || d.CRITICAL || 0,
                high: d.high || d.HIGH || 0,
                medium: d.medium || d.MEDIUM || 0,
                low: d.low || d.LOW || 0,
                date: d.date || d.month || ""
            }))
            setTrendData(normalized)
        }
      } catch (err) {
        console.error("Failed to fetch trend", err)
      } finally {
        if (active) setTrendLoading(false)
      }
    }
    fetchTrend()
    return () => { active = false }
  }, [startStr, endStr, scope, selectedCombos])

  const isLoading = analyticsLoading || trendLoading

  if (isLoading && !trendData.length && !topRiskAssets.length) {
    return (
      <div className="space-y-6">
        <div className="flex justify-between items-center">
          <Skeleton className="h-10 w-64" />
          <Skeleton className="h-10 w-32" />
        </div>
        <Skeleton className="h-96 w-full" />
        <div className="grid gap-6 md:grid-cols-2">
          <Skeleton className="h-96 w-full" />
          <Skeleton className="h-96 w-full" />
        </div>
      </div>
    )
  }

  // Vendor Data formatting
  const formattedVendorData = assetsVendorRows.map((v, i) => ({
      name: v.vendor,
      value: v.total,
      color: `hsl(${i * 60}, 70%, 50%)` // Basic color gen
  }))

  const removeCombo = (index) => {
    setSelectedCombos(selectedCombos.filter((_, i) => i !== index))
  }

  // Add combo logic (placeholder or real if implementing complex filter)
  const addCombo = () => {
      // Logic to open a modal or add a placeholder
      if (selectedCombos.length < 3) {
          setSelectedCombos([...selectedCombos, `Selection ${selectedCombos.length + 1}`])
      }
  }

  return (
    <div className="space-y-6">
      {/* Controls */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
           <Calendar className="h-4 w-4 text-muted-foreground" />
           <span className="text-sm font-medium">{startStr} - {endStr}</span>
           {/* Date picker handled by global TimerangeKit mostly, or could add local override here */}

          <Select value={scope} onValueChange={setScope}>
            <SelectTrigger className="w-32">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="inventory">Inventory</SelectItem>
              <SelectItem value="global">Global</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <Badge variant="secondary" className="text-xs">
          Analytics loads on demand to keep Inventory fast
        </Badge>
      </div>

      {/* CVE Trend Chart */}
      <Card className="p-6">
        <div className="space-y-4">
          <div className="flex items-center justify-between">
             {/* ... Header ... */}
             <div>
              <h3 className="font-semibold text-lg flex items-center gap-2">
                <TrendingUp className="h-5 w-5" />
                CVE Trend
              </h3>
              <p className="text-sm text-muted-foreground mt-1">Comparisons based on scope: {scope}</p>
            </div>
            {/* Logic for combos paused for now or simplified */}
          </div>

          <ChartContainer
            config={{
              critical: { label: "Critical", color: "hsl(var(--destructive))" },
              high: { label: "High", color: "hsl(20 90% 50%)" },
              medium: { label: "Medium", color: "hsl(45 90% 50%)" },
              low: { label: "Low", color: "hsl(var(--muted-foreground))" },
            }}
            className="h-80"
          >
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={trendData}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                <XAxis dataKey="date" className="text-xs" />
                <YAxis className="text-xs" />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Legend />
                <Area
                  type="monotone"
                  dataKey="critical"
                  stackId="1"
                  stroke="hsl(var(--destructive))"
                  fill="hsl(var(--destructive))"
                  fillOpacity={0.6}
                />
                <Area
                  type="monotone"
                  dataKey="high"
                  stackId="1"
                  stroke="hsl(20 90% 50%)"
                  fill="hsl(20 90% 50%)"
                  fillOpacity={0.6}
                />
                <Area
                  type="monotone"
                  dataKey="medium"
                  stackId="1"
                  stroke="hsl(45 90% 50%)"
                  fill="hsl(45 90% 50%)"
                  fillOpacity={0.6}
                />
                <Area
                  type="monotone"
                  dataKey="low"
                  stackId="1"
                  stroke="hsl(var(--muted-foreground))"
                  fill="hsl(var(--muted-foreground))"
                  fillOpacity={0.6}
                />
              </AreaChart>
            </ResponsiveContainer>
          </ChartContainer>
        </div>
      </Card>

      <div className="grid gap-6 md:grid-cols-2">
        {/* Top Vendors Donut */}
        <Card className="p-6">
          <div className="space-y-4">
            <div>
              <h3 className="font-semibold text-lg flex items-center gap-2">
                <PieChart className="h-5 w-5" />
                Top Vendors by CVE Count
              </h3>
              <p className="text-sm text-muted-foreground mt-1">
                Based on {scope}
              </p>
            </div>

            <ChartContainer
              config={{
                value: { label: "CVEs", color: "hsl(var(--primary))" },
              }}
              className="h-64"
            >
              <ResponsiveContainer width="100%" height="100%">
                <RePieChart>
                  <Pie
                    data={formattedVendorData}
                    cx="50%"
                    cy="50%"
                    innerRadius={60}
                    outerRadius={90}
                    paddingAngle={2}
                    dataKey="value"
                  >
                    {formattedVendorData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <ChartTooltip content={<ChartTooltipContent />} />
                </RePieChart>
              </ResponsiveContainer>
            </ChartContainer>

            <div className="space-y-2">
              {formattedVendorData.slice(0, 5).map((vendor) => (
                <div key={vendor.name} className="flex items-center justify-between text-sm">
                  <div className="flex items-center gap-2">
                    <div className="w-3 h-3 rounded-full" style={{ backgroundColor: vendor.color }} />
                    <span>{vendor.name}</span>
                  </div>
                  <span className="font-medium">{vendor.value}</span>
                </div>
              ))}
            </div>
          </div>
        </Card>

        {/* Top Risk Assets */}
        <Card className="p-6">
          <div className="space-y-4">
            <div>
              <h3 className="font-semibold text-lg flex items-center gap-2">
                <AlertTriangle className="h-5 w-5" />
                Top Risk Assets
              </h3>
              <p className="text-sm text-muted-foreground mt-1">Assets with highest risk scores</p>
            </div>

            <div className="space-y-3">
              {topRiskAssets.map((asset, index) => (
                <div key={asset.id} className="flex items-center justify-between rounded-lg border p-3">
                  <div className="flex items-center gap-3 flex-1 min-w-0">
                    <div className="flex items-center justify-center w-6 h-6 rounded-full bg-muted text-xs font-medium">
                      {index + 1}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="font-medium text-sm truncate">{asset.name}</div>
                      <div className="flex flex-wrap gap-1 mt-1">
                          <Badge variant={asset.risk >= 80 ? "destructive" : "outline"} className="text-xs">
                             Score: {asset.risk} 
                          </Badge>
                          <Badge variant="outline" className="text-xs">{asset.env}</Badge>
                      </div>
                    </div>
                  </div>
                  {/* Badge handled above */}
                </div>
              ))}
            </div>

            <Button variant="outline" className="w-full bg-transparent">
              View All Assets
            </Button>
          </div>
        </Card>
      </div>
    </div>
  )
}
