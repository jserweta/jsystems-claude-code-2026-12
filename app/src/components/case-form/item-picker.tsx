import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { pl } from "@/lib/i18n/pl";
import { describedBy, fieldId } from "./field";
import type { OrderItemInfo } from "./mismatch";

interface ItemPickerProps {
  items: OrderItemInfo[];
  value: number | null;
  onChange: (itemId: number) => void;
  hasError: boolean;
  disabled?: boolean;
}

/** Radio list for multi-item orders (AC-04). */
export function ItemPicker({ items, value, onChange, hasError, disabled }: ItemPickerProps) {
  return (
    <RadioGroup
      value={value === null ? "" : String(value)}
      onValueChange={(v) => onChange(Number(v))}
      aria-labelledby="orderItemId-label"
      aria-invalid={hasError}
      aria-describedby={describedBy("orderItemId", { hint: true, error: hasError })}
      disabled={disabled}
      className="gap-2"
    >
      {items.map((item, index) => {
        const id = index === 0 ? fieldId("orderItemId") : `orderItem-${item.itemId}`;
        return (
          <div key={item.itemId} className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2">
            <RadioGroupItem value={String(item.itemId)} id={id} />
            <Label htmlFor={id} className="flex-1 cursor-pointer text-sm">
              {pl.form.itemLabel(item.name, item.quantity)}
            </Label>
          </div>
        );
      })}
    </RadioGroup>
  );
}
