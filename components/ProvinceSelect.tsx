"use client";
import { REFERENCE_AREAS } from "@/lib/reference-geography";
export default function ProvinceSelect({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="reference-province">
      Reference province
      <select
        className="select"
        aria-label="Reference province"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">Flyer’s region</option>
        {REFERENCE_AREAS.map((a) => (
          <option value={a.code} key={a.code}>
            {a.name}
          </option>
        ))}
      </select>
    </label>
  );
}
