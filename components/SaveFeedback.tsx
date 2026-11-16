export default function SaveFeedback({
  saving = false,
  error = "",
  message = "",
}: {
  saving?: boolean;
  error?: string;
  message?: string;
}) {
  if (!saving && !error && !message) return null;
  return (
    <p
      className={`save-feedback${error ? " save-feedback--error" : ""}`}
      role={error ? "alert" : "status"}
      aria-atomic="true"
    >
      {error || (saving ? "Saving…" : message)}
    </p>
  );
}
