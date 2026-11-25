"use client";

export default function WorkflowSteps({
  labels,
  active,
  onSelect,
}: {
  labels: readonly string[];
  active: number;
  onSelect?: (step: number) => void;
}) {
  return (
    <ol className="guided-steps" aria-label="Workflow progress">
      {labels.map((label, index) => (
        <li
          key={label}
          aria-current={index === active ? "step" : undefined}
          data-complete={index < active}
        >
          <button
            type="button"
            disabled={!onSelect || index >= active}
            onClick={() => onSelect?.(index)}
          >
            <span className="guided-steps__number" aria-hidden="true">
              {index < active ? "✓" : index + 1}
            </span>
            <span>{label}</span>
          </button>
        </li>
      ))}
    </ol>
  );
}
