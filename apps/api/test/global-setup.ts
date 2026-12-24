import { prepareTestDatabase } from "@vigiasite/core/testing";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  interface ProvidedContext {
    databaseUrl: string;
    /** Só para o teste que apaga e recria tudo. */
    demoDatabaseUrl: string;
  }
}

export default async function setup(project: TestProject): Promise<void> {
  project.provide("databaseUrl", await prepareTestDatabase("api"));
  project.provide("demoDatabaseUrl", await prepareTestDatabase("demo"));
}
