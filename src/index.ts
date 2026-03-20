import * as fs from "node:fs";
import * as path from "node:path";
import { marked } from "marked";
import markedShiki, { SUPPORTED_LANGS } from "./shiki.js";
import { createHighlighter } from 'shiki'
import {
    transformerNotationDiff,
    transformerNotationHighlight,
    transformerNotationWordHighlight,
    transformerNotationFocus,
    transformerNotationErrorLevel,
    transformerMetaHighlight,
    transformerMetaWordHighlight
} from '@shikijs/transformers'

const highlighter = await createHighlighter({
    // In this case, we include the "js" language specifier to ensure that
    // Shiki applies the appropriate syntax highlighting for Markdown code
    // blocks.
    langs: SUPPORTED_LANGS,
    themes: ['github-dark-dimmed']
});

marked
    .use({
        walkTokens(token) {
            if (token.type === "link" && !token.text && token.href?.startsWith("file:///")) {
                const filePath = decodeURIComponent(token.href.replace("file:///", "")).replace(/\//g, "\\");
                token.text = filePath;
                token.tokens = [{ type: "text", raw: filePath, text: filePath }];
            }
        },
    })
    .use(
        markedShiki({
            highlight(code, lang, props) {
                return highlighter.codeToHtml(code, {
                    lang,
                    theme: 'github-dark-dimmed',
                    meta: { __raw: props.join(' ') }, // required by `transformerMeta*`
                    transformers: [
                        transformerNotationDiff({
                            matchAlgorithm: 'v3'
                        }),
                        transformerNotationHighlight({
                            matchAlgorithm: 'v3'
                        }),
                        transformerNotationWordHighlight({
                            matchAlgorithm: 'v3'
                        }),
                        transformerNotationFocus({
                            matchAlgorithm: 'v3'
                        }),
                        transformerNotationErrorLevel({
                            matchAlgorithm: 'v3'
                        }),
                        transformerMetaHighlight(),
                        transformerMetaWordHighlight()
                    ]
                })
            }
        })
    );

// ── Types ──────────────────────────────────────────────────────────────

interface VSCodeUri {
    $mid?: number;
    fsPath?: string;
    path?: string;
    scheme?: string;
    authority?: string;
    external?: string;
    query?: string;
}

interface MessagePart {
    text?: string;
    kind?: string;
    id?: string;
    data?: VSCodeUri;
    isFile?: boolean;
    isDirectory?: boolean;
    agent?: { id: string; name: string; fullName?: string };
    range?: { start: number; endExclusive: number };
}

interface Message {
    text: string;
    parts?: MessagePart[];
}

interface ResponsePart {
    kind?: string;
    value?: string;
    // inline reference
    inlineReference?: VSCodeUri;
    name?: string;
    // tool invocation
    invocationMessage?: { value: string };
    toolId?: string;
    toolCallId?: string;
    isConfirmed?: boolean;
    isComplete?: boolean;
    // thinking
    id?: string;
    generatedTitle?: string;
    metadata?: { vscodeReasoningDone?: boolean };
    // confirmation
    title?: string;
    message?: { value: string };
    // text content
    supportThemeIcons?: boolean;
    supportHtml?: boolean;
    baseUri?: VSCodeUri;
    // progress
    content?: string;
    // tool result
    result?: unknown;
}

interface AgentInfo {
    id: string;
    name: string;
    fullName?: string;
    description?: string;
}

interface ChatRequest {
    requestId: string;
    timestamp?: number;
    message: Message;
    response?: ResponsePart[];
    agent?: AgentInfo;
    modelId?: string;
    result?: {
        timings?: { firstProgress?: number; totalElapsed?: number };
        metadata?: { details?: string; codeBlocks?: Array<{ code: string; language: string }> };
    };
    isCanceled?: boolean;
    followups?: Array<{ message?: string; tooltip?: string }>;
    contentReferences?: Array<{ kind: string; reference?: VSCodeUri }>;
    variableData?: {
        variables?: Array<{
            kind: string;
            id?: string;
            name?: string;
            value?: VSCodeUri | string;
            modelDescription?: string;
        }>;
    };
    modelState?: { value: number; completedAt?: number };
    responseMarkdownInfo?: Array<{ suggestionId?: string }>;
    codeCitations?: unknown[];
    timeSpentWaiting?: number;
    responseId?: string;
}

interface SessionData {
    version: number;
    sessionId: string;
    creationDate: number;
    lastMessageDate?: number;
    requesterUsername?: string;
    requesterAvatarIconUri?: VSCodeUri;
    responderUsername?: string;
    responderAvatarIconUri?: VSCodeUri & { id?: string };
    initialLocation?: string;
    requests: ChatRequest[];
    customTitle?: string;
    isImported?: boolean;
    hasPendingEdits?: boolean;
    inputState?: unknown;
}

interface WorkspaceInfo {
    folder?: string;
    workspace?: string;
}

interface ParsedSession {
    session: SessionData;
    workspaceName: string;
    workspaceFolder: string;
    workspaceId: string;
    filePath: string;
}

// ── JSONL Parsing ──────────────────────────────────────────────────────

function setNestedValue(obj: Record<string, unknown>, keys: string[], value: unknown): void {
    let current: Record<string, unknown> = obj;
    for (let i = 0; i < keys.length - 1; i++) {
        if (!(keys[i] in current) || typeof current[keys[i]] !== "object" || current[keys[i]] === null) {
            current[keys[i]] = {};
        }
        current = current[keys[i]] as Record<string, unknown>;
    }
    current[keys[keys.length - 1]] = value;
}

function appendNested(obj: Record<string, unknown>, keys: string[], values: unknown[]): void {
    let current: Record<string, unknown> = obj;
    for (let i = 0; i < keys.length - 1; i++) {
        if (!(keys[i] in current) || typeof current[keys[i]] !== "object" || current[keys[i]] === null) {
            current[keys[i]] = {};
        }
        current = current[keys[i]] as Record<string, unknown>;
    }
    const lastKey = keys[keys.length - 1];
    if (!Array.isArray(current[lastKey])) {
        current[lastKey] = [];
    }
    (current[lastKey] as unknown[]).push(...values);
}

function parseJsonlSession(content: string): SessionData | null {
    const lines = content.split("\n").filter((l) => l.trim());
    if (lines.length === 0) return null;

    let session: Record<string, unknown> | null = null;

    for (const line of lines) {
        let parsed: { kind: number; k?: string[]; v: unknown };
        try {
            parsed = JSON.parse(line);
        } catch {
            continue;
        }

        if (parsed.kind === 0) {
            // Initial state
            session = parsed.v as Record<string, unknown>;
        } else if (parsed.kind === 1 && session && parsed.k) {
            // Set value at key path
            setNestedValue(session, parsed.k, parsed.v);
        } else if (parsed.kind === 2 && session && parsed.k) {
            // Append to array at key path
            appendNested(session, parsed.k, parsed.v as unknown[]);
        }
    }

    return session as unknown as SessionData;
}

// ── Discovery ──────────────────────────────────────────────────────────

function discoverSessions(storageRoot: string): ParsedSession[] {
    const results: ParsedSession[] = [];
    const workspaceDirs = fs.readdirSync(storageRoot, { withFileTypes: true }).filter((d) => d.isDirectory());

    for (const wsDir of workspaceDirs) {
        const wsPath = path.join(storageRoot, wsDir.name);
        const chatSessionsDir = path.join(wsPath, "chatSessions");
        const workspaceJsonPath = path.join(wsPath, "workspace.json");

        if (!fs.existsSync(chatSessionsDir)) continue;

        // Read workspace info
        let workspaceInfo: WorkspaceInfo = {};
        if (fs.existsSync(workspaceJsonPath)) {
            try {
                workspaceInfo = JSON.parse(fs.readFileSync(workspaceJsonPath, "utf-8"));
            } catch {
                // ignore
            }
        }

        const folderUri = workspaceInfo.folder || workspaceInfo.workspace || "";
        let workspaceName = "Unknown Workspace";
        let workspaceFolder = folderUri;
        try {
            const decoded = decodeURIComponent(folderUri);
            const parts = decoded.replace(/\/$/, "").split("/");
            workspaceName = parts[parts.length - 1] || decoded;
            workspaceFolder = decoded.replace(/^file:\/\/\//, "");
        } catch {
            // ignore
        }

        // Read chat session files
        const sessionFiles = fs.readdirSync(chatSessionsDir).filter((f) => f.endsWith(".json") || f.endsWith(".jsonl"));

        for (const sessionFile of sessionFiles) {
            const filePath = path.join(chatSessionsDir, sessionFile);
            try {
                const content = fs.readFileSync(filePath, "utf-8");
                let session: SessionData | null = null;

                if (sessionFile.endsWith(".jsonl")) {
                    session = parseJsonlSession(content);
                } else {
                    session = JSON.parse(content);
                }

                if (session?.requests && session.requests.length > 0) {
                    results.push({
                        session,
                        workspaceName,
                        workspaceFolder,
                        workspaceId: wsDir.name,
                        filePath,
                    });
                }
            } catch {
                // Skip malformed files
            }
        }
    }

    return results;
}

// ── HTML Rendering ─────────────────────────────────────────────────────

function escapeHtml(text: string): string {
    return text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

function formatTimestamp(ts: number): string {
    if (!ts || ts <= 0) return "";
    const d = new Date(ts);
    return d.toLocaleString("en-US", {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
    });
}

function getUriDisplayName(uri: VSCodeUri): string {
    if (uri.fsPath) {
        return path.basename(uri.fsPath);
    }
    if (uri.path) {
        const parts = uri.path.split("/");
        return parts[parts.length - 1] || uri.path;
    }
    return "file";
}

async function renderResponseParts(parts: ResponsePart[]): Promise<string> {
    let markdown = "";
    const thinkingBlocks: string[] = [];

    for (const part of parts) {
        if (!part) continue;

        // Skip empty/metadata parts
        if (part.kind === "mcpServersStarting") continue;
        if (part.kind === "thinking" && part.metadata?.vscodeReasoningDone) continue;

        if (part.kind === "thinking" && part.value) {
            thinkingBlocks.push(part.value);
            continue;
        }

        if (part.kind === "inlineReference") {
            const name = part.name || getUriDisplayName(part.inlineReference || {});
            markdown += `\`${escapeHtml(name)}\``;
            continue;
        }

        if (part.kind === "toolInvocationSerialized") {
            const toolName = part.toolId || "tool";
            const msg = part.invocationMessage?.value || "";
            markdown += `\n\n<div class="tool-call"><span class="tool-icon">⚙</span> <strong>${escapeHtml(toolName)}</strong>`;
            if (msg) markdown += `<br><span class="tool-msg">${await marked(escapeHtml(msg), { async: true })}</span>`;
            markdown += '</div>\n\n';
            continue;
        }

        if (part.kind === "confirmation") {
            markdown += `\n\n<div class="confirmation"><strong>${escapeHtml(part.title || "Confirmation")}</strong></div>\n\n`;
            continue;
        }

        if (part.kind === "progressMessage" || part.kind === "progress") {
            const content = part.content || part.value || "";
            if (content) markdown += `\n\n<div class="progress-msg">⏳ ${escapeHtml(content)}</div>\n\n`;
            continue;
        }

        if (part.kind === "toolResult") {
            continue; // usually just metadata
        }

        // Plain text/markdown content
        if (part.value !== undefined) {
            markdown += part.value;
        }
    }

    let html = "";

    // Render thinking blocks as collapsible
    if (thinkingBlocks.length > 0) {
        const thinkingText = thinkingBlocks.join("\n\n");
        html += `<details class="thinking"><summary>💭 Thinking…</summary><div class="thinking-content">${await marked(thinkingText, { async: true })}</div></details>`;
    }

    // Render main response markdown
    if (markdown.trim()) {
        html += await marked(markdown, { async: true });
    }

    return html;
}

async function renderMessage(request: ChatRequest): Promise<string> {
    const userText = request.message?.text || "";
    const timestamp = request.timestamp || request.timeSpentWaiting || 0;
    const modelId = request.modelId || request.result?.metadata?.details || "";
    const agentName = request.agent?.fullName || request.agent?.name || "";

    let html = "";

    // User message
    html += `<div class="message user-message">`;
    html += `<div class="message-header">`;
    html += `<div class="avatar user-avatar"><svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M8 1a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM2 13c0-3 2.5-5 6-5s6 2 6 5v1H2v-1z"/></svg></div>`;
    html += `<span class="username">You</span>`;
    if (timestamp) html += `<span class="timestamp">${formatTimestamp(timestamp)}</span>`;
    html += `</div>`;
    html += `<div class="message-body">${await marked(userText, { async: true })}</div>`;
    html += `</div>`;

    // Assistant response
    if (request.response && request.response.length > 0) {
        html += `<div class="message assistant-message">`;
        html += `<div class="message-header">`;
        html += `<div class="avatar assistant-avatar"><svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M8 1.5c-3.6 0-6.5 2.9-6.5 6.5S4.4 14.5 8 14.5s6.5-2.9 6.5-6.5S11.6 1.5 8 1.5zM6.2 5.8c.5 0 .8.4.8.8s-.3.8-.8.8-.8-.4-.8-.8.4-.8.8-.8zm3.6 0c.5 0 .8.4.8.8s-.3.8-.8.8-.8-.4-.8-.8.4-.8.8-.8zM4.5 10s1 2 3.5 2 3.5-2 3.5-2H4.5z"/></svg></div>`;
        html += `<span class="username">Copilot</span>`;
        if (agentName && agentName !== "GitHub Copilot" && agentName !== "GitHubCopilot") {
            html += `<span class="agent-badge">${escapeHtml(agentName)}</span>`;
        }
        if (modelId) html += `<span class="model-badge">${escapeHtml(modelId)}</span>`;
        html += `</div>`;
        html += `<div class="message-body">${await renderResponseParts(request.response)}</div>`;
        html += `</div>`;
    }

    return html;
}

function getSessionTitle(session: SessionData): string {
    if (session.customTitle) return session.customTitle;
    if (session.requests.length > 0 && session.requests[0].message?.text) {
        const text = session.requests[0].message.text;
        return text.length > 80 ? text.substring(0, 80) + "…" : text;
    }
    return `Session ${session.sessionId.substring(0, 8)}`;
}

async function generateHtml(sessions: ParsedSession[]): Promise<string> {
    // Group by workspace
    const byWorkspace = new Map<string, ParsedSession[]>();
    for (const s of sessions) {
        const key = s.workspaceId;
        if (!byWorkspace.has(key)) byWorkspace.set(key, []);
        byWorkspace.get(key)!.push(s);
    }

    // Sort workspaces by most recent session
    const sortedWorkspaces = [...byWorkspace.entries()].sort((a, b) => {
        const latestA = Math.max(...a[1].map((s) => s.session.creationDate || 0));
        const latestB = Math.max(...b[1].map((s) => s.session.creationDate || 0));
        return latestB - latestA;
    });

    let sessionsHtml = "";
    let tocHtml = "";
    let sessionIndex = 0;

    for (const [, wsSessions] of sortedWorkspaces) {
        // Sort sessions within workspace by creation date descending
        wsSessions.sort((a, b) => (b.session.creationDate || 0) - (a.session.creationDate || 0));
        const wsName = wsSessions[0].workspaceName;
        const wsFolder = wsSessions[0].workspaceFolder;

        tocHtml += `<div class="toc-workspace">`;
        tocHtml += `<div class="toc-workspace-name" title="${escapeHtml(wsFolder)}">${escapeHtml(wsName)}</div>`;
        tocHtml += `<div class="toc-workspace-path">${escapeHtml(wsFolder)}</div>`;

        for (const ps of wsSessions) {
            const title = getSessionTitle(ps.session);
            const anchorId = `session-${sessionIndex}`;
            const msgCount = ps.session.requests.length;
            const dateStr = formatTimestamp(ps.session.creationDate);

            tocHtml += `<a class="toc-session" href="#${anchorId}">`;
            tocHtml += `<span class="toc-session-title">${escapeHtml(title)}</span>`;
            tocHtml += `<span class="toc-session-meta">${msgCount} msg${msgCount !== 1 ? "s" : ""} · ${dateStr}</span>`;
            tocHtml += `</a>`;

            sessionsHtml += `<div class="session" id="${anchorId}">`;
            sessionsHtml += `<div class="session-header">`;
            sessionsHtml += `<h2 class="session-title">${escapeHtml(title)}</h2>`;
            sessionsHtml += `<div class="session-meta">`;
            sessionsHtml += `<span class="workspace-badge" title="${escapeHtml(wsFolder)}">📁 ${escapeHtml(wsName)}</span>`;
            if (dateStr) sessionsHtml += `<span class="date-badge">📅 ${dateStr}</span>`;
            sessionsHtml += `<span class="count-badge">💬 ${msgCount} message${msgCount !== 1 ? "s" : ""}</span>`;
            sessionsHtml += `</div></div>`;

            for (const request of ps.session.requests) {
                sessionsHtml += await renderMessage(request);
            }

            sessionsHtml += `</div>`;
            sessionIndex++;
        }

        tocHtml += `</div>`;
    }

    const totalSessions = sessions.length;
    const totalMessages = sessions.reduce((sum, s) => sum + s.session.requests.length, 0);

    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Copilot Chat History</title>
<style>
  :root {
    --bg: #1e1e1e;
    --bg-sidebar: #252526;
    --bg-input: #3c3c3c;
    --bg-hover: #2a2d2e;
    --bg-message-user: #1e1e1e;
    --bg-message-assistant: #1e1e1e;
    --bg-code: #1e1e1e;
    --bg-inline-code: #363636;
    --bg-thinking: #2d2d30;
    --border: #3e3e42;
    --border-light: #2d2d30;
    --text: #cccccc;
    --text-dim: #858585;
    --text-bright: #e8e8e8;
    --accent: #0078d4;
    --accent-dim: #264f78;
    --link: #3794ff;
    --user-color: #4fc1ff;
    --assistant-color: #c586c0;
    --tool-bg: #2d2d30;
    --tool-border: #404040;
    --badge-bg: #363636;
    --scrollbar-bg: #1e1e1e;
    --scrollbar-thumb: #424242;
    --selection: #264f78;
    --font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, sans-serif;
    --font-mono: 'Cascadia Code', 'Fira Code', Consolas, 'Courier New', monospace;
  }

  * { margin: 0; padding: 0; box-sizing: border-box; }

  html, body {
    height: 100%;
    overflow: hidden;
    background: var(--bg);
    color: var(--text);
    font-family: var(--font-family);
    font-size: 13px;
    line-height: 1.5;
  }

  ::selection {
    background: var(--selection);
  }

  ::-webkit-scrollbar {
    width: 10px;
    height: 10px;
  }
  ::-webkit-scrollbar-track {
    background: var(--scrollbar-bg);
  }
  ::-webkit-scrollbar-thumb {
    background: var(--scrollbar-thumb);
    border-radius: 0;
  }
  ::-webkit-scrollbar-thumb:hover {
    background: #555;
  }

  .layout {
    display: flex;
    height: 100%;
  }

  /* ── Sidebar ── */
  .sidebar {
    width: 300px;
    min-width: 240px;
    max-width: 450px;
    background: var(--bg-sidebar);
    border-right: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    resize: horizontal;
  }

  .sidebar-header {
    padding: 12px 16px;
    border-bottom: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .sidebar-title {
    font-size: 11px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.8px;
    color: var(--text-dim);
  }

  .sidebar-stats {
    display: flex;
    gap: 12px;
    font-size: 11px;
    color: var(--text-dim);
  }

  .search-box {
    width: 100%;
    padding: 4px 8px;
    background: var(--bg-input);
    border: 1px solid var(--border);
    border-radius: 2px;
    color: var(--text);
    font-family: var(--font-family);
    font-size: 12px;
    outline: none;
  }
  .search-box:focus {
    border-color: var(--accent);
  }
  .search-box::placeholder {
    color: var(--text-dim);
  }

  .toc {
    flex: 1;
    overflow-y: auto;
    padding: 4px 0;
  }

  .toc-workspace {
    margin-bottom: 4px;
  }

  .toc-workspace-name {
    padding: 6px 16px 2px;
    font-size: 11px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    color: var(--text-dim);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .toc-workspace-path {
    padding: 0 16px 4px;
    font-size: 10px;
    color: var(--text-dim);
    opacity: 0.6;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .toc-session {
    display: block;
    padding: 6px 16px 6px 24px;
    text-decoration: none;
    color: var(--text);
    border-left: 2px solid transparent;
    transition: background 0.1s;
  }
  .toc-session:hover {
    background: var(--bg-hover);
  }
  .toc-session.active {
    background: var(--bg-hover);
    border-left-color: var(--accent);
  }

  .toc-session-title {
    display: block;
    font-size: 12px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--text-bright);
  }

  .toc-session-meta {
    display: block;
    font-size: 10px;
    color: var(--text-dim);
    margin-top: 2px;
  }

  /* ── Main Content ── */
  .main {
    flex: 1;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .main-header {
    padding: 8px 20px;
    background: var(--bg-sidebar);
    border-bottom: 1px solid var(--border);
    font-size: 12px;
    color: var(--text-dim);
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 36px;
  }

  .main-header .copilot-icon {
    display: inline-flex;
    color: var(--assistant-color);
  }

  .content {
    flex: 1;
    overflow-y: auto;
    padding: 0 0 40px;
  }

  /* ── Session ── */
  .session {
    border-bottom: 1px solid var(--border);
    padding-bottom: 20px;
  }

  .session-header {
    padding: 16px 24px 8px;
    position: sticky;
    top: 0;
    background: var(--bg);
    z-index: 10;
    border-bottom: 1px solid var(--border-light);
  }

  .session-title {
    font-size: 14px;
    font-weight: 600;
    color: var(--text-bright);
    margin-bottom: 4px;
    line-height: 1.3;
  }

  .session-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    font-size: 11px;
  }

  .workspace-badge, .date-badge, .count-badge {
    background: var(--badge-bg);
    padding: 1px 6px;
    border-radius: 3px;
    color: var(--text-dim);
  }

  /* ── Messages ── */
  .message {
    padding: 12px 24px;
    border-bottom: 1px solid var(--border-light);
  }
  .message:last-child {
    border-bottom: none;
  }

  .message-header {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 8px;
  }

  .avatar {
    width: 24px;
    height: 24px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }
  .user-avatar {
    background: var(--accent-dim);
    color: var(--user-color);
  }
  .assistant-avatar {
    background: #3d2d47;
    color: var(--assistant-color);
  }

  .username {
    font-weight: 600;
    font-size: 13px;
    color: var(--text-bright);
  }

  .timestamp {
    font-size: 11px;
    color: var(--text-dim);
    margin-left: auto;
  }

  .agent-badge, .model-badge {
    font-size: 10px;
    background: var(--badge-bg);
    padding: 1px 6px;
    border-radius: 3px;
    color: var(--text-dim);
  }

  .model-badge {
    font-family: var(--font-mono);
  }

  /* ── Message Body (Markdown) ── */
  .message-body {
    padding-left: 32px;
    color: var(--text);
    word-wrap: break-word;
    overflow-wrap: break-word;
  }

  .message-body p {
    margin: 0 0 8px;
  }
  .message-body p:last-child {
    margin-bottom: 0;
  }

  .message-body h1, .message-body h2, .message-body h3,
  .message-body h4, .message-body h5, .message-body h6 {
    color: var(--text-bright);
    margin: 16px 0 8px;
    font-weight: 600;
  }
  .message-body h1 { font-size: 18px; }
  .message-body h2 { font-size: 16px; }
  .message-body h3 { font-size: 14px; }

  .message-body a {
    color: var(--link);
    text-decoration: none;
  }
  .message-body a:hover {
    text-decoration: underline;
  }

  .message-body code {
    font-family: var(--font-mono);
    font-size: 12px;
    background: var(--bg-inline-code);
    padding: 1px 4px;
    border-radius: 3px;
    color: #d7ba7d;
  }

  .message-body pre {
    background: var(--bg-code);
    border: 1px solid var(--border);
    border-radius: 4px;
    padding: 12px;
    margin: 8px 0;
    overflow-x: auto;
    position: relative;
  }

  .message-body pre code {
    background: transparent;
    padding: 0;
    border-radius: 0;
    font-size: 12px;
    line-height: 1.5;
    color: var(--text);
  }

  .message-body blockquote {
    border-left: 3px solid var(--accent);
    padding-left: 12px;
    margin: 8px 0;
    color: var(--text-dim);
  }

  .message-body ul, .message-body ol {
    padding-left: 20px;
    margin: 4px 0 8px;
  }

  .message-body li {
    margin: 2px 0;
  }

  .message-body table {
    border-collapse: collapse;
    width: 100%;
    margin: 8px 0;
  }
  .message-body th, .message-body td {
    border: 1px solid var(--border);
    padding: 6px 10px;
    text-align: left;
  }
  .message-body th {
    background: var(--bg-sidebar);
    font-weight: 600;
  }

  .message-body img {
    max-width: 100%;
    border-radius: 4px;
  }

  .message-body hr {
    border: none;
    border-top: 1px solid var(--border);
    margin: 12px 0;
  }

  /* ── Tool Calls ── */
  .tool-call {
    background: var(--tool-bg);
    border: 1px solid var(--tool-border);
    border-radius: 4px;
    padding: 8px 12px;
    margin: 8px 0;
    font-size: 12px;
  }
  .tool-icon {
    color: var(--accent);
  }
  .tool-msg {
    color: var(--text-dim);
    font-size: 11px;
  }

  /* ── Thinking ── */
  .thinking {
    margin: 8px 0;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--bg-thinking);
  }
  .thinking summary {
    padding: 6px 12px;
    cursor: pointer;
    font-size: 12px;
    color: var(--text-dim);
    user-select: none;
  }
  .thinking summary:hover {
    color: var(--text);
  }
  .thinking-content {
    padding: 8px 12px;
    border-top: 1px solid var(--border);
    font-size: 12px;
    color: var(--text-dim);
  }

  /* ── Confirmation ── */
  .confirmation {
    background: var(--tool-bg);
    border: 1px solid var(--accent-dim);
    border-radius: 4px;
    padding: 8px 12px;
    margin: 8px 0;
    font-size: 12px;
    color: var(--accent);
  }

  /* ── Progress ── */
  .progress-msg {
    font-size: 11px;
    color: var(--text-dim);
    padding: 4px 0;
  }

  /* ── Empty State ── */
  .empty-state {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 100%;
    color: var(--text-dim);
    font-size: 14px;
  }

  /* ── Responsive ── */
  @media (max-width: 768px) {
    .sidebar { width: 100%; max-width: 100%; border-right: none; border-bottom: 1px solid var(--border); max-height: 40vh; }
    .layout { flex-direction: column; }
  }
</style>
</head>
<body>
<div class="layout">
  <div class="sidebar">
    <div class="sidebar-header">
      <div class="sidebar-title">Copilot Chat History</div>
      <div class="sidebar-stats">
        <span>${totalSessions} sessions</span>
        <span>${totalMessages} messages</span>
        <span>${sortedWorkspaces.length} workspaces</span>
      </div>
      <input type="text" class="search-box" id="search" placeholder="Filter sessions…" autocomplete="off">
    </div>
    <div class="toc" id="toc">
      ${tocHtml}
    </div>
  </div>
  <div class="main">
    <div class="main-header">
      <span class="copilot-icon">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
          <path d="M8 1.5c-3.6 0-6.5 2.9-6.5 6.5S4.4 14.5 8 14.5s6.5-2.9 6.5-6.5S11.6 1.5 8 1.5zM6.2 5.8c.5 0 .8.4.8.8s-.3.8-.8.8-.8-.4-.8-.8.4-.8.8-.8zm3.6 0c.5 0 .8.4.8.8s-.3.8-.8.8-.8-.4-.8-.8.4-.8.8-.8zM4.5 10s1 2 3.5 2 3.5-2 3.5-2H4.5z"/>
        </svg>
      </span>
      GitHub Copilot Chat — Exported Sessions
    </div>
    <div class="content" id="content">
      ${sessionsHtml || '<div class="empty-state">No chat sessions found.</div>'}
    </div>
  </div>
</div>
<script>
  // Sidebar search filter
  document.getElementById('search').addEventListener('input', function() {
    const q = this.value.toLowerCase();
    document.querySelectorAll('.toc-session').forEach(el => {
      const text = el.textContent.toLowerCase();
      el.style.display = text.includes(q) ? '' : 'none';
    });
    document.querySelectorAll('.toc-workspace').forEach(ws => {
      const visible = ws.querySelectorAll('.toc-session[style=""], .toc-session:not([style])');
      ws.style.display = visible.length > 0 ? '' : 'none';
    });
  });

  // Active session highlighting
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (entry.isIntersecting) {
        const id = entry.target.id;
        document.querySelectorAll('.toc-session').forEach(el => {
          el.classList.toggle('active', el.getAttribute('href') === '#' + id);
        });
      }
    }
  }, { root: document.getElementById('content'), threshold: 0.1 });

  document.querySelectorAll('.session').forEach(el => observer.observe(el));
</script>
</body>
</html>`;
}

// ── Main ───────────────────────────────────────────────────────────────

function findDefaultPath(): string {
    const candidates = [
        path.join(
            process.env.APPDATA || path.join(process.env.HOME || "", "AppData", "Roaming"),
            "Code - Insiders",
            "User",
            "workspaceStorage"
        ),
        path.join(
            process.env.APPDATA || path.join(process.env.HOME || "", "AppData", "Roaming"),
            "Code",
            "User",
            "workspaceStorage"
        ),
    ];
    for (const c of candidates) {
        if (fs.existsSync(c)) {
            return c;
        }
    }
    return candidates[0]; // default to first one if none found
}

async function main() {
    const storageRoot = process.argv[2] || findDefaultPath();

    const outputPath = process.argv[3] || "copilot-chat-history.html";

    if (!fs.existsSync(storageRoot)) {
        console.error(`Storage root not found: ${storageRoot}`);
        console.error("Usage: npx tsx copilot-chat-export.ts [storageRoot] [outputFile]");
        process.exit(1);
    }

    console.log(`Scanning: ${storageRoot}`);
    const sessions = discoverSessions(storageRoot);
    console.log(`Found ${sessions.length} sessions with messages`);

    if (sessions.length === 0) {
        console.log("No sessions with messages found. Nothing to export.");
        process.exit(0);
    }

    const html = await generateHtml(sessions);
    fs.writeFileSync(outputPath, html, "utf-8");
    console.log(`Written to: ${path.resolve(outputPath)}`);
}

await main();