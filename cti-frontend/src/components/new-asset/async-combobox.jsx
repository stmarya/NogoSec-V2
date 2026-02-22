"use client"

import * as React from "react"
import { Check, ChevronsUpDown, Loader2 } from "lucide-react"

import { cn } from "../../lib/utils"
import { Button } from "./ui/button"
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "./ui/command"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "./ui/popover"

export function AsyncCombobox({
  value,
  onChange,
  fetcher,
  label = "Select item...",
  placeholder = "Search...",
  emptyMessage = "No item found.",
  disabled = false,
  className
}) {
  const [open, setOpen] = React.useState(false)
  const [items, setItems] = React.useState([])
  const [loading, setLoading] = React.useState(false)
  const [inputValue, setInputValue] = React.useState("")
  
  // Debounce logic
  React.useEffect(() => {
    if (!open) returnItem()

    const timer = setTimeout(() => {
      fetchItems(inputValue)
    }, 300)

    return () => clearTimeout(timer)
  }, [inputValue, open])

  // Reset items when closed or re-opened
  React.useEffect(() => {
    if (open && items.length === 0) {
      fetchItems("")
    }
  }, [open])

  const fetchItems = async (query) => {
    if (!fetcher) return
    setLoading(true)
    try {
      const res = await fetcher(query)
      // Assuming fetcher returns string[] or {value, label}[]
      // We normalize to {value, label}
      const normalized = Array.isArray(res) 
        ? res.map(item => typeof item === 'string' ? { value: item, label: item } : item)
        : []
      setItems(normalized)
    } catch (error) {
      console.error("AsyncCombobox fetch error:", error)
      setItems([])
    } finally {
      setLoading(false)
    }
  }

  const returnItem = () => {
     setItems([])
     setInputValue("")
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          role="combobox"
          aria-expanded={open}
          className={cn("w-full justify-between", className)}
          disabled={disabled}
        >
          <span className="truncate">
             {value || label}
          </span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
        <Command shouldFilter={false}>
          <CommandInput 
            placeholder={placeholder} 
            value={inputValue} 
            onValueChange={setInputValue} 
          />
          <CommandList>
            {loading ? (
              <div className="flex items-center justify-center p-4 text-sm text-muted-foreground">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Loading...
              </div>
            ) : items.length === 0 ? (
               <CommandEmpty>{emptyMessage}</CommandEmpty>
            ) : (
                <CommandGroup>
                {items.map((item) => (
                    <CommandItem
                    key={item.value}
                    value={item.value}
                    onSelect={(currentValue) => {
                        onChange(currentValue === value ? "" : currentValue)
                        setOpen(false)
                    }}
                    >
                    <Check
                        className={cn(
                        "mr-2 h-4 w-4",
                        value === item.value ? "opacity-100" : "opacity-0"
                        )}
                    />
                    {item.label}
                    </CommandItem>
                ))}
                </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
