import { prepareTestDatabase } from "@vigiasite/core/testing";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  interface ProvidedContext {
    databaseUrl: string;
  }
}

export default async function setup(project: TestProject): Promise<void> {
  project.provide("databaseUrl", await prepareTestDatabase("worker"));
}
