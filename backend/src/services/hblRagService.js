const fs = require('fs');
const path = require('path');
const axios = require('axios');
const cheerio = require('cheerio');

const DATA_DIR = path.join(__dirname, '../../data/hbl');
const CHUNKS_FILE = path.join(DATA_DIR, 'chunks.json');

const HBL_SEED_URLS = [
  'https://www.hbl.com/',
  'https://www.hbl.com/personal/',
  'https://www.hbl.com/about-us/contact-us/',
  'https://www.hbl.com/about-us/',
  'https://www.hbl.com/personal/accounts/',
  'https://www.hbl.com/personal/cards/',
  'https://www.hbl.com/personal/digital-banking/',
  'https://www.hbl.com/personal/loans/',
  'https://www.hbl.com/help/',
  'https://www.hbl.com/about-us/corporate-information/',
];

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'could',
  'should', 'may', 'might', 'must', 'shall', 'can', 'need', 'to', 'of',
  'in', 'for', 'on', 'with', 'at', 'by', 'from', 'as', 'into', 'through',
  'and', 'or', 'but', 'if', 'then', 'else', 'when', 'where', 'why', 'how',
  'all', 'each', 'every', 'both', 'few', 'more', 'most', 'other', 'some',
  'such', 'no', 'nor', 'not', 'only', 'own', 'same', 'so', 'than', 'too',
  'very', 'just', 'because', 'about', 'above', 'after', 'again', 'against',
  'am', 'any', 'because', 'before', 'below', 'between', 'during', 'further',
  'here', 'i', 'me', 'my', 'myself', 'our', 'ours', 'ourselves', 'she', 'he',
  'him', 'his', 'her', 'hers', 'it', 'its', 'they', 'them', 'their', 'what',
  'which', 'who', 'whom', 'this', 'that', 'these', 'those', 'we', 'you', 'your',
]);

let cachedChunks = null;

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP_WORDS.has(w));
}

function chunkText(text, meta) {
  const paragraphs = String(text || '')
    .split(/\n{2,}|\r\n{2,}/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter((p) => p.length > 40);

  const chunks = [];
  let buffer = '';

  for (const para of paragraphs) {
    if ((buffer + ' ' + para).length > 900) {
      if (buffer.length > 60) {
        chunks.push({ ...meta, content: buffer.trim(), tokens: tokenize(buffer) });
      }
      buffer = para;
    } else {
      buffer = buffer ? `${buffer} ${para}` : para;
    }
  }

  if (buffer.length > 60) {
    chunks.push({ ...meta, content: buffer.trim(), tokens: tokenize(buffer) });
  }

  return chunks;
}

function extractPageContent(html, url) {
  const $ = cheerio.load(html);
  $('script, style, noscript, nav, footer, iframe, svg').remove();

  const title = $('title').first().text().trim() || url;
  const headings = [];
  $('h1, h2, h3').each((_, el) => {
    const t = $(el).text().replace(/\s+/g, ' ').trim();
    if (t.length > 3) headings.push(t);
  });

  const bodyText = $('main, article, .content, #content, body')
    .first()
    .text()
    .replace(/\s+/g, ' ')
    .trim();

  const combined = [
    `Page: ${title}`,
    headings.length ? `Sections: ${headings.slice(0, 8).join(' | ')}` : '',
    bodyText,
  ].filter(Boolean).join('\n\n');

  return { title, content: combined.slice(0, 12000) };
}

async function fetchPage(url) {
  const response = await axios.get(url, {
    timeout: 20000,
    headers: {
      'User-Agent': 'HBL-Educational-RAG-Bot/1.0 (university-project; public-info-only)',
      Accept: 'text/html,application/xhtml+xml',
    },
    maxRedirects: 5,
  });
  return response.data;
}

async function scrapeUrls(urls = HBL_SEED_URLS) {
  ensureDataDir();
  const allChunks = [];
  const scrapedAt = new Date().toISOString();

  for (const url of urls) {
    try {
      console.log(`Scraping HBL page: ${url}`);
      const html = await fetchPage(url);
      const { title, content } = extractPageContent(html, url);
      const pageChunks = chunkText(content, { url, title, scrapedAt });
      allChunks.push(...pageChunks);
      await new Promise((r) => setTimeout(r, 1200));
    } catch (err) {
      console.warn(`Failed to scrape ${url}: ${err.message}`);
    }
  }

  if (allChunks.length === 0) {
    console.warn('No chunks scraped — loading seed knowledge base');
    return loadSeedChunks();
  }

  fs.writeFileSync(CHUNKS_FILE, JSON.stringify(allChunks, null, 2), 'utf8');
  cachedChunks = allChunks;
  console.log(`Saved ${allChunks.length} HBL knowledge chunks`);
  return allChunks;
}

function loadSeedChunks() {
  const seedPath = path.join(DATA_DIR, 'seed-knowledge.json');
  if (!fs.existsSync(seedPath)) return [];
  const seed = JSON.parse(fs.readFileSync(seedPath, 'utf8'));
  const chunks = seed.flatMap((doc) => chunkText(doc.content, {
    url: doc.url,
    title: doc.title,
    scrapedAt: doc.scrapedAt || new Date().toISOString(),
  }));
  fs.writeFileSync(CHUNKS_FILE, JSON.stringify(chunks, null, 2), 'utf8');
  cachedChunks = chunks;
  return chunks;
}

function loadChunks() {
  if (cachedChunks) return cachedChunks;
  ensureDataDir();
  if (fs.existsSync(CHUNKS_FILE)) {
    cachedChunks = JSON.parse(fs.readFileSync(CHUNKS_FILE, 'utf8'));
    return cachedChunks;
  }
  return loadSeedChunks();
}

function scoreChunk(queryTokens, chunk) {
  const chunkTokens = chunk.tokens || tokenize(chunk.content);
  if (!queryTokens.length || !chunkTokens.length) return 0;

  const chunkSet = new Set(chunkTokens);
  let overlap = 0;
  for (const t of queryTokens) {
    if (chunkSet.has(t)) overlap += 1;
  }

  const titleBonus = chunk.title
    ? tokenize(chunk.title).filter((t) => queryTokens.includes(t)).length * 2
    : 0;

  const density = overlap / Math.sqrt(chunkTokens.length);
  return overlap + titleBonus + density;
}

function retrieve(query, topK = 5, intent = null) {
  const chunks = loadChunks();
  if (!chunks.length) return [];

  const intentTerms = {
    card_issue: ['card', 'debit', 'credit', 'pin', 'block', 'activation', 'replacement', 'atm', 'declined'],
    complaint: ['complaint', 'grievance', 'helpline', 'dispute'],
    account_query: ['account', 'opening', 'savings', 'cnic', 'deposit'],
    transaction_issue: ['transaction', 'dispute', 'unauthorized', 'transfer', 'payment'],
    branch_atm: ['branch', 'atm', 'locator'],
  };

  let queryTokens = tokenize(query);
  if (intent && intentTerms[intent]) {
    queryTokens = queryTokens.concat(intentTerms[intent]);
  }

  const scored = chunks
    .map((chunk) => {
      let score = scoreChunk(queryTokens, chunk);
      if (intent === 'card_issue' && /card/i.test(chunk.title || '')) score += 4;
      if (intent === 'complaint' && /complaint/i.test(chunk.title || '')) score += 4;
      if (intent === 'account_query' && /account/i.test(chunk.title || '')) score += 4;
      if (intent === 'transaction_issue' && /transaction|dispute/i.test(chunk.title || '')) score += 4;
      return { chunk, score };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);

  if (scored.length === 0) {
    return chunks.slice(0, Math.min(topK, 3)).map((chunk) => ({
      content: chunk.content,
      url: chunk.url,
      title: chunk.title,
      score: 0,
    }));
  }

  return scored.map(({ chunk, score }) => ({
    content: chunk.content,
    url: chunk.url,
    title: chunk.title,
    score,
  }));
}

function buildContextBlock(chunks) {
  if (!chunks.length) return '';
  return chunks.map((c, i) => (
    `[Document ${i + 1}: ${c.title}]\nSource: ${c.url}\n${c.content}`
  )).join('\n\n---\n\n');
}

function getSources(chunks) {
  const seen = new Set();
  return chunks
    .filter((c) => c.url && !seen.has(c.url) && seen.add(c.url))
    .map((c) => ({ title: c.title, url: c.url }));
}

module.exports = {
  scrapeUrls,
  loadChunks,
  retrieve,
  buildContextBlock,
  getSources,
  HBL_SEED_URLS,
  CHUNKS_FILE,
};
