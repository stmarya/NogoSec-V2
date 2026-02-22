"use client"

import { useState, useMemo } from "react"
import { useReactTable, flexRender } from "@tanstack/react-table"
import {
  getCoreRowModel,
  getSortedRowModel,
  getPaginationRowModel,
  getFilteredRowModel,
} from "@tanstack/table-core"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table"
import { Button } from "./ui/button"
import { Badge } from "./ui/badge"
import { Checkbox } from "./ui/checkbox"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select"
import {
  MoreVertical,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Trash2,
  Tag,
  FileDown,
  Eye,
  Package,
  Globe,
} from "lucide-react"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "./ui/dropdown-menu"
import { Skeleton } from "./ui/skeleton"
import { AssetDrawer } from "./asset-drawer"





export function AssetsTable({ data, total, isLoading, pagination, onPaginationChange }) {
  const [sorting, setSorting] = useState([])
  const [rowSelection, setRowSelection] = useState({})
  const [selectedAsset, setSelectedAsset] = useState(null)

  const columns = useMemo(
    () => [
      {
        id: "select",
        header: ({ table }) => (
          <Checkbox
            checked={table.getIsAllPageRowsSelected()}
            onCheckedChange={(value) => table.toggleAllPageRowsSelected(!!value)}
            aria-label="Select all"
          />
        ),
        cell: ({ row }) => (
          <Checkbox
            checked={row.getIsSelected()}
            onCheckedChange={(value) => row.toggleSelected(!!value)}
            aria-label="Select row"
          />
        ),
        enableSorting: false,
      },
      {
        accessorKey: "name",
        header: ({ column }) => (
          <Button variant="ghost" onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}>
            Asset
            <ArrowUpDown className="ml-2 h-4 w-4" />
          </Button>
        ),
        cell: ({ row }) => (
          <div>
            <div className="font-medium">{row.original.name}</div>
            <div className="text-sm text-muted-foreground">{row.original.hostname}</div>
          </div>
        ),
      },
      {
        accessorKey: "vendor",
        header: "Vendor / Product / Version",
        cell: ({ row }) => (
          <div className="text-sm">
            <div className="font-medium">{row.original.vendor}</div>
            <div className="text-muted-foreground">
              {row.original.product} {row.original.version}
            </div>
          </div>
        ),
      },
      {
        accessorKey: "environment",
        header: "Environment",
        cell: ({ row }) => (
          <Badge variant={row.original.environment === "prod" ? "default" : "secondary"}>
            {row.original.environment}
          </Badge>
        ),
      },
      {
        accessorKey: "internetFacing",
        header: "Exposure",
        cell: ({ row }) =>
          row.original.internetFacing ? (
            <Badge variant="destructive" className="gap-1">
              <Globe className="h-3 w-3" />
              Internet-facing
            </Badge>
          ) : (
            <Badge variant="outline">Internal</Badge>
          ),
      },
      {
        accessorKey: "cves",
        header: "CVE Summary",
        cell: ({ row }) => {
          const cves = row.original.cves || { critical: 0, high: 0, medium: 0, low: 0 }
          return (
            <div className="flex gap-1">
              {(cves.critical > 0 || cves.CRITICAL > 0) && (
                <Badge variant="destructive" className="text-xs">
                  C: {cves.critical || cves.CRITICAL}
                </Badge>
              )}
              {(cves.high > 0 || cves.HIGH > 0) && (
                <Badge variant="destructive" className="text-xs bg-orange-500">
                  H: {cves.high || cves.HIGH}
                </Badge>
              )}
              {(cves.medium > 0 || cves.MEDIUM > 0) && (
                <Badge variant="secondary" className="text-xs">
                  M: {cves.medium || cves.MEDIUM}
                </Badge>
              )}
              {(cves.low > 0 || cves.LOW > 0) && (
                <Badge variant="outline" className="text-xs">
                  L: {cves.low || cves.LOW}
                </Badge>
              )}
            </div>
          )
        },
      },
      {
        accessorKey: "riskScore",
        header: ({ column }) => (
          <Button variant="ghost" onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}>
            Risk Score
            <ArrowUpDown className="ml-2 h-4 w-4" />
          </Button>
        ),
        cell: ({ row }) => {
          const score = row.original.riskScore
          const variant = score >= 80 ? "destructive" : score >= 50 ? "default" : "secondary"
          return (
            <Badge variant={variant} className="font-mono">
              {score}
            </Badge>
          )
        },
      },
      {
        accessorKey: "lastSeen",
        header: "Last Seen",
        cell: ({ row }) => (
          <div className="text-sm text-muted-foreground">{new Date(row.original.lastSeen).toLocaleDateString()}</div>
        ),
      },
      {
        id: "actions",
        cell: ({ row }) => (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon">
                <MoreVertical className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => setSelectedAsset(row.original)}>
                <Eye className="mr-2 h-4 w-4" />
                View Details
              </DropdownMenuItem>
              <DropdownMenuItem>
                <Tag className="mr-2 h-4 w-4" />
                Add Tag
              </DropdownMenuItem>
              <DropdownMenuItem>
                <FileDown className="mr-2 h-4 w-4" />
                Export
              </DropdownMenuItem>
              <DropdownMenuItem className="text-destructive">
                <Trash2 className="mr-2 h-4 w-4" />
                Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ),
      },
    ],
    [],
  )

  const pageCount = useMemo(() => {
    return Math.ceil(total / pagination.pageSize)
  }, [total, pagination.pageSize])

  const table = useReactTable({
    data,
    columns,
    pageCount,
    state: {
      sorting,
      rowSelection,
      pagination,
    },
    manualPagination: true,
    onPaginationChange,
    onSortingChange: setSorting,
    onRowSelectionChange: setRowSelection,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
  })

  const selectedCount = table.getFilteredSelectedRowModel().rows.length

  if (isLoading) {
    return (
      <div className="space-y-3">
        {[...Array(5)].map((_, i) => (
          <Skeleton key={i} className="h-16 w-full" />
        ))}
      </div>
    )
  }

  if (!isLoading && data.length === 0) {
    return (
      <div className="rounded-lg border border-dashed p-12 text-center">
        <Package className="mx-auto h-12 w-12 text-muted-foreground mb-4" />
        <h3 className="text-lg font-semibold mb-2">No assets found</h3>
        <p className="text-sm text-muted-foreground mb-4">
          Get started by adding your first asset or importing an SBOM file
        </p>
        <div className="flex justify-center gap-2">
          <Button>
            <Package className="mr-2 h-4 w-4" />
            Add Asset
          </Button>
          <Button variant="outline">
            <FileDown className="mr-2 h-4 w-4" />
            Import SBOM
          </Button>
        </div>
      </div>
    )
  }

  return (
    <>
      <div className="space-y-4">
        {/* Bulk Actions Bar */}
        {selectedCount > 0 && (
          <div className="flex items-center justify-between rounded-lg bg-muted p-3">
            <span className="text-sm font-medium">{selectedCount} selected</span>
            <div className="flex gap-2">
              <Button variant="outline" size="sm">
                <Tag className="mr-2 h-4 w-4" />
                Tag
              </Button>
              <Button variant="outline" size="sm">
                <FileDown className="mr-2 h-4 w-4" />
                Export
              </Button>
              <Button variant="destructive" size="sm">
                <Trash2 className="mr-2 h-4 w-4" />
                Delete
              </Button>
            </div>
          </div>
        )}

        {/* Table */}
        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              {table.getHeaderGroups().map((headerGroup) => (
                <TableRow key={headerGroup.id}>
                  {headerGroup.headers.map((header) => (
                    <TableHead key={header.id}>
                      {header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}
                    </TableHead>
                  ))}
                </TableRow>
              ))}
            </TableHeader>
            <TableBody>
              {table.getRowModel().rows.map((row) => (
                <TableRow
                  key={row.id}
                  className="cursor-pointer"
                  onClick={(e) => {
                    if (e.target.closest("button, input")) return
                    setSelectedAsset(row.original)
                  }}
                >
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>

        {/* Pagination */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">Rows per page</span>
            <Select
              value={String(table.getState().pagination.pageSize)}
              onValueChange={(value) => table.setPageSize(Number(value))}
            >
              <SelectTrigger className="w-20">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[10, 20, 50, 100].map((size) => (
                  <SelectItem key={size} value={String(size)}>
                    {size}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">
              Page {table.getState().pagination.pageIndex + 1} of {table.getPageCount()}
            </span>
            <Button
              variant="outline"
              size="icon"
              onClick={() => table.previousPage()}
              disabled={!table.getCanPreviousPage()}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button variant="outline" size="icon" onClick={() => table.nextPage()} disabled={!table.getCanNextPage()}>
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </div>

      {/* Asset Drawer */}
      <AssetDrawer
        asset={selectedAsset}
        open={!!selectedAsset}
        onOpenChange={(open) => !open && setSelectedAsset(null)}
      />
    </>
  )
}
