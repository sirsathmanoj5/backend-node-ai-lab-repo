const express = require('express');
const reservationsRouter = require('./routes/reservationsRouter');
const adminRouter = require('./routes/adminRouter');
const capacityRouter = require('./routes/capacityRouter');
const { createMcpTransport } = require('./agent/mcpTools');
const agentA2ARouter = require('./agent/a2aRouter');
const { errorHandler } = require('./errors');

const app = express();
app.use(express.json());

app.get('/health', (req, res) => {
  res.json({ status: 'UP' });
});

app.use('/api/reservations', reservationsRouter);
app.use('/api/admin', adminRouter);
app.use('/api/properties', capacityRouter);

// Streamable HTTP: POST for JSON-RPC, GET for the optional server→client
// SSE stream, DELETE to end a session. Cursor (and the MCP spec) treat a
// missing GET route as a dead session — Express's default 404 — so all
// three methods must hit the transport. Stateless mode still uses a fresh
// transport per request.
async function handleMcp(req, res, next) {
  try {
    const transport = await createMcpTransport();
    res.on('close', () => {
      transport.close().catch(() => {});
    });
    const parsedBody = req.method === 'POST' ? req.body : undefined;
    await transport.handleRequest(req, res, parsedBody);
  } catch (err) {
    if (!res.headersSent) {
      next(err);
    }
  }
}

app.post('/mcp', handleMcp);
app.get('/mcp', handleMcp);
app.delete('/mcp', handleMcp);

app.use(agentA2ARouter);

app.use(errorHandler);

module.exports = app;
