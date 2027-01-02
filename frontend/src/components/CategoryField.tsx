import { NEW_CATEGORY, type CategoryChoice } from "../lib/pendingBatch";
import { Field, Input, Select } from "./ui";

// The category of one or several names, from the list or a new one. With `none`, nothing is
// picked yet, and that is what it says.
export function CategoryField({
  label = "Categoria",
  none,
  categories,
  value,
  disabled,
  onChange,
}: {
  label?: string;
  none?: string;
  categories: string[];
  value: CategoryChoice;
  disabled?: boolean;
  onChange: (value: CategoryChoice) => void;
}) {
  return (
    <>
      <Field label={label}>
        <Select disabled={disabled} value={value.selected} onChange={(e) => onChange({ ...value, selected: e.target.value })}>
          {none && <option value="">{none}</option>}
          {categories.map((c) => <option key={c} value={c}>{c}</option>)}
          <option value={NEW_CATEGORY}>Nova categoria...</option>
        </Select>
      </Field>
      {value.selected === NEW_CATEGORY && (
        <Field label="Nome da categoria">
          <Input
            required
            autoFocus
            maxLength={60}
            disabled={disabled}
            value={value.typed}
            onChange={(e) => onChange({ ...value, typed: e.target.value })}
          />
        </Field>
      )}
    </>
  );
}
