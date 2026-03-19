# copilot-chat-to-html

Export your GitHub Copilot Chat history from VS Code into a single, self-contained HTML file with a searchable sidebar and dark theme.

## Usage

```bash
pnpx tsx src/index.ts [storageRoot] [outputFile]
```

- **storageRoot** — Path to VS Code's `workspaceStorage` directory. Auto-detected on Windows (`Code - Insiders` then `Code` if present).
- **outputFile** — Output HTML path (default: `copilot-chat-history.html`).

### Example

```bash
# Auto-detect storage path, write to default output
pnpx tsx src/index.ts

# Specify both
pnpx tsx src/index.ts "%APPDATA%/Code/User/workspaceStorage" export.html
```

## Install

```bash
pnpm install
```

## How It Works

1. Scans VS Code's `workspaceStorage` for Copilot Chat session files (`.json` and `.jsonl`).
2. Parses user messages, assistant responses, tool calls, and thinking blocks.
3. Renders everything into a single HTML file with Markdown support (via [marked](https://github.com/markedjs/marked)), grouped by workspace.
