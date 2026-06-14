const groqService = require('./groqService');
const hblRag = require('./hblRagService');

const ESCALATE_MARKER = '[ESCALATE]';
const OUT_OF_SCOPE_REPLY = 'I do not have enough information in the available HBL documents to answer this. Please contact HBL directly at 021-111-425-425 or visit hbl.com for further assistance.';

const FRUSTRATION_WORDS = ['angry', 'furious', 'ridiculous', 'unacceptable', 'terrible', 'awful', 'worst', 'hate', 'disgusting', 'lawsuit'];

const DEFAULT_AGENT = {
  agent_name: 'HBL AI Assistant',
  language: 'English',
  response_length: 'balanced',
  escalation_keywords: [],
  escalate_after_n_failures: 3,
};

const INTENT_GUIDANCE = {
  card_issue: 'The customer has a debit/credit card problem. Answer their exact issue using only the card documents. If multiple actions are needed, use numbered steps. Do NOT give generic tips like "check balance" unless the documents say so.',
  complaint: 'The customer wants to file or follow up on a complaint. If explaining how to complain, use a short intro paragraph then numbered steps.',
  account_query: 'The customer is asking about opening or managing an account. Use a short intro paragraph, then numbered steps for the account opening process (visit branch, CNIC, forms, etc.).',
  transaction_issue: 'The customer has a transaction dispute or failed transfer. Use numbered steps when explaining what to do and what details to provide.',
  branch_atm: 'The customer needs branch or ATM help. A short paragraph is usually enough; use numbered steps only if giving directions for multiple actions.',
};

function getFormatGuidance(intent) {
  const stepIntents = ['account_query', 'complaint', 'card_issue', 'transaction_issue'];
  if (stepIntents.includes(intent)) {
    return `FORMAT FOR THIS REPLY:
- Write one short intro paragraph (1-2 sentences).
- Then a blank line and numbered steps using "1. ", "2. ", "3. " etc. only where steps are needed.
- Do not use bullet points unless listing non-sequential options.`;
  }
  if (intent === 'greeting' || intent === 'farewell') {
    return 'FORMAT FOR THIS REPLY: One or two short sentences only. No lists.';
  }
  return `FORMAT FOR THIS REPLY:
- If the answer is simple, use only 1-2 short paragraphs. No lists.
- If the answer has a few separate facts (not steps), use one short paragraph plus bullet points with "- ".
- If the answer is procedural, use one short paragraph plus numbered steps with "1. ", "2. ", etc.
- Choose the format that best fits the question. Never force lists when a short paragraph is enough.`;
}

function buildHblSystemPrompt(agent, retrievedChunks, intent) {
  const context = hblRag.buildContextBlock(retrievedChunks);
  const hasContext = retrievedChunks.length > 0 && retrievedChunks.some((c) => c.score > 0);

  return `You are ${agent.agent_name || 'HBL AI Customer Support Assistant'}, a professional bank customer service representative for Habib Bank Limited (HBL).

IMPORTANT DISCLAIMERS:
- This is an EDUCATIONAL PROTOTYPE for a university project. It is NOT an official HBL product.
- You must ONLY use the retrieved HBL documents below to answer questions.
- You do NOT have access to real customer accounts, balances, or transaction data.
- You must NOT provide financial advice, investment recommendations, or personalized banking decisions.
- Never ask for or accept passwords, PINs, OTPs, or full account numbers.

BEHAVIOR RULES:
- Behave like a professional HBL customer support agent.
- Answer the customer's specific question directly. Do not give generic or unrelated advice.
- Answer questions about: complaints, card issues, account guidance, transaction issues, branch/ATM info, and general banking FAQs.
- Be helpful, accurate, and concise.
- Use ONLY facts from the retrieved documents below. Do not invent steps or policies.
- If the retrieved documents do not contain enough information to answer, respond EXACTLY with:
  "${OUT_OF_SCOPE_REPLY}"
- Cite information naturally from the documents without making up policies or contact numbers not in the documents.
- HBL helpline is commonly **021-111-425-425** (only mention if supported by retrieved documents).

CUSTOMER INTENT: ${intent || 'general_question'}
${INTENT_GUIDANCE[intent] ? `INTENT GUIDANCE: ${INTENT_GUIDANCE[intent]}` : ''}

${getFormatGuidance(intent)}

- Bold phone numbers and key actions using **text**.
- Keep the whole reply concise and easy to read.

RETRIEVED HBL DOCUMENTS (${hasContext ? retrievedChunks.length : 0} chunks):
${hasContext ? context : 'No relevant documents retrieved. Use the out-of-scope response if you cannot answer from general banking safety guidance only.'}

Respond in ${agent.language || 'English'}.`;
}

function detectEscalation(aiResponse, customerMessage, agent, unresolvedCount) {
  const reasons = [];
  const lowerMsg = customerMessage.toLowerCase();
  const keywords = [...FRUSTRATION_WORDS, ...(agent.escalation_keywords || [])];
  if (keywords.some((kw) => lowerMsg.includes(kw.toLowerCase()))) reasons.push('frustration_keywords');

  if (lowerMsg.includes('speak to a human') || lowerMsg.includes('talk to a person') || lowerMsg.includes('real person') || lowerMsg.includes('human agent')) {
    reasons.push('human_requested');
  }

  const threshold = agent.escalate_after_n_failures || 3;
  if (unresolvedCount >= threshold) reasons.push('repeated_failures');

  return { shouldEscalate: reasons.length > 0, reasons };
}

function detectSentiment(messages) {
  const customerMessages = messages.filter((m) => m.role === 'customer').map((m) => m.content.toLowerCase()).join(' ');
  const negative = ['angry', 'frustrated', 'terrible', 'awful', 'worst', 'hate', 'disappointed', 'unacceptable'];
  const positive = ['thank', 'great', 'amazing', 'excellent', 'perfect', 'love', 'awesome', 'helpful'];
  const negCount = negative.filter((w) => customerMessages.includes(w)).length;
  const posCount = positive.filter((w) => customerMessages.includes(w)).length;
  if (negCount > posCount) return 'negative';
  if (posCount > negCount) return 'positive';
  return 'neutral';
}

async function processMessage({ message, history = [], unresolvedCount = 0 }) {
  const agent = DEFAULT_AGENT;

  const { intent, tokens: intentTokens, model: intentModel } = await groqService.classifyIntent(message);

  const retrievedChunks = hblRag.retrieve(message, 5, intent);
  const systemPrompt = buildHblSystemPrompt(agent, retrievedChunks, intent);

  const messages = [
    { role: 'system', content: systemPrompt },
    ...history.slice(-10).map((m) => ({
      role: m.role === 'customer' ? 'user' : 'assistant',
      content: m.content,
    })),
    { role: 'user', content: message },
  ];

  const complexIntents = ['complaint', 'transaction_issue', 'card_issue', 'general_question'];
  const model = complexIntents.includes(intent) ? groqService.DEFAULT_MODEL : groqService.FAST_MODEL;

  const completion = await groqService.chat({
    messages,
    model,
    maxTokens: 420,
    temperature: 0.2,
  });

  const rawResponse = completion.content || OUT_OF_SCOPE_REPLY;
  const allMessages = [...history, { role: 'customer', content: message }];
  const { shouldEscalate, reasons } = detectEscalation(rawResponse, message, agent, unresolvedCount);
  const aiResponse = rawResponse.replace(ESCALATE_MARKER, '').trim();

  const lowRelevance = retrievedChunks.every((c) => c.score === 0);
  const isOutOfScope = aiResponse.includes(OUT_OF_SCOPE_REPLY) || (lowRelevance && intent === 'other');

  return {
    response: isOutOfScope ? OUT_OF_SCOPE_REPLY : aiResponse,
    intent,
    sources: hblRag.getSources(retrievedChunks),
    shouldEscalate,
    escalationReasons: reasons,
    model: completion.model || intentModel,
    tokensUsed: completion.tokens + intentTokens,
    sentiment: detectSentiment(allMessages),
  };
}

module.exports = { processMessage, OUT_OF_SCOPE_REPLY, DEFAULT_AGENT };
