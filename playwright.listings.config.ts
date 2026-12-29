import { defineConfig } from "@playwright/test";
import config from "./playwright.config";

// Run separately: these cases change availability in the disposable CI database.
export default defineConfig(config, {
  testDir: "./tests/listings",
  workers: 1,
});
