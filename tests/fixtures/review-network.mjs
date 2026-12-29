import dns from "node:dns/promises";
import { EventEmitter } from "node:events";
import http from "node:http";
import https from "node:https";
import { Readable } from "node:stream";
import { mock } from "node:test";

// The CLI runs in a child process. Keep the real checker but never contact a listed app.
mock.method(dns, "lookup", async () => [{ address: "1.1.1.1", family: 4 }]);
for (const client of [http, https]) {
  mock.method(client, "get", (url, options, respond) => {
    respond(
      Object.assign(Readable.from([Buffer.from("<html></html>")]), {
        statusCode: url.href === "https://example.test/app" ? 200 : 404,
        headers: { "content-type": "text/html" },
      }),
    );
    return new EventEmitter();
  });
}
