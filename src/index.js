// Copyright (c) 2026, Janoš Guljaš <janos@resenje.org>
// All rights reserved.
//
// SPDX-License-Identifier: BSD-3-Clause

// kurs-mcpb is a stdio↔HTTP bridge for the Kurs MCP server.
//
// It reads JSON-RPC messages from stdin (sent by the MCP client, e.g. Claude
// Desktop), forwards each one to the Kurs Streamable HTTP MCP server, and
// writes responses back to stdout.
//
// Configuration:
//   KURS_MCP_URL  URL of the Kurs MCP endpoint
//                 (default: https://kurs.resenje.org/mcp)

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

// PACKAGE_VERSION is replaced at bundle time by esbuild (--define:PACKAGE_VERSION='"x.y.z"').
// The typeof guard prevents a ReferenceError when running the source directly.
const version =
  typeof PACKAGE_VERSION !== "undefined" ? PACKAGE_VERSION : "0.0.0"; // eslint-disable-line no-undef

const defaultURL = "https://kurs.resenje.org/mcp";

async function main() {
  const targetUrl = process.env.KURS_MCP_URL || process.argv[2] || defaultURL;

  const stdio = new StdioServerTransport();

  // The MCP protocol guarantees that "initialize" is always the very first
  // message from the client.  We capture it here so that we can extract
  // clientInfo and include it in the User-Agent header before opening the
  // HTTP connection.
  const initMsg = await new Promise((resolve, reject) => {
    stdio.onmessage = (msg) => {
      if (msg.method === "initialize") {
        resolve(msg);
      }
    };
    stdio.onerror = reject;
    stdio.start().catch(reject);
  });

  // Build a User-Agent that identifies both our version and the connecting
  // client (e.g. "kurs-mcpb/1.2.3 (Claude Desktop/0.10.0)").
  const clientInfo = initMsg.params?.clientInfo ?? {};
  const clientName = clientInfo.name ?? "unknown";
  const clientVersion = clientInfo.version ?? "unknown";
  const userAgent = `kurs-mcpb/${version} (${clientName}/${clientVersion})`;

  console.error(`[Bridge] ${userAgent} → ${targetUrl}`);

  // Create the HTTP transport with the full User-Agent now that we know the
  // client identity.
  const http = new StreamableHTTPClientTransport(new URL(targetUrl), {
    requestInit: {
      headers: { "User-Agent": userAgent },
    },
  });

  // Bridge stdio → HTTP.
  stdio.onmessage = (msg) => {
    http.send(msg).catch((err) => console.error("[Bridge] stdio→http:", err));
  };

  // Bridge HTTP → stdio.
  http.onmessage = (msg) => {
    stdio.send(msg).catch((err) => console.error("[Bridge] http→stdio:", err));
  };

  // Lifecycle: propagate close in both directions.
  stdio.onclose = () => {
    http.close().catch(() => {});
    process.exit(0);
  };
  http.onclose = () => {
    stdio.close().catch(() => {});
    process.exit(0);
  };

  stdio.onerror = (err) => console.error("[Stdio Error]", err);
  http.onerror = (err) => console.error("[HTTP Error]", err);

  try {
    await http.start();
    // Forward the buffered initialize message now that the connection is open.
    await http.send(initMsg);
  } catch (err) {
    console.error("[Bridge] Fatal:", err);
    process.exit(1);
  }
}

main();
