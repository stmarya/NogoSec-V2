"use client"

import React, { useState, useMemo, useEffect } from "react"
import api from "../../services/api"
import { useAssetAnalytics } from "../../hooks/useAssetAnalytics"
import { useTimeRange, DateHelpers } from "../TimeRangeKit"
import { Button } from "./ui/button"
import { Card } from "./ui/card"
import { Badge } from "./ui/badge"
import { Sheet, SheetContent, SheetTrigger } from "./ui/sheet"
import { Filter, X } from "lucide-react"
import { FilterPanel } from "./filter-panel"
import { QuickStatsRow } from "./quick-stats-row"
import { AssetsTable } from "./assets-table"
import { CveTrendLineChart } from "./cve-trend-line-chart"



export function InventoryTab() {
  const [filters, setFilters] = useState({})
  const [showMobileFilters, setShowMobileFilters] = useState(false)
  
  const { start, end } = useTimeRange()
  const { startStr, endStr } = useMemo(() => {
    if (start && end) return { startStr: DateHelpers.toISODate(start), endStr: DateHelpers.toISODate(end) }
    const e = new Date()
    const s = new Date(e)
    s.setDate(s.getDate() - 30)
    return { startStr: DateHelpers.toISODate(s), endStr: DateHelpers.toISODate(e) }
  }, [start, end])

  const appliedFilters = Object.entries(filters).filter(([_, value]) => value)

  const removeFilter = (key) => {
    setFilters((prev) => ({ ...prev, [key]: null }))
  }

  /* -------------------------------------------------------------------------- */
  /*                            STATE & FETCHING                                */
  /* -------------------------------------------------------------------------- */
  const [data, setData] = useState([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  
  // Converting filters to query params
  const query = useMemo(() => ({
    page,
    size: pageSize,
    search: filters.search,
    type: filters.type !== 'all' ? filters.type : undefined,
    status: filters.status !== 'all' ? filters.status : undefined,
    severity: filters.severity !== 'all' ? filters.severity : undefined,
    environment: filters.environment !== 'all' ? filters.environment : undefined,
    internet_facing: filters.internetFacing || undefined,
    has_kev: filters.hasKev || undefined,
    eol: filters.eolOnly || undefined,
  }), [page, pageSize, filters])

  // Analytics Hook
  const { assetStats } = useAssetAnalytics(query, total)

  // Trend Data Fetching
  const [trendData, setTrendData] = useState([])
  useEffect(() => {
    let active = true
    const fetchTrend = async () => {
      try {
        const resp = await api.get("/api/cves/trend", { 
          start: startStr, 
          end: endStr, 
          scope: "inventory" 
        })
        if (active) setTrendData(resp || [])
      } catch (err) {
        console.error("Failed to fetch trend", err)
      }
    }
    fetchTrend()
    return () => { active = false }
  }, [startStr, endStr])

  // Effect to fetch assets
  useEffect(() => {
    let active = true
    const fetchAssets = async () => {
      setLoading(true)
      try {
        const resp = await api.assets.list(query)
        if (!active) return

        // Normalize data
        const rawItems = coerceItems(resp)
        const totalCount = coerceTotal(resp, rawItems)

        const normalized = rawItems.map(a => ({
          ...a,
          // Map snake_case API fields to camelCase expected by components
          internetFacing: a.internet_facing || a.exposure === 'Internet',
          cves: a.cve_stats || { critical: 0, high: 0, medium: 0, low: 0 },
          riskScore: a.risk || a.risk_score || 0,
          lastSeen: a.last_seen || a.updated_at || new Date().toISOString()
        }))

        setData(normalized)
        setTotal(totalCount)
      } catch (err) {
        console.error("Failed to fetch assets", err)
      } finally {
        if (active) setLoading(false)
      }
    }

    fetchAssets()
    return () => { active = false }
  }, [query])

  // Reset page when filters change
  useEffect(() => {
    setPage(1)
  }, [
    filters.search, 
    filters.type, 
    filters.status, 
    filters.severity, 
    filters.environment, 
    filters.internetFacing,
    filters.hasKev,
    filters.eolOnly
  ])

  /* -------------------------------------------------------------------------- */
  /*                                HELPERS                                     */
  /* -------------------------------------------------------------------------- */
  function coerceItems(resp) {
    if (Array.isArray(resp)) return resp;
    const cands = [resp?.items, resp?.data, resp?.rows, resp?.results, resp?.assets];
    for (const c of cands) if (Array.isArray(c)) return c;
    return [];
  }

  function coerceTotal(resp, items) {
    if (Array.isArray(resp)) return items.length;
    const cands = [resp?.total, resp?.count, resp?.totalCount, resp?.total_items, resp?.meta?.total, resp?.pagination?.total];
    for (const c of cands) {
      const n = Number(c);
      if (Number.isFinite(n)) return n;
    }
    return items.length;
  }

  return (
    <div className="space-y-6">
      {/* Quick Stats */}
      <QuickStatsRow 
        stats={assetStats} 
        onStatClick={(filter) => setFilters((prev) => ({ ...prev, ...filter }))} 
      />

      {/* CVE Trend Line Chart */}
      <CveTrendLineChart data={trendData} />

      {/* ... (rest of the component) */}

      <div className="flex gap-6">
        {/* Desktop Filter Panel */}
        <aside className="hidden w-64 flex-shrink-0 lg:block">
          <Card className="p-4 sticky top-6">
            <FilterPanel filters={filters} onChange={setFilters} />
          </Card>
        </aside>

        {/* Mobile Filter Button */}
        <div className="lg:hidden w-full">
          <Sheet open={showMobileFilters} onOpenChange={setShowMobileFilters}>
            <SheetTrigger asChild>
              <Button variant="outline" className="w-full mb-4 bg-transparent">
                <Filter className="mr-2 h-4 w-4" />
                Filters {appliedFilters.length > 0 && `(${appliedFilters.length})`}
              </Button>
            </SheetTrigger>
            <SheetContent side="left">
              <FilterPanel filters={filters} onChange={setFilters} />
            </SheetContent>
          </Sheet>
        </div>

        {/* Main Content */}
        <div className="flex-1 min-w-0 space-y-4">
          {/* Applied Filters */}
          {appliedFilters.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-muted-foreground">Filters:</span>
              {appliedFilters.map(([key, value]) => (
                <Badge key={key} variant="secondary" className="gap-1">
                  {key}
                  <button onClick={() => removeFilter(key)} className="ml-1 hover:bg-muted rounded-full">
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
              ))}
              <Button variant="ghost" size="sm" onClick={() => setFilters({})}>
                Clear all
              </Button>
            </div>
          )}

          {/* Assets Table */}
          <AssetsTable 
            data={data}
            total={total}
            isLoading={loading}
            pagination={{ pageIndex: page - 1, pageSize }}
            onPaginationChange={(updater) => {
              // Handle TanStack table pagination state updates
              if (typeof updater === 'function') {
                const newState = updater({ pageIndex: page - 1, pageSize })
                setPage(newState.pageIndex + 1)
                setPageSize(newState.pageSize)
              } else {
                setPage(updater.pageIndex + 1)
                setPageSize(updater.pageSize)
              }
            }}
          />
        </div>
      </div>
    </div>
  )
}
