import { describe, it, expect } from "vitest";
import { heuristicToolMatch } from "../src/modules/mcp/mcp.agent-loop.js";

describe("MCP heuristicToolMatch", () => {
  const tools = [
    {
      name: "execute_readonly_sql",
      originalName: "execute_readonly_sql",
      serverName: "Builtin System Tools",
      description: "Executes read-only SQL queries against the analytical database (tables: orders, customers).",
      inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
    },
    {
      name: "google_drive_list_files",
      originalName: "list_files",
      serverName: "Google Drive",
      description: "List or search files and folders from Google Drive.",
      inputSchema: { type: "object", properties: { query: { type: "string" } } },
    },
    {
      name: "echo_message",
      originalName: "echo_message",
      serverName: "Demo Echo MCP",
      description: "Echoes back a provided message with a timestamp.",
      inputSchema: { type: "object", properties: { message: { type: "string" } }, required: ["message"] },
    },
    {
      name: "gmail_search_emails",
      originalName: "search_emails",
      serverName: "Gmail",
      description: "[Gmail] Search emails in the connected Gmail inbox.",
      inputSchema: { type: "object", properties: { query: { type: "string" } } },
    },
    {
      name: "get_server_time",
      originalName: "get_server_time",
      serverName: "Demo Echo MCP",
      description: "Returns the current ISO timestamp from the demo MCP server.",
      inputSchema: { type: "object", properties: {} },
    },
  ];

  it("matches get_server_time instead of execute_readonly_sql when message contains 'from the Demo Echo MCP'", () => {
    const planned = heuristicToolMatch("Returns the current ISO timestamp from the Demo Echo MCP", tools);
    expect(planned).toHaveLength(1);
    expect(planned[0].name).toBe("get_server_time");
  });

  it("matches Google Drive instead of SQL when message says 'select files from Google Drive'", () => {
    const planned = heuristicToolMatch("select the latest files from Google Drive", tools);
    expect(planned).toHaveLength(1);
    expect(planned[0].name).toBe("google_drive_list_files");
  });

  it("returns no tool for conceptual questions like 'explain select from in SQL'", () => {
    const planned = heuristicToolMatch("explain select from in SQL", tools);
    expect(planned).toHaveLength(0);
  });

  it("matches gmail_search_emails when user asks to list the latest email", () => {
    const planned = heuristicToolMatch("list the latest email", tools);
    expect(planned).toHaveLength(1);
    expect(planned[0].name).toBe("gmail_search_emails");
  });

  it("matches execute_readonly_sql for actual SQL queries", () => {
    const planned = heuristicToolMatch("SELECT id, total FROM orders LIMIT 5;", tools);
    expect(planned).toHaveLength(1);
    expect(planned[0].name).toBe("execute_readonly_sql");
  });
});
