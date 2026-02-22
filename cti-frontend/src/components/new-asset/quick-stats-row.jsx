"use client"

import { Card } from "./ui/card"
import { Server, AlertTriangle, Globe, Clock4 } from "lucide-react"



export function QuickStatsRow({ onStatClick, stats }) {
  // Use passed stats or fallback to "-" (loading)
  const total = stats?.total ?? "-"
  const withVulns = stats?.withVulns ?? "-"
  const internetFacing = stats?.internetFacing ?? "-"
  const eol = stats?.eol ?? "-"

  const items = [
    { label: "Total Assets", value: total, icon: Server, filter: {} },
    {
      label: "Assets with Vulns",
      value: withVulns,
      sublabel: total !== "-" && withVulns !== "-" ? `${Math.round((withVulns / total) * 100)}% of total` : "",
      icon: AlertTriangle,
      filter: { hasVulns: true },
    },
    { 
      label: "Internet-Facing", 
      value: internetFacing, 
      sublabel: total !== "-" && internetFacing !== "-" ? `${Math.round((internetFacing / total) * 100)}% of total` : "", 
      icon: Globe, 
      filter: { internetFacing: true } 
    },
    { 
      label: "EOL/EOS", 
      value: eol, 
      sublabel: total !== "-" && eol !== "-" ? `${Math.round((eol / total) * 100)}% of total` : "", 
      icon: Clock4, 
      filter: { eolOnly: true } 
    },
  ]

  return (
    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
      {items.map((stat) => {
        const Icon = stat.icon
        return (
          <Card
            key={stat.label}
            className="p-4 cursor-pointer transition-colors hover:bg-accent"
            onClick={() => onStatClick(stat.filter)}
          >
            <div className="flex items-start justify-between">
              <div className="space-y-1">
                <p className="text-sm text-muted-foreground">{stat.label}</p>
                <p className="text-2xl font-semibold">{stat.value}</p>
                {stat.sublabel && <p className="text-xs text-muted-foreground">{stat.sublabel}</p>}
              </div>
              <Icon className="h-5 w-5 text-muted-foreground" />
            </div>
          </Card>
        )
      })}
    </div>
  )
}
