#!/usr/bin/env node
/**
 * Scrape publicly available HBL website pages and build the RAG knowledge base.
 * Usage: node scripts/scrape-hbl.js
 */
require('dotenv').config({ path: require('path').join(__dirname, '../.env') });

const { scrapeUrls, HBL_SEED_URLS, CHUNKS_FILE } = require('../src/services/hblRagService');

async function main() {
  console.log('HBL RAG Scraper — Educational Prototype');
  console.log('Scraping public pages from hbl.com...\n');
  console.log('URLs:', HBL_SEED_URLS.join('\n       '), '\n');

  const chunks = await scrapeUrls();
  console.log(`\nDone. ${chunks.length} chunks saved to:\n  ${CHUNKS_FILE}`);
  process.exit(0);
}

main().catch((err) => {
  console.error('Scrape failed:', err.message);
  process.exit(1);
});
