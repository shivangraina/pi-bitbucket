/**
 * Bitbucket Extension for Pi Agent
 *
 * Registers bb_get, bb_post, bb_put, bb_patch, and bb_delete tools that the
 * LLM can call to interact with the Bitbucket REST API.
 *
 * Credentials are resolved in order:
 *   1. Environment variables: ATLASSIAN_USER_EMAIL + ATLASSIAN_API_TOKEN
 *   2. .mcp.json in the project root (Claude Code / Windsurf compatible)
 *
 * Requires: npx @aashari/mcp-server-atlassian-bitbucket (auto-installed)
 */

import { Type } from "@sinclair/typebox";
import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import { truncateHead, DEFAULT_MAX_BYTES, DEFAULT_MAX_LINES, formatSize } from "@mariozechner/pi-coding-agent";
import { Text } from "@mariozechner/pi-tui";
import * as fs from "node:fs";
import * as path from "node:path";

// ---------------------------------------------------------------------------
// Credentials
// ---------------------------------------------------------------------------

interface BitbucketEnv {
  ATLASSIAN_USER_EMAIL: string;
  ATLASSIAN_API_TOKEN: string;
  PATH: string;
}

/**
 * Resolve Bitbucket credentials.
 *
 * Priority:
 *   1. ATLASSIAN_USER_EMAIL + ATLASSIAN_API_TOKEN env vars
 *   2. .mcp.json in the project root (Claude Code compatible)
 */
function loadEnv(cwd: string): BitbucketEnv | null {
  const defaultPath = "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin";

  // 1. Environment variables
  if (process.env.ATLASSIAN_USER_EMAIL && process.env.ATLASSIAN_API_TOKEN) {
    return {
      ATLASSIAN_USER_EMAIL: process.env.ATLASSIAN_USER_EMAIL,
      ATLASSIAN_API_TOKEN: process.env.ATLASSIAN_API_TOKEN,
      PATH: process.env.PATH ?? defaultPath,
    };
  }

  // 2. .mcp.json (Claude Code / Windsurf format)
  const mcpPath = path.join(cwd, ".mcp.json");
  try {
    const raw = fs.readFileSync(mcpPath, "utf-8");
    const parsed = JSON.parse(raw);
    const env = parsed?.mcpServers?.bitbucket?.env;
    if (env?.ATLASSIAN_USER_EMAIL && env?.ATLASSIAN_API_TOKEN) {
      return {
        ATLASSIAN_USER_EMAIL: env.ATLASSIAN_USER_EMAIL,
        ATLASSIAN_API_TOKEN: env.ATLASSIAN_API_TOKEN,
        PATH: env.PATH ?? defaultPath,
      };
    }
  } catch {
    // fall through
  }

  return null;
}

// ---------------------------------------------------------------------------
// Command builder
// ---------------------------------------------------------------------------

/** Build the npx command with inline env vars. */
function buildCommand(
  env: BitbucketEnv,
  method: string,
  apiPath: string,
  opts: { body?: string; queryParams?: string; jq?: string },
): string {
  const envPrefix = [
    `export ATLASSIAN_USER_EMAIL='${env.ATLASSIAN_USER_EMAIL}'`,
    `export ATLASSIAN_API_TOKEN='${env.ATLASSIAN_API_TOKEN}'`,
    `export PATH='${env.PATH}'`,
  ].join(" && ");

  const parts = [
    "npx -y @aashari/mcp-server-atlassian-bitbucket",
    method,
    `-p '${apiPath}'`,
  ];
  if (opts.body) parts.push(`-b '${opts.body}'`);
  if (opts.queryParams) parts.push(`-q '${opts.queryParams}'`);
  if (opts.jq) parts.push(`--jq '${opts.jq}'`);
  return `${envPrefix} && ${parts.join(" ")}`;
}

/** Run a command via pi.exec and return truncated output. */
async function run(
  pi: ExtensionAPI,
  command: string,
  signal?: AbortSignal,
) {
  const result = await pi.exec("bash", ["-c", command], {
    signal,
    timeout: 30_000,
  });

  // Strip noisy MCP logger lines
  const clean = (result.stdout ?? "")
    .split("\n")
    .filter((l: string) => !l.startsWith("["))
    .join("\n")
    .trim();

  const stderr = (result.stderr ?? "")
    .split("\n")
    .filter((l: string) => !l.startsWith("["))
    .join("\n")
    .trim();

  if (result.code !== 0) {
    return { ok: false as const, output: stderr || clean || `Exit code ${result.code}` };
  }

  const truncation = truncateHead(clean, {
    maxLines: DEFAULT_MAX_LINES,
    maxBytes: DEFAULT_MAX_BYTES,
  });

  let output = truncation.content;
  if (truncation.truncated) {
    output += `\n\n[Truncated: showing ${truncation.outputLines}/${truncation.totalLines} lines `;
    output += `(${formatSize(truncation.outputBytes)}/${formatSize(truncation.totalBytes)})]`;
  }

  return { ok: true as const, output };
}

// ---------------------------------------------------------------------------
// Extension entry point
// ---------------------------------------------------------------------------

export default function (pi: ExtensionAPI) {
  // Shared parameter schemas
  const PathParam = Type.String({
    description:
      'Bitbucket API path, e.g. "/repositories/{workspace}/{repo}/pullrequests"',
  });
  const BodyParam = Type.Optional(
    Type.String({ description: "Request body as a JSON string" }),
  );
  const QueryParam = Type.Optional(
    Type.String({
      description: 'Query parameters as JSON string, e.g. \'{"pagelen":"25"}\'',
    }),
  );
  const JqParam = Type.Optional(
    Type.String({
      description: "JMESPath expression to filter/transform the response",
    }),
  );

  /** Shared execute logic for all HTTP methods. */
  async function execute(
    method: string,
    params: { path: string; body?: string; query_params?: string; jq?: string },
    signal: AbortSignal | undefined,
    ctx: { cwd: string },
  ) {
    const env = loadEnv(ctx.cwd);
    if (!env) {
      return {
        content: [
          {
            type: "text" as const,
            text:
              "Error: Bitbucket credentials not found.\n\n" +
              "Set ATLASSIAN_USER_EMAIL and ATLASSIAN_API_TOKEN env vars,\n" +
              "or add a .mcp.json with bitbucket server config.",
          },
        ],
        isError: true,
      };
    }
    const cmd = buildCommand(env, method, params.path, {
      body: params.body,
      queryParams: params.query_params,
      jq: params.jq,
    });
    const result = await run(pi, cmd, signal);
    return {
      content: [{ type: "text" as const, text: result.output }],
      isError: !result.ok,
      details: { method: method.toUpperCase(), path: params.path },
    };
  }

  /** Shared renderCall for all tools. */
  function renderCall(method: string, args: { path: string; jq?: string }, theme: any) {
    let t = theme.fg("toolTitle", theme.bold(`bb_${method} `));
    t += theme.fg("muted", args.path);
    if (args.jq) t += " " + theme.fg("dim", `| ${args.jq}`);
    return new Text(t, 0, 0);
  }

  // ── GET ──────────────────────────────────────────────────────────────────
  pi.registerTool({
    name: "bb_get",
    label: "Bitbucket GET",
    description:
      "GET a Bitbucket REST API endpoint. Use for reading repos, PRs, comments, pipelines, etc. " +
      'Path example: "/repositories/{workspace}/{repo}/pullrequests". ' +
      "Supports JMESPath filtering via the jq parameter.",
    parameters: Type.Object({ path: PathParam, query_params: QueryParam, jq: JqParam }),
    async execute(_id, params, signal, _onUpdate, ctx) {
      return execute("get", params, signal, ctx);
    },
    renderCall(args, theme) { return renderCall("get", args, theme); },
  });

  // ── POST ─────────────────────────────────────────────────────────────────
  pi.registerTool({
    name: "bb_post",
    label: "Bitbucket POST",
    description:
      "POST to a Bitbucket REST API endpoint. Use for creating PRs, comments, etc. " +
      "Provide the request body as a JSON string.",
    parameters: Type.Object({ path: PathParam, body: BodyParam, query_params: QueryParam, jq: JqParam }),
    async execute(_id, params, signal, _onUpdate, ctx) {
      return execute("post", params, signal, ctx);
    },
    renderCall(args, theme) { return renderCall("post", args, theme); },
  });

  // ── PUT ──────────────────────────────────────────────────────────────────
  pi.registerTool({
    name: "bb_put",
    label: "Bitbucket PUT",
    description: "PUT to a Bitbucket REST API endpoint. Use for updating resources.",
    parameters: Type.Object({ path: PathParam, body: BodyParam, query_params: QueryParam, jq: JqParam }),
    async execute(_id, params, signal, _onUpdate, ctx) {
      return execute("put", params, signal, ctx);
    },
    renderCall(args, theme) { return renderCall("put", args, theme); },
  });

  // ── PATCH ────────────────────────────────────────────────────────────────
  pi.registerTool({
    name: "bb_patch",
    label: "Bitbucket PATCH",
    description: "PATCH a Bitbucket REST API endpoint. Use for partial updates.",
    parameters: Type.Object({ path: PathParam, body: BodyParam, query_params: QueryParam, jq: JqParam }),
    async execute(_id, params, signal, _onUpdate, ctx) {
      return execute("patch", params, signal, ctx);
    },
    renderCall(args, theme) { return renderCall("patch", args, theme); },
  });

  // ── DELETE ───────────────────────────────────────────────────────────────
  pi.registerTool({
    name: "bb_delete",
    label: "Bitbucket DELETE",
    description: "DELETE a Bitbucket REST API endpoint. Use for removing resources.",
    parameters: Type.Object({ path: PathParam, query_params: QueryParam, jq: JqParam }),
    async execute(_id, params, signal, _onUpdate, ctx) {
      return execute("delete", params, signal, ctx);
    },
    renderCall(args, theme) { return renderCall("delete", args, theme); },
  });

  // ── Startup notification ─────────────────────────────────────────────────
  pi.on("session_start", async (_event, ctx) => {
    const env = loadEnv(ctx.cwd);
    if (env) {
      ctx.ui.notify(`Bitbucket tools loaded (${env.ATLASSIAN_USER_EMAIL})`, "info");
    } else {
      ctx.ui.notify(
        "Bitbucket extension: no credentials found. Set ATLASSIAN_USER_EMAIL + ATLASSIAN_API_TOKEN or add .mcp.json",
        "warning",
      );
    }
  });
}
