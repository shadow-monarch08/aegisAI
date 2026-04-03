class SSEManager {
  constructor() {
    this.clients = new Map(); // Map of clientId -> res
    
    // Heartbeat to keep connections alive
    setInterval(() => {
      this.broadcast('heartbeat', { time: new Date().toISOString() });
    }, 30000);
  }

  addClient(req, res) {
    const clientId = Date.now().toString() + Math.random().toString(36).substring(7);
    
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive'
    });
    
    // Send initial connection success event
    res.write(`event: connected\ndata: ${JSON.stringify({ clientId })}\n\n`);

    this.clients.set(clientId, res);
    console.log(`SSE Client connected: ${clientId}. Total clients: ${this.clients.size}`);

    req.on('close', () => {
      this.clients.delete(clientId);
      console.log(`SSE Client disconnected: ${clientId}. Total clients: ${this.clients.size}`);
    });

    return clientId;
  }

  broadcast(event, data) {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const [clientId, res] of this.clients.entries()) {
      try {
        res.write(payload);
      } catch (err) {
        console.error(`Error sending to client ${clientId}:`, err);
        this.clients.delete(clientId);
      }
    }
  }

  sendToClient(clientId, event, data) {
    const res = this.clients.get(clientId);
    if (res) {
      const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
      try {
        res.write(payload);
      } catch (err) {
        console.error(`Error sending specifically to client ${clientId}:`, err);
        this.clients.delete(clientId);
      }
    }
  }
}

const sseManager = new SSEManager();
module.exports = sseManager;
