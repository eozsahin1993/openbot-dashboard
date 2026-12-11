import { describe, expect, it } from "vitest";
import { testApp, UNREACHABLE_DATABASE_URL } from "../helpers/app.ts";

interface OpenApiDocument {
  openapi: string;
  info: { title: string; version: string };
  paths: Record<string, Record<string, { responses: Record<string, unknown> }>>;
}

describe("GET /openapi.json", () => {
  it("documents every route from its zod schemas, and hides itself", async () => {
    const response = await testApp(UNREACHABLE_DATABASE_URL).inject({ url: "/openapi.json" });
    expect(response.statusCode).toBe(200);

    const doc = response.json<OpenApiDocument>();
    expect(doc.openapi).toMatch(/^3\./);
    expect(doc.info).toMatchObject({ title: "openbot-dashboard", version: "0.0.0" });
    expect(Object.keys(doc.paths)).toEqual(["/healthz"]);

    const { responses } = doc.paths["/healthz"]?.get ?? { responses: {} };
    expect(Object.keys(responses).sort()).toEqual(["200", "503"]);
    expect(JSON.stringify(responses["503"])).toContain("reason");
  });
});
