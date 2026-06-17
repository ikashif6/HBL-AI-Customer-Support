const { v4: uuidv4 } = require('uuid');
const hblAi = require('../services/hblAiService');
const hblRag = require('../services/hblRagService');

const WIDGET_CONFIG = {
  agentName: 'HBL AI Assistant',
  storeName: 'HBL, Habib Bank Limited',
  widgetColor: '#00837B',
  logoSize: 'large',
  welcomeMessage: "Welcome to HBL Customer Support. I'm here to help with accounts, cards, complaints, and banking services. How can I assist you today?",
  quickReplies: [
    'How do I file a complaint?',
    'My debit card is not working',
    'How do I open a bank account?',
    'I have a transaction issue',
  ],
  showBranding: false,
  isActive: true,
};

const conversations = new Map();

function ok(res, data, message) {
  res.json({ success: true, data, message: message || 'OK' });
}

function fail(res, message, status = 400) {
  res.status(status).json({ success: false, message });
}

function getBackendUrl(req) {
  if (process.env.BACKEND_URL) return process.env.BACKEND_URL.replace(/\/$/, '');
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return `${req.protocol}://${req.get('host')}`;
}

function getConfig(req, res) {
  const backendUrl = getBackendUrl(req);
  ok(res, {
    ...WIDGET_CONFIG,
    logoUrl: `${backendUrl}/logo.png`,
    faviconUrl: `${backendUrl}/favicon.png`,
  });
}

function startConversation(req, res) {
  const id = uuidv4();
  conversations.set(id, { id, messages: [], unresolvedCount: 0, startedAt: new Date() });
  ok(res, {
    conversationId: id,
    welcomeMessage: WIDGET_CONFIG.welcomeMessage,
    isOnline: true,
  }, 'Conversation started', 201);
}

async function sendMessage(req, res) {
  const { conversationId, message } = req.body;
  if (!conversationId || !message?.trim()) return fail(res, 'conversationId and message required');

  const conv = conversations.get(conversationId);
  if (!conv) return fail(res, 'Conversation not found', 404);

  conv.messages.push({ role: 'customer', content: message.trim() });

  try {
    const result = await hblAi.processMessage({
      message: message.trim(),
      history: conv.messages.slice(0, -1),
      unresolvedCount: conv.unresolvedCount,
    });

    conv.messages.push({ role: 'ai', content: result.response });
    if (result.intent === 'other' || result.intent === 'general_question') {
      conv.unresolvedCount += 1;
    } else {
      conv.unresolvedCount = 0;
    }

    ok(res, {
      response: result.response,
      intent: result.intent,
      sources: result.sources || [],
      shouldEscalate: result.shouldEscalate,
      conversationStatus: result.shouldEscalate ? 'escalated' : 'active',
    });
  } catch (err) {
    console.error('Message error:', err.message);
    fail(res, 'Failed to process message', 500);
  }
}

function rateConversation(req, res) {
  const { conversationId, rating } = req.body;
  if (!conversationId || !rating) return fail(res, 'conversationId and rating required');
  if (!conversations.has(conversationId)) return fail(res, 'Conversation not found', 404);
  ok(res, null, 'Rating submitted');
}

module.exports = { getConfig, startConversation, sendMessage, rateConversation, WIDGET_CONFIG };
