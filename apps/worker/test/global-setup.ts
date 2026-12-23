import { prepareTestDatabase } from "@vigiasite/core/testing";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  interface ProvidedContext {
    databaseUrl: string;
  }
}

export default function setup(project: TestProject): void {
  project.provide("databaseUrl", prepareTestDatabase("worker"));
}
