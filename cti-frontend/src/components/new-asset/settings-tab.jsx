"use client"

import { Card } from "./ui/card"
import { Label } from "./ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select"
import { Switch } from "./ui/switch"
import { Slider } from "./ui/slider"
import { Button } from "./ui/button"
import { Separator } from "./ui/separator"
import { Settings2, Save } from "lucide-react"

export function SettingsTab() {
  return (
    <div className="max-w-3xl space-y-6">
      <Card className="p-6">
        <div className="space-y-6">
          <div>
            <h3 className="font-semibold text-lg flex items-center gap-2 mb-4">
              <Settings2 className="h-5 w-5" />
              Table Defaults
            </h3>

            <div className="space-y-4">
              <div className="space-y-2">
                <Label>Default Sort</Label>
                <Select defaultValue="riskScore">
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="name">Name</SelectItem>
                    <SelectItem value="riskScore">Risk Score</SelectItem>
                    <SelectItem value="lastSeen">Last Seen</SelectItem>
                    <SelectItem value="environment">Environment</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label>Default Page Size</Label>
                <Select defaultValue="20">
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="10">10 rows</SelectItem>
                    <SelectItem value="20">20 rows</SelectItem>
                    <SelectItem value="50">50 rows</SelectItem>
                    <SelectItem value="100">100 rows</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label>Default Columns</Label>
                <div className="text-sm text-muted-foreground">
                  Customize which columns are visible by default in the assets table
                </div>
                <Button variant="outline" size="sm">
                  Configure Columns
                </Button>
              </div>
            </div>
          </div>

          <Separator />

          <div>
            <h3 className="font-semibold mb-4">Risk Scoring Weights</h3>
            <p className="text-sm text-muted-foreground mb-4">
              Adjust how different factors contribute to the overall risk score
            </p>

            <div className="space-y-6">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label>Exposure (Internet-facing)</Label>
                  <span className="text-sm text-muted-foreground">35%</span>
                </div>
                <Slider defaultValue={[35]} max={100} step={5} />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label>Business Criticality</Label>
                  <span className="text-sm text-muted-foreground">30%</span>
                </div>
                <Slider defaultValue={[30]} max={100} step={5} />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label>Patch Status</Label>
                  <span className="text-sm text-muted-foreground">25%</span>
                </div>
                <Slider defaultValue={[25]} max={100} step={5} />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label>Asset Age</Label>
                  <span className="text-sm text-muted-foreground">10%</span>
                </div>
                <Slider defaultValue={[10]} max={100} step={5} />
              </div>
            </div>
          </div>

          <Separator />

          <div>
            <h3 className="font-semibold mb-4">Performance</h3>

            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label>Prefetch Analytics on Idle</Label>
                <div className="text-sm text-muted-foreground">
                  Load analytics data in the background when browser is idle
                </div>
              </div>
              <Switch />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <Button variant="outline">Reset to Defaults</Button>
            <Button>
              <Save className="mr-2 h-4 w-4" />
              Save Settings
            </Button>
          </div>
        </div>
      </Card>
    </div>
  )
}
