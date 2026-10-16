import http from "node:http";

export function createLocalTestGateway() {
  const capturedEmails = [];

  // 1. Gateway Supabase on 54321
  const gateway = http.createServer((req, res) => {
    const origin = req.headers.origin || "*";
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", req.headers["access-control-request-headers"] || "*");
    if (req.method === "OPTIONS") {
      res.writeHead(200);
      res.end();
      return;
    }

    let targetPort;
    let targetPath = req.url;

    if (req.url.startsWith("/auth/v1")) {
      targetPort = 9999;
      targetPath = req.url.replace("/auth/v1", "") || "/";
    } else if (req.url.startsWith("/rest/v1")) {
      targetPort = 3001;
      targetPath = req.url.replace("/rest/v1", "") || "/";
    } else {
      res.writeHead(404);
      res.end("Not Found");
      return;
    }

    const headers = { ...req.headers, host: `127.0.0.1:${targetPort}`, connection: "close" };

    const proxyReq = http.request(
      {
        hostname: "127.0.0.1",
        port: targetPort,
        path: targetPath,
        method: req.method,
        headers,
      },
      (proxyRes) => {
        const outHeaders = { ...proxyRes.headers };
        outHeaders["access-control-allow-origin"] = origin;
        outHeaders["access-control-allow-credentials"] = "true";
        outHeaders["access-control-allow-methods"] = "GET, POST, PUT, PATCH, DELETE, OPTIONS";
        outHeaders["access-control-allow-headers"] = req.headers["access-control-request-headers"] || "*";
        res.writeHead(proxyRes.statusCode, outHeaders);
        proxyRes.pipe(res);
      }
    );

    proxyReq.on("error", (err) => {
      res.writeHead(502);
      res.end(err.message);
    });

    req.pipe(proxyReq);
  });

  // 2. Email catcher on 9998
  const emailCatcher = http.createServer(async (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "*");
    if (req.method === "OPTIONS") {
      res.writeHead(200);
      res.end();
      return;
    }

    if (req.method === "GET" && req.url === "/emails") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(capturedEmails));
      return;
    }

    if (req.method === "DELETE" && req.url === "/emails") {
      capturedEmails.length = 0;
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    if (req.method === "POST") {
      let body = "";
      for await (const chunk of req) {
        body += chunk;
      }
      try {
        const parsed = JSON.parse(body);
        const emailRecord = {
          id: `msg_local_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
          receivedAt: new Date().toISOString(),
          ...parsed,
        };
        capturedEmails.push(emailRecord);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ id: emailRecord.id }));
      } catch (err) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: err.message }));
      }
      return;
    }

    res.writeHead(404);
    res.end();
  });

  return {
    gateway,
    emailCatcher,
    capturedEmails,
    async start() {
      await new Promise((resolve) => gateway.listen(54321, "127.0.0.1", resolve));
      await new Promise((resolve) => emailCatcher.listen(9998, "127.0.0.1", resolve));
    },
    async close() {
      try {
        gateway.closeAllConnections?.();
      } catch {}
      try {
        emailCatcher.closeAllConnections?.();
      } catch {}
      await Promise.all([
        new Promise((resolve) => gateway.close(resolve)),
        new Promise((resolve) => emailCatcher.close(resolve)),
      ]);
    },
  };
}
