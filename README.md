# pi-bitbucket

Bitbucket REST API tools for [Pi coding agent](https://github.com/badlogic/pi-mono). Gives Pi's LLM the ability to read and write to Bitbucket — PRs, repos, comments, pipelines, and any other Bitbucket API endpoint.

## Tools

| Tool | Description |
|------|-------------|
| `bb_get` | GET any Bitbucket REST endpoint |
| `bb_post` | POST (create PRs, comments, etc.) |
| `bb_put` | PUT (update resources) |
| `bb_patch` | PATCH (partial updates) |
| `bb_delete` | DELETE (remove resources) |

All tools support:
- **`path`** — Bitbucket API path, e.g. `/repositories/{workspace}/{repo}/pullrequests`
- **`body`** — Request body as JSON string (POST/PUT/PATCH)
- **`query_params`** — Query parameters as JSON string, e.g. `{"pagelen":"25"}`
- **`jq`** — JMESPath expression to filter/transform the response

## Install

### From GitHub

```bash
pi install https://github.com/shivangraina/pi-bitbucket
```

### Project-local (shared with team)

```bash
pi install -l https://github.com/shivangraina/pi-bitbucket
```

### Try without installing

```bash
pi -e https://github.com/shivangraina/pi-bitbucket
```

## Setup

The extension needs your Atlassian credentials. Pick **one** of these methods:

### Option 1: Environment variables (recommended)

Export these before running Pi:

```bash
export ATLASSIAN_USER_EMAIL="you@example.com"
export ATLASSIAN_API_TOKEN="your-api-token"
```

You can add them to your shell profile (`~/.zshrc`, `~/.bashrc`) or use a tool like [direnv](https://direnv.net/).

### Option 2: `.mcp.json` (Claude Code compatible)

If you already use Claude Code or Windsurf with Bitbucket MCP, the extension reads credentials from your existing `.mcp.json` in the project root:

```json
{
  "mcpServers": {
    "bitbucket": {
      "command": "npx",
      "args": ["-y", "@aashari/mcp-server-atlassian-bitbucket"],
      "env": {
        "ATLASSIAN_USER_EMAIL": "you@example.com",
        "ATLASSIAN_API_TOKEN": "your-api-token"
      }
    }
  }
}
```

### Getting an API token

1. Go to [Atlassian API tokens](https://id.atlassian.com/manage-profile/security/api-tokens)
2. Click **Create API token**
3. Give it a label (e.g. "Pi Agent") and copy the token

## Usage examples

Once installed, the LLM can use the tools automatically. You can also ask it directly:

```
> List my open PRs on ohanainc/myrepo

> Create a PR from branch feature/foo to main with title "Add foo feature"

> What comments are on PR #42?

> Approve PR #279
```

### Manual tool usage

```
> Use bb_get to fetch /repositories/ohanainc/myrepo/pullrequests with jq "values[].{id:id, title:title}"
```

## How it works

Under the hood, the extension calls the [`@aashari/mcp-server-atlassian-bitbucket`](https://www.npmjs.com/package/@aashari/mcp-server-atlassian-bitbucket) CLI via `npx`. This is auto-installed on first use — no manual setup needed.

Large API responses are automatically truncated to stay within Pi's context limits (50KB / 2000 lines).

## Development

Clone and test locally:

```bash
git clone https://github.com/shivangraina/pi-bitbucket
cd pi-bitbucket

# Test with Pi
pi -e ./extensions/bitbucket.ts
```

## License

MIT
