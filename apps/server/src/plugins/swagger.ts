import { readFileSync } from "node:fs";
import swagger from "@fastify/swagger";
import fp from "fastify-plugin";
import { jsonSchemaTransform } from "fastify-type-provider-zod";

// The server's package.json sits two levels up from both src/plugins/ and dist/plugins/.
const { version } = JSON.parse(
  readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
) as { version: string };

/**
 * Builds an OpenAPI document from the zod schemas every route declares, and serves it at
 * /openapi.json. Wrapped with fastify-plugin so @fastify/swagger's onRoute hook sees the
 * routes registered after it, outside this plugin; register it before any route.
 */
export default fp(
  async (app) => {
    await app.register(swagger, {
      openapi: {
        info: {
          title: "openbot-dashboard",
          description: "A self-hosted e-ink dashboard that agents and scripts write to.",
          version,
        },
      },
      transform: jsonSchemaTransform,
    });

    app.get("/openapi.json", { schema: { hide: true } }, async () => app.swagger());
  },
  { name: "swagger", fastify: "5.x" },
);
