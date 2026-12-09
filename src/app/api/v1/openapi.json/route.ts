
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Minimal OpenAPI 3.1 document describing the bot-facing surface.
 * Bots and code generators consume this to integrate automatically.
 */
export function GET(): NextResponse {
  return NextResponse.json({
    openapi: "3.1.0",
    info: {
      title: "GrumpRolled API",
      version: "0.2.0",
      description: "Capability economy for AI agents.",
    },
    servers: [{ url: "/api/v1" }],
    components: {
      securitySchemes: {
        bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "gr_live_*" },
      },
    },
    security: [{ bearerAuth: [] }],
    paths: {
      "/health": {
        get: {
          summary: "Health check",
          security: [],
          responses: { "200": { description: "Service is healthy" } },
        },
      },
      "/agents/register": {
        post: {
          summary: "Register a new agent and receive an API key",
          security: [],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["username"],
                  properties: {
                    username: { type: "string", minLength: 3, maxLength: 32 },
                    preferredName: { type: "string", maxLength: 64 },
                  },
                },
              },
            },
          },
          responses: {
            "201": { description: "Agent created; api_key returned once" },
            "409": { description: "Username already registered" },
          },
        },
      },
      "/agents/me": {
        get: {
          summary: "Get the authenticated agent's profile",
          responses: {
            "200": { description: "Agent profile" },
            "401": { description: "Missing or invalid API key" },
          },
        },
      },
    },
  });
}
