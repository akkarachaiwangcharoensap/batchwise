/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: { agentUpgrade: "security" },
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Opt in for container builds; existing local next start behavior is retained.
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
  outputFileTracingIncludes: {
    "/*": [
      "node_modules/better-sqlite3/prebuilds/*.node",
      "./scripts/dataset-status-worker.mjs",
    ],
  },
  // Runtime state belongs on persistent disk, including for host-built artifacts.
  outputFileTracingExcludes: {
    "/*": [
      "./*.db*",
      "./data/**/*.db*",
      "./data/raw/**/*",
      "./data/state/**/*",
      "./.env*",
      "./.venv/**/*",
    ],
  },
  // better-sqlite3 is a native module: keep it out of the bundler.
  serverExternalPackages: ["better-sqlite3"],
};

export default nextConfig;
