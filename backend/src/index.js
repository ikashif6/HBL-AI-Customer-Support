require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const widget = require('./routes/widget');
const hblRag = require('./services/hblRagService');

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors({ origin: true }));
app.use(express.json());

app.get('/widget.js', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.sendFile(path.join(__dirname, '../../widget/dist/widget.js'));
});

app.get('/logo.png', (req, res) => {
  res.set('Cache-Control', 'public, max-age=86400');
  res.sendFile(path.resolve(__dirname, '../../Logo.png'));
});

app.get('/favicon.png', (req, res) => {
  res.set('Cache-Control', 'public, max-age=86400');
  res.sendFile(path.resolve(__dirname, '../../fAVICON.png'));
});

app.use('/widget/assets', express.static(path.resolve(__dirname, '../../widget/assets')));

app.get('/widget/test', (req, res) => {
  const backendUrl = process.env.BACKEND_URL || `http://localhost:${PORT}`;
  res.set('Content-Type', 'text/html');
  res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>HBL AI Support</title>
  <link href="https://fonts.googleapis.com/css2?family=Sora:wght@400;600;700;800&display=swap" rel="stylesheet" />
  <style>
    body { font-family: 'Sora', sans-serif; margin: 0; min-height: 100vh; background: linear-gradient(135deg,#f0f7f2,#e8f5e9); display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 24px; }
    h1 { color: #00837B; font-size: 1.5rem; font-weight: 700; }
    p { color: #555; max-width: 440px; text-align: center; line-height: 1.55; font-weight: 400; }
  </style>
</head>
<body>
  <h1>HBL AI Customer Support Assistant</h1>
  <p>RAG-based banking assistant. Use the chat bubble to ask about accounts, cards, complaints, and transactions.</p>
  <script>window.HBLConfig = { apiBase: '${backendUrl}/api/widget', mock: false };</script>
  <script src="${backendUrl}/widget.js"></script>
</body>
</html>`);
});

app.get('/api/widget/config', widget.getConfig);
app.post('/api/widget/conversation/start', widget.startConversation);
app.post('/api/widget/message', widget.sendMessage);
app.post('/api/widget/conversation/rate', widget.rateConversation);

app.get('/health', (req, res) => res.json({ status: 'ok', service: 'HBL AI Customer Support' }));

app.get('/', (req, res) => {
  res.json({
    project: 'HBL AI Customer Support Assistant',
    widget: '/widget/test',
    health: '/health',
  });
});

app.listen(PORT, () => {
  const chunks = hblRag.loadChunks();
  console.log(`HBL backend running on http://localhost:${PORT}`);
  console.log(`Knowledge base: ${chunks.length} chunks loaded`);
  console.log(`Demo: http://localhost:${PORT}/widget/test`);
});

module.exports = app;
