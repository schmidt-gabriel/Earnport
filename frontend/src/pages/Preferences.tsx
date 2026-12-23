import { Card, Field, Select } from "../components/ui";
import { setNumberFormat, type NumberFormat } from "../lib/numberFormat";
import { useNumberFormat } from "../lib/useNumberFormat";

export default function Preferences() {
  const format = useNumberFormat();
  return (
    <div className="max-w-xl space-y-4">
      <Card className="p-5">
        <Field label="Formato numérico">
          <Select
            value={format}
            onChange={(e) => setNumberFormat(e.target.value as NumberFormat)}
          >
            <option value="comma">1.099,55</option>
            <option value="dot">1,099.55</option>
          </Select>
        </Field>
      </Card>
    </div>
  );
}
