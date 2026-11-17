/** Filesystem interpreter paths keep server launch shell-free on every desktop OS. */
export function pipelinePython(
  platform: NodeJS.Platform = process.platform,
): string {
  return (
    process.env.PIPELINE_PYTHON ||
    (platform === "win32" ? ".venv/Scripts/python.exe" : ".venv/bin/python")
  );
}
