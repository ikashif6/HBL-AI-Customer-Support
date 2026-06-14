const OpenAI = require('openai');

const DEFAULT_MODEL = process.env.GROQ_MODEL || 'llama-3.3-70b-versatile';
const FAST_MODEL = process.env.GROQ_FAST_MODEL || 'llama-3.1-8b-instant';

let groqClient = null;

function getClient() {
  if (!process.env.GROQ_API_KEY) {
    throw new Error('GROQ_API_KEY is not configured');
  }
  if (!groqClient) {
    groqClient = new OpenAI({
      apiKey: process.env.GROQ_API_KEY,
      baseURL: 'https://api.groq.com/openai/v1',
    });
  }
  return groqClient;
}

function isConfigured() {
  return Boolean(process.env.GROQ_API_KEY);
}

async function chat({ messages, model, maxTokens = 400, temperature = 0.3 }) {
  const groq = getClient();

  const completion = await groq.chat.completions.create({
    model: model || DEFAULT_MODEL,
    messages,
    max_tokens: maxTokens,
    temperature,
  });

  const content = completion.choices[0]?.message?.content || '';
  return {
    content,
    model: completion.model || model || DEFAULT_MODEL,
    tokens: completion.usage?.total_tokens || 0,
  };
}

async function classifyIntent(message) {
  const keywordIntent = detectIntentByKeywords(message);
  if (keywordIntent) {
    return { intent: keywordIntent, tokens: 0, model: FAST_MODEL };
  }

  const prompt = `Classify this HBL banking customer support message into ONE intent. Reply with ONLY the intent label.

Intents: complaint | card_issue | account_query | transaction_issue | branch_atm | general_question | greeting | farewell | escalation_request | other

Examples:
- "My debit card is not working" -> card_issue
- "Card declined at ATM" -> card_issue
- "How do I open an account?" -> account_query
- "I want to file a complaint" -> complaint
- "Unauthorized transaction on my account" -> transaction_issue

Message: "${message}"

Intent:`;

  try {
    const result = await chat({
      messages: [{ role: 'user', content: prompt }],
      model: FAST_MODEL,
      maxTokens: 20,
      temperature: 0,
    });

    const intent = result.content.trim().toLowerCase();
    const valid = ['complaint', 'card_issue', 'account_query', 'transaction_issue', 'branch_atm', 'general_question', 'greeting', 'farewell', 'escalation_request', 'other'];
    return {
      intent: valid.includes(intent) ? intent : 'other',
      tokens: result.tokens,
      model: result.model,
    };
  } catch (err) {
    console.warn(`Groq intent classification failed: ${err.message}`);
    return { intent: 'general_question', tokens: 0, model: FAST_MODEL };
  }
}

function detectIntentByKeywords(message) {
  const m = String(message || '').toLowerCase();
  if (/\b(card|debit|credit|atm|pin)\b/.test(m)) return 'card_issue';
  if (/\b(complaint|grievance|unhappy|dissatisfied)\b/.test(m)) return 'complaint';
  if (/\b(open|account|savings|current|deposit)\b/.test(m)) return 'account_query';
  if (/\b(transaction|transfer|payment|dispute|charge|unauthorized)\b/.test(m)) return 'transaction_issue';
  if (/\b(branch|atm|location)\b/.test(m)) return 'branch_atm';
  return null;
}

module.exports = {
  chat,
  classifyIntent,
  isConfigured,
  DEFAULT_MODEL,
  FAST_MODEL,
};
