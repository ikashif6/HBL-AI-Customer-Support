/**
 * HBL AI Customer Support Widget — RAG-based banking assistant (educational prototype).
 */
import { buildHTML, buildCSS, esc, formatAgentText } from './widgetTemplate.js';

(function () {
  'use strict';

  const cfg   = window.HBLConfig || window.AgentraConfig || {};
  const TOKEN = cfg.token || '';
  const BASE  = cfg.apiBase || 'http://localhost:3001/api/widget';
  const MOCK  = cfg.mock === true;
  const STYLE_ATTR = 'data-hbl-widget-style';

  const HBL_ACTIONS = [
    { icon: 'file-circle-exclamation', label: 'File a Complaint' },
    { icon: 'credit-card', label: 'Card Issues' },
    { icon: 'building-columns', label: 'Account Help' },
  ];

  const MOCK_CFG = {
    agentName:    'HBL AI Assistant',
    storeName:    'HBL, Habib Bank Limited',
    widgetColor:  '#00837B',
    fontFamily:   "'Sora', sans-serif",
    logoUrl:      './assets/logo.png',
    logoSize:     'large',
    faviconUrl:   './assets/favicon.png',
    welcomeMsg:   "Welcome to HBL Customer Support. I'm here to help with accounts, cards, complaints, and banking services. How can I assist you today?",
    quickReplies: [
      'How do I file a complaint?',
      'My debit card is not working',
      'How do I open a bank account?',
      'I have a transaction issue',
    ],
    showBranding: false,
    isActive:     true,
  };

  const MOCK_RESPONSES = {
    complaint: "You can file a complaint with HBL through multiple channels. Visit any HBL branch, call the 24/7 helpline at 021-111-425-425, or use the online complaint form on hbl.com. Please have your account details and a description of the issue ready.",
    card: "Sorry to hear your card is not working.\n\n- Call **021-111-425-425** immediately if the card is lost, stolen, or compromised\n- Visit an HBL branch with your CNIC for PIN, activation, or replacement issues\n- If the card is declined at ATM or shop, confirm it is active and undamaged\n- Contact the helpline or branch if the problem continues\n\nLet me know if you need help with blocking or replacing your card.",
    account: "To open an HBL account, visit any HBL branch with your original CNIC and proof of income or employment. You can also explore account types on hbl.com under Personal Banking. Our staff will guide you through the application process.",
    transaction: "For transaction disputes or unauthorized charges, contact HBL within 45 days of the transaction. Call 021-111-425-425 or visit your branch with transaction details. HBL will investigate and respond per their dispute resolution policy.",
    default: "Thank you for your question. Based on publicly available HBL information, I'd be happy to help. Could you provide a bit more detail about your banking query?",
    outOfScope: "I do not have enough information in the available HBL documents to answer this. Please contact HBL directly at 021-111-425-425 or visit hbl.com for further assistance.",
  };

  let agentCfg    = null;
  let convId      = null;
  let sessionId   = uid();
  let isOpen      = false;
  let inChat      = false;
  let lastMessageTs = null; // for time separators
  let messagesEl, inputEl, sendBtnEl, typingEl, badgeEl;
  let tabHomeEl, tabChatEl, chatHeaderEl;

  function formatMessageTime(d) {
    if (!d) return '';
    var dt = d instanceof Date ? d : new Date(d);
    if (isNaN(dt.getTime())) return '';
    return dt.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', hour12: true });
  }

  function formatRelativeTime(d) {
    if (!d) return '';
    var dt = d instanceof Date ? d : new Date(d);
    if (isNaN(dt.getTime())) return '';
    var now = new Date();
    var diffMs = now - dt;
    var diffM = Math.floor(diffMs / 60000);
    var diffH = Math.floor(diffMs / 3600000);
    var diffD = Math.floor(diffMs / 86400000);
    if (diffM < 1) return 'Just now';
    if (diffM < 60) return diffM + 'm';
    if (diffH < 24) return diffH + 'h';
    if (diffD === 1) return 'Yesterday';
    if (diffD < 7) return diffD + 'd';
    return dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }

  function formatDayLabel(d) {
    if (!d) return 'Today';
    var dt = d instanceof Date ? d : new Date(d);
    if (isNaN(dt.getTime())) return 'Today';
    var now = new Date();
    var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    var yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    var dDay = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate());
    if (dDay.getTime() === today.getTime()) return 'Today';
    if (dDay.getTime() === yesterday.getTime()) return 'Yesterday';
    return dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: dt.getFullYear() !== now.getFullYear() ? 'numeric' : undefined });
  }

  function needTimeSep(prevTs, nextTs) {
    if (!nextTs) return null;
    var next = nextTs instanceof Date ? nextTs : new Date(nextTs);
    if (isNaN(next.getTime())) return null;
    if (!prevTs) return formatDayLabel(next);
    var prev = prevTs instanceof Date ? prevTs : new Date(prevTs);
    if (isNaN(prev.getTime())) return formatDayLabel(next);
    var prevDay = new Date(prev.getFullYear(), prev.getMonth(), prev.getDate());
    var nextDay = new Date(next.getFullYear(), next.getMonth(), next.getDate());
    if (prevDay.getTime() !== nextDay.getTime()) return formatDayLabel(next);
    if (prev.getHours() !== next.getHours()) return formatMessageTime(next);
    return null;
  }

  function uid() {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      const r = Math.random() * 16 | 0;
      return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
    });
  }

  async function api(endpoint, method, body) {
    if (method === undefined) method = 'GET';
    if (body === undefined) body = null;
    if (MOCK) return mockApi(endpoint, body);
    var url = BASE + endpoint;
    if (method === 'GET' && TOKEN) url += (endpoint.indexOf('?') >= 0 ? '&' : '?') + 'token=' + encodeURIComponent(TOKEN);
    var opts = { method: method, headers: { 'Content-Type': 'application/json', 'x-widget-token': TOKEN } };
    if (body) opts.body = JSON.stringify(body);
    var res = await fetch(url, opts);
    var data = await res.json();
    if (!data.success) throw new Error(data.message);
    return data.data;
  }

  async function mockApi(endpoint, body) {
    await new Promise(function (r) { setTimeout(r, 800 + Math.random() * 900); });
    if (endpoint === '/config' || endpoint.indexOf('/config') === 0) return MOCK_CFG;
    if (endpoint === '/conversation/start') return { conversationId: uid(), welcomeMessage: MOCK_CFG.welcomeMsg, isOnline: true };
    if (endpoint === '/message') {
      var msg = (body && body.message ? String(body.message).toLowerCase() : '');
      var reply = MOCK_RESPONSES.default;
      if (msg.match(/complaint|grievance|unhappy|dissatisfied/)) reply = MOCK_RESPONSES.complaint;
      else if (msg.match(/card|debit|credit|atm|pin/)) reply = MOCK_RESPONSES.card;
      else if (msg.match(/account|open|savings|current|deposit/)) reply = MOCK_RESPONSES.account;
      else if (msg.match(/transaction|transfer|payment|dispute|charge/)) reply = MOCK_RESPONSES.transaction;
      else if (msg.match(/loan|invest|stock|crypto|advice/)) reply = MOCK_RESPONSES.outOfScope;
      return { response: reply, intent: 'general_question', sources: [], shouldEscalate: false };
    }
    return null;
  }

  function loadFonts(fontFamilyName) {
    var name = (fontFamilyName || 'Sora').replace(/'/g, '').trim();
    var id = 'agentra-gf-' + name.replace(/\s+/g, '-');
    if (document.querySelector('#' + id)) return;
    var link = document.createElement('link');
    link.id = id;
    link.rel = 'stylesheet';
    link.href = 'https://fonts.googleapis.com/css2?family=' + encodeURIComponent(name).replace(/%20/g, '+') + ':wght@300;400;500;600;700;800&display=swap';
    document.head.appendChild(link);
  }

  function loadFA() {
    if (document.querySelector('#agentra-fa-css')) return;
    var link = document.createElement('link');
    link.id = 'agentra-fa-css';
    link.rel = 'stylesheet';
    link.href = 'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/css/all.min.css';
    document.head.appendChild(link);
  }

  function wireEvents() {
    var root = document.getElementById('agentra-widget-root');
    var launcher = document.getElementById('agt-launcher');
    var panel = document.getElementById('agt-panel');
    var homeScr = document.getElementById('agt-home');
    var chatScr = document.getElementById('agt-chat');
    chatHeaderEl = document.getElementById('agt-chat-header');
    var backBtn = document.getElementById('agt-back-btn');
    var closeBtn = document.getElementById('agt-close-btn');
    messagesEl = document.getElementById('agt-messages');
    inputEl = document.getElementById('agt-input');
    sendBtnEl = document.getElementById('agt-send-btn');
    typingEl = document.getElementById('agt-typing');
    badgeEl = document.getElementById('agt-badge');
    var processStepsEl = document.getElementById('agt-process-steps');
    tabHomeEl = document.getElementById('tab-home');
    tabChatEl = document.getElementById('tab-chat');

    function openPanel() {
      isOpen = true;
      panel.classList.add('open');
      launcher.classList.add('open');
      badgeEl.classList.remove('show');
    }
    function closePanel() {
      isOpen = false;
      panel.classList.remove('open');
      launcher.classList.remove('open');
    }
    launcher.addEventListener('click', function () { return isOpen ? closePanel() : openPanel(); });
    closeBtn.addEventListener('click', closePanel);

    function goToChat(initialMsg) {
      inChat = true;
      homeScr.classList.add('gone');
      chatScr.classList.remove('gone');
      chatHeaderEl.style.display = 'flex';
      tabHomeEl.classList.remove('active');
      tabChatEl.classList.add('active');
      if (messagesEl.children.length === 0) {
        addAgentMessage(
          formatAgentText(agentCfg.welcomeMsg || MOCK_CFG.welcomeMsg),
          true,
          HBL_ACTIONS
        );
        if (!convId) startConversation();
      }
      if (initialMsg) {
        addCustomerMessage(initialMsg);
        sendToAPI(initialMsg);
      }
      setTimeout(function () { if (inputEl) inputEl.focus(); }, 80);
    }

    function goHome() {
      inChat = false;
      chatScr.classList.add('gone');
      homeScr.classList.remove('gone');
      chatHeaderEl.style.display = 'none';
      tabHomeEl.classList.add('active');
      tabChatEl.classList.remove('active');
    }
    backBtn.addEventListener('click', goHome);
    tabHomeEl.addEventListener('click', goHome);
    tabChatEl.addEventListener('click', function () { openPanel(); goToChat(); });

    document.getElementById('agt-new-chat-btn').addEventListener('click', function () {
      messagesEl.innerHTML = '';
      lastMessageTs = null;
      convId = null;
      sessionId = uid();
      addAgentMessage(
        formatAgentText(agentCfg ? (agentCfg.welcomeMsg || MOCK_CFG.welcomeMsg) : MOCK_CFG.welcomeMsg),
        true,
        HBL_ACTIONS
      );
      if (!convId) startConversation();
    });
    root.querySelectorAll('.agt-qr-item').forEach(function (el) {
      el.addEventListener('click', function () { openPanel(); goToChat(el.dataset.msg); });
    });
    document.getElementById('agt-send-msg-card').addEventListener('click', function () { openPanel(); goToChat(); });

    inputEl.addEventListener('input', function () {
      sendBtnEl.disabled = !this.value.trim();
      this.style.height = 'auto';
      this.style.height = Math.min(this.scrollHeight, 88) + 'px';
    });
    inputEl.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (!sendBtnEl.disabled) send(); }
    });
    sendBtnEl.addEventListener('click', send);

    function send() {
      var txt = inputEl.value.trim();
      if (!txt) return;
      inputEl.value = '';
      inputEl.style.height = 'auto';
      sendBtnEl.disabled = true;
      if (!inChat) goToChat();
      addCustomerMessage(txt);
      sendToAPI(txt);
    }
    setTimeout(function () { badgeEl.classList.add('show'); }, 3000);
  }

  function addDateSep(text) {
    var el = document.createElement('div');
    el.className = 'agt-date-sep';
    el.textContent = text;
    messagesEl.appendChild(el);
    scroll();
  }

  function addTimeSepIfNeeded(ts) {
    var label = needTimeSep(lastMessageTs, ts);
    if (label) addDateSep(label);
  }

  function addCustomerMessage(text, ts) {
    ts = ts || new Date();
    addTimeSepIfNeeded(ts);
    var row = document.createElement('div');
    row.className = 'agt-msg-row customer';
    row.setAttribute('data-ts', (ts instanceof Date ? ts : new Date(ts)).toISOString());
    var bub = document.createElement('div');
    bub.className = 'agt-bubble';
    bub.title = formatMessageTime(ts);
    bub.setAttribute('data-ts', (ts instanceof Date ? ts : new Date(ts)).toISOString());
    bub.textContent = text;
    row.appendChild(bub);
    messagesEl.appendChild(row);
    lastMessageTs = ts;
    scroll();
  }

  function addAgentMessage(html, automated, actionBtns, extraCard, ts) {
    ts = ts || new Date();
    addTimeSepIfNeeded(ts);
    var c = agentCfg || MOCK_CFG;
    var row = document.createElement('div');
    row.className = 'agt-msg-row agent';
    var agRow = document.createElement('div');
    agRow.className = 'agt-agent-row';
    var av = document.createElement('div');
    av.className = 'agt-agent-av';
    av.innerHTML = c.faviconUrl ? '<img src="' + esc(c.faviconUrl) + '" alt="">' : '<i class="fa-solid fa-robot" style="font-size:11px;"></i>';
    var wrap = document.createElement('div');
    wrap.style.flex = '1';
    var bub = document.createElement('div');
    bub.className = 'agt-bubble';
    bub.title = formatMessageTime(ts);
    bub.setAttribute('data-ts', (ts instanceof Date ? ts : new Date(ts)).toISOString());
    bub.innerHTML = html;
    if (extraCard && extraCard.type === 'sources') {
      wrap.appendChild(buildSourcesCard(extraCard.sources));
    }
    var meta = document.createElement('div');
    meta.className = 'agt-msg-meta';
    meta.textContent = esc(c.agentName) + ' • ' + formatRelativeTime(ts);
    wrap.appendChild(bub);
    wrap.appendChild(meta);
    agRow.appendChild(av);
    agRow.appendChild(wrap);
    row.appendChild(agRow);
    row.setAttribute('data-ts', (ts instanceof Date ? ts : new Date(ts)).toISOString());
    messagesEl.appendChild(row);
    if (actionBtns && actionBtns.length) {
      var btnsWrap = document.createElement('div');
      btnsWrap.className = 'agt-action-btns';
      actionBtns.forEach(function (item) {
        var btn = document.createElement('button');
        btn.className = 'agt-action-btn';
        btn.innerHTML = esc(item.label);
        btn.addEventListener('click', function () {
          btnsWrap.querySelectorAll('.agt-action-btn').forEach(function (b) { b.disabled = true; });
          btnsWrap.style.opacity = '0.4';
          addCustomerMessage(item.label);
          sendToAPI(item.label);
        });
        btnsWrap.appendChild(btn);
      });
      messagesEl.appendChild(btnsWrap);
    }
    if (messagesEl.querySelectorAll('.agt-msg-row.customer').length >= 3 && !messagesEl.querySelector('.agt-rating')) {
      setTimeout(showRating, 500);
    }
    scrollToAgentBubble(row);
  }

  function buildSourcesCard(sources) {
    var items = Array.isArray(sources) ? sources : [];
    if (!items.length) return document.createDocumentFragment();
    var c = document.createElement('div');
    c.className = 'agt-sources-card';
    c.setAttribute('role', 'button');
    c.setAttribute('tabindex', '0');
    c.setAttribute('aria-expanded', 'false');
    c.innerHTML =
      '<div class="agt-sources-toggle">' +
      '<i class="fa-regular fa-book-open"></i>' +
      '<span>Sources (' + items.length + ')</span>' +
      '<i class="fa-solid fa-chevron-down agt-sources-chevron"></i>' +
      '</div>' +
      '<div class="agt-sources-body">' +
      '<ul>' +
      items.map(function (s) {
        var title = esc(s.title || s.url || 'HBL Document');
        var url = s.url ? '<a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + title + '</a>' : title;
        return '<li>' + url + '</li>';
      }).join('') +
      '</ul></div>';
    function toggleSources(e) {
      if (e.target.closest('a')) return;
      e.stopPropagation();
      var open = c.classList.toggle('open');
      c.setAttribute('aria-expanded', open ? 'true' : 'false');
    }
    c.addEventListener('click', toggleSources);
    c.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleSources(e); }
    });
    c.querySelectorAll('.agt-sources-body a').forEach(function (link) {
      link.addEventListener('click', function (e) { e.stopPropagation(); });
    });
    return c;
  }

  function showRating() {
    var w = document.createElement('div');
    w.className = 'agt-rating';
    w.innerHTML =
      '<div class="agt-rating-label">Was this helpful?</div>' +
      '<div class="agt-stars">' +
      [1, 2, 3, 4, 5].map(function (v) { return '<i class="fa-solid fa-star agt-star" data-v="' + v + '" style="color:var(--gray-300);cursor:pointer;font-size:18px;"></i>'; }).join('') +
      '</div>' +
      '<div class="agt-rating-thanks">Thanks for your feedback!</div>';
    w.querySelectorAll('.agt-star').forEach(function (s) {
      s.addEventListener('click', function () {
        var v = +s.dataset.v;
        w.querySelectorAll('.agt-star').forEach(function (st, i) {
          st.classList.toggle('selected', i < v);
          st.style.color = i < v ? 'var(--brand)' : 'var(--gray-300)';
        });
        setTimeout(function () { w.querySelector('.agt-rating-thanks').style.display = 'block'; }, 180);
        api('/conversation/rate', 'POST', { conversationId: convId, rating: v }).catch(function () {});
      });
    });
    messagesEl.appendChild(w);
    scroll();
  }

  function showTyping() { typingEl.classList.add('visible'); scroll(); }
  function hideTyping() { typingEl.classList.remove('visible'); }

  var processStepsInterval = null;
  function showProcessSteps() {
    var steps = document.getElementById('agt-process-steps');
    if (!steps) return;
    steps.classList.add('visible');
    var stepEls = steps.querySelectorAll('.agt-process-step');
    stepEls.forEach(function (el) {
      el.classList.remove('done', 'active');
      var icon = el.querySelector('.agt-process-icon');
      if (icon && !icon.classList.contains('agt-process-spinner')) icon.textContent = '';
    });
    if (processStepsInterval) clearInterval(processStepsInterval);
    var index = 0;
    processStepsInterval = setInterval(function () {
      if (index < 4) {
        stepEls[index].classList.add('done');
        stepEls[index].querySelector('.agt-process-icon').textContent = '✓';
        index++;
      } else {
        clearInterval(processStepsInterval);
        processStepsInterval = null;
        stepEls[4].classList.add('active');
      }
    }, 650);
    scroll();
  }
  function hideProcessSteps() {
    if (processStepsInterval) { clearInterval(processStepsInterval); processStepsInterval = null; }
    var steps = document.getElementById('agt-process-steps');
    if (steps) steps.classList.remove('visible');
  }

  function scroll() { setTimeout(function () { messagesEl.scrollTop = messagesEl.scrollHeight; }, 40); }

  function scrollToAgentBubble(row) {
    setTimeout(function () {
      if (!row) { scroll(); return; }
      var bub = row.querySelector('.agt-bubble');
      if (bub) bub.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      else scroll();
    }, 40);
  }

  function handleAIResponse(result) {
    hideProcessSteps();
    hideTyping();
    var m = (result._msg || '').toLowerCase();
    if (result.response) {
      var sourcesCard = result.sources && result.sources.length
        ? { type: 'sources', sources: result.sources }
        : null;
      addAgentMessage(formatAgentText(result.response), true, null, sourcesCard, new Date());
    } else {
      if (m.match(/complaint|grievance/)) {
        addAgentMessage(formatAgentText(MOCK_RESPONSES.complaint), true);
      } else if (m.match(/card|debit|credit|atm/)) {
        addAgentMessage(formatAgentText(MOCK_RESPONSES.card), true);
      } else if (m.match(/account|open/)) {
        addAgentMessage(formatAgentText(MOCK_RESPONSES.account), true);
      } else if (m.match(/transaction|transfer|payment/)) {
        addAgentMessage(formatAgentText(MOCK_RESPONSES.transaction), true);
      } else {
        addAgentMessage(formatAgentText(MOCK_RESPONSES.default), true);
      }
    }
  }

  async function startConversation() {
    try {
      var data = await api('/conversation/start', 'POST', { sessionId: sessionId, pageUrl: window.location.href });
      convId = data.conversationId;
    } catch (e) {}
  }

  async function sendToAPI(text) {
    if (!convId) await startConversation();
    showProcessSteps();
    try {
      var result = await api('/message', 'POST', { conversationId: convId, message: text, sessionId: sessionId, pageUrl: window.location.href });
      result._msg = text;
      handleAIResponse(result);
    } catch (e) {
      hideProcessSteps();
      hideTyping();
      addAgentMessage(formatAgentText("I'm having trouble responding right now. Please try again."), true);
    }
  }

  async function init() {
    // If the widget script is loaded multiple times (duplicate Shopify script tags),
    // remove any existing roots/styles so we don't end up with duplicate IDs and a "dead" launcher.
    try {
      document.querySelectorAll('#agentra-widget-root').forEach(function (el) { el.remove(); });
      document.querySelectorAll('style[' + STYLE_ATTR + ']').forEach(function (el) { el.remove(); });
    } catch (e) { /* noop */ }

    loadFonts();
    loadFA();
    var rawCfg = null;
    if (!MOCK) {
      // Try fetching real config up to 2 times before giving up.  Add a
      // cache-bust TS so the browser never returns a stale cached response.
      var configEndpoint = '/config?_=' + Date.now();
      for (var attempt = 0; attempt < 2 && rawCfg === null; attempt++) {
        try {
          rawCfg = await api(configEndpoint);
        } catch (e) {
          console.warn('[HBL Widget] Config fetch attempt ' + (attempt + 1) + ' failed:', e && e.message || e);
          if (attempt < 1) await new Promise(function (r) { setTimeout(r, 1500); });
        }
      }
      if (!rawCfg) {
        // Both attempts failed — log clearly so operators can detect this.
        console.error('[HBL Widget] Could not load widget config from backend. Falling back to defaults.');
      }
    }
    if (!rawCfg) rawCfg = MOCK_CFG;
    var typographyName = rawCfg.typography || 'Sora';
    var fontFamilyStr = rawCfg.fontFamily || ("'" + typographyName.replace(/'/g, "\\'") + "', sans-serif");
    loadFonts(typographyName);
    // Wait for the chosen font to load before painting so the heading doesn't flash fallback
    var fontFace = typographyName.replace(/'/g, '').trim();
    try {
      await document.fonts.load("16px " + fontFace);
    } catch (e) { /* ignore */ }
    agentCfg = {
      agentName:    rawCfg.agentName    || rawCfg.agent_name    || MOCK_CFG.agentName,
      storeName:    rawCfg.storeName    || cfg.storeName        || MOCK_CFG.storeName,
      widgetColor:  rawCfg.widgetColor  || rawCfg.widget_color  || MOCK_CFG.widgetColor,
      fontFamily:   fontFamilyStr,
      logoUrl:      rawCfg.logoUrl      || rawCfg.avatarUrl     || cfg.logoUrl || null,
      logoSize:     rawCfg.logoSize     || cfg.logoSize         || 'medium',
      logoSizePx:   rawCfg.logoSizePx   != null ? rawCfg.logoSizePx : (cfg.logoSizePx != null ? cfg.logoSizePx : 40),
      faviconUrl:   rawCfg.faviconUrl   || cfg.faviconUrl       || null,
      welcomeMsg:   rawCfg.welcomeMessage || rawCfg.welcome_message || MOCK_CFG.welcomeMsg,
      quickReplies: rawCfg.quickReplies || rawCfg.quick_replies || MOCK_CFG.quickReplies,
      showBranding: rawCfg.showBranding === true,
      disclaimer:   rawCfg.disclaimer || '',
      isActive:     rawCfg.isActive !== false,
    };
    var style = document.createElement('style');
    style.setAttribute(STYLE_ATTR, '1');
    style.textContent = buildCSS(agentCfg.widgetColor, agentCfg.fontFamily);
    document.head.appendChild(style);
    var root = document.createElement('div');
    root.id = 'agentra-widget-root';
    root.innerHTML = buildHTML(agentCfg);
    document.body.appendChild(root);
    wireEvents();
  }

  // Poll for config updates every 30 seconds so style/color changes appear on the live site
  // without needing a full page reload. Only updates CSS and static text — does not reset an
  // active conversation.
  function startConfigPolling() {
    if (MOCK) return; // no polling in mock/demo mode
    setInterval(async function () {
      try {
        var newCfg = await api('/config');
        var newColor = newCfg.widgetColor || newCfg.widget_color || agentCfg.widgetColor;
        var newTypographyName = newCfg.typography || 'Sora';
        var newFontFamily = newCfg.fontFamily || ("'" + newTypographyName.replace(/'/g, "\\'") + "', sans-serif");
        var colorChanged = newColor !== agentCfg.widgetColor;
        var fontChanged = newFontFamily !== agentCfg.fontFamily;

        if (colorChanged || fontChanged) {
          agentCfg.widgetColor = newColor;
          agentCfg.fontFamily = newFontFamily;
          if (fontChanged) {
            loadFonts(newTypographyName);
            var face = newTypographyName.replace(/'/g, '').trim();
            try { await document.fonts.load("16px " + face); } catch (e) { /* ignore */ }
          }
          // Replace the CSS block only
          document.querySelectorAll('style[' + STYLE_ATTR + ']').forEach(function (el) { el.remove(); });
          var s = document.createElement('style');
          s.setAttribute(STYLE_ATTR, '1');
          s.textContent = buildCSS(agentCfg.widgetColor, agentCfg.fontFamily);
          document.head.appendChild(s);
        }

        // Update agent name + quick replies if they changed
        var newName = newCfg.agentName || newCfg.agent_name || agentCfg.agentName;
        if (newName !== agentCfg.agentName) {
          agentCfg.agentName = newName;
          var nameEls = document.querySelectorAll('.agt-sender');
          nameEls.forEach(function (el) { el.textContent = newName; });
        }
      } catch (e) { /* silent — keep showing current config */ }
    }, 30000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { init().then(startConfigPolling); });
  } else {
    init().then(startConfigPolling);
  }
})();
