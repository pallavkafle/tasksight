"use client";

import { Select as SelectPrimitive } from "@base-ui/react/select";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "cn";

export interface SelectOption {
  value: string;
  label: string;
}

interface SelectProps {
  value: string | null;
  onValueChange: (value: string) => void;
  options: SelectOption[];
  ariaLabel: string;
  disabled?: boolean;
  tone?: "default" | "sidebar";
  className?: string;
}

export function Select({
  value,
  onValueChange,
  options,
  ariaLabel,
  disabled,
  tone = "default",
  className,
}: SelectProps) {
  return (
    <SelectPrimitive.Root
      value={value}
      onValueChange={(next) => {
        if (next !== null) onValueChange(String(next));
      }}
      items={options}
      disabled={disabled}
    >
      <SelectPrimitive.Trigger
        aria-label={ariaLabel}
        className={cn(
          "inline-flex h-8 min-w-0 cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 text-sm outline-none transition-colors",
          "data-disabled:cursor-not-allowed data-disabled:opacity-50",
          tone === "sidebar"
            ? "border-white/15 bg-white/10 text-sidebar-foreground hover:bg-white/15 focus-visible:border-white/40 focus-visible:ring-2 focus-visible:ring-white/20 data-popup-open:bg-white/15"
            : "border-input bg-popover text-foreground hover:border-ring/60 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25 data-popup-open:border-ring",
          className,
        )}
      >
        <SelectPrimitive.Value className="truncate" />
        <SelectPrimitive.Icon className="shrink-0 opacity-70">
          <ChevronDown className="size-4" />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>

      <SelectPrimitive.Portal>
        <SelectPrimitive.Positioner sideOffset={6} alignItemWithTrigger={false} className="z-[60]">
          <SelectPrimitive.Popup className="min-w-(--anchor-width) rounded-lg border bg-popover p-1 text-sm text-popover-foreground shadow-lg outline-none">
            {options.map((o) => (
              <SelectPrimitive.Item
                key={o.value}
                value={o.value}
                className="flex cursor-default items-center justify-between gap-6 rounded-md px-2 py-1.5 outline-none select-none data-highlighted:bg-primary/10 data-selected:font-medium"
              >
                <SelectPrimitive.ItemText>{o.label}</SelectPrimitive.ItemText>
                <SelectPrimitive.ItemIndicator>
                  <Check className="size-3.5 text-primary" />
                </SelectPrimitive.ItemIndicator>
              </SelectPrimitive.Item>
            ))}
          </SelectPrimitive.Popup>
        </SelectPrimitive.Positioner>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}
