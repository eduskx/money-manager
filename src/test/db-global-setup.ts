import { execFileSync } from "node:child_process";

// Runs once before the integration tests: points Prisma at the test database
// and applies every migration, exactly as a deploy would.
export default function setup() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error(
      "TEST_DATABASE_URL is not set. Integration tests wipe their database, " +
        "so they never fall back to DATABASE_URL.",
    );
  }
  process.env.DATABASE_URL = url;
  process.env.DIRECT_URL = url;

  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: url, DIRECT_URL: url },
  });
}
