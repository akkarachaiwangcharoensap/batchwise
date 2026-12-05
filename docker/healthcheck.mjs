try {
  const response = await globalThis.fetch(
    `http://127.0.0.1:${process.env.PORT || "3000"}/welcome`,
    { signal: globalThis.AbortSignal.timeout(5000), redirect: "error" },
  );
  if (!response.ok) process.exitCode = 1;
} catch {
  process.exitCode = 1;
}
