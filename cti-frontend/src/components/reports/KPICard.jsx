import React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { Badge } from "../ui/badge";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "../ui/tooltip";
import {
  TrendingUp,
  TrendingDown,
  Clock,
  Send,
  AlertTriangle,
} from "lucide-react";

export function KPICard({ title, value, change, tooltip, icon, status }) {
  const getStatusColor = () => {
    switch (status) {
      case "success":
        return "text-security-success";
      case "warning":
        return "text-security-medium";
      case "error":
        return "text-security-critical";
      default:
        return "text-primary";
    }
  };

  return (
    <Card className="relative overflow-hidden">
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">
          {title}
        </CardTitle>
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <div className={`p-2 rounded-lg bg-muted/50 ${getStatusColor()}`}>
                {icon}
              </div>
            </TooltipTrigger>
            <TooltipContent>
              <p className="max-w-xs text-sm">{tooltip}</p>
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </CardHeader>
      <CardContent>
        <div className="flex items-center justify-between">
          <div className="text-2xl font-bold text-foreground">{value}</div>
          {change && (
            <Badge
              variant={change.type === "increase" ? "destructive" : "secondary"}
              className="flex items-center gap-1"
            >
              {change.type === "increase" ? (
                <TrendingUp className="h-3 w-3" />
              ) : (
                <TrendingDown className="h-3 w-3" />
              )}
              {Math.abs(change.value)}%
            </Badge>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
