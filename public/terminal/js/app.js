/* ==========================================================================
   ACW://TERMINAL — AI Capital Wire market monitor
   Vanilla JS · all rendering client-side from data/market_snapshot.json
   ========================================================================== */
'use strict';

(function () {

  /* ------------------------------ State ------------------------------ */

  var DATA = null;            // parsed snapshot
  var selectedChart = 'NVDA'; // current big-chart symbol
  var tapePaused = false;
  var chartRange = '1M';      // big-chart range: '1M' (snapshot) | '1Y' (history_1y.json)
  var HISTORY = null;         // parsed data/history_1y.json (lazy, loaded once)
  var historyLoading = false; // a fetch for history_1y.json is in flight
  var ARTICLES = null;        // parsed articles payload { asOf, source, articles: [] }
  var liveStarted = false;    // live refresh chain has been started
  var liveTimer = null;       // setInterval handle for live refresh (null while paused)

  /* --------------------- Live mode (Finnhub) ------------------------ */

  // Map snapshot symbols to Finnhub quote symbols.
  // Direct US equities use the same symbol; crypto/forex use Finnhub
  // exchange-qualified symbols; indices & futures go via ETF proxies.
  var LIVE_MAP = [
    // US equities (direct)
    { sym: 'NVDA', fh: 'NVDA' },
    { sym: 'AMD',  fh: 'AMD' },
    { sym: 'TSM',  fh: 'TSM' },
    { sym: 'AVGO', fh: 'AVGO' },
    { sym: 'ASML', fh: 'ASML' },
    { sym: 'MSFT', fh: 'MSFT' },
    { sym: 'GOOGL', fh: 'GOOGL' },
    { sym: 'MU',   fh: 'MU' },
    { sym: 'INTC', fh: 'INTC' },
    { sym: 'QCOM', fh: 'QCOM' },
    { sym: 'LMT',  fh: 'LMT' },
    { sym: 'RTX',  fh: 'RTX' },
    { sym: 'NOC',  fh: 'NOC' },
    { sym: 'GD',   fh: 'GD' },
    { sym: 'PLTR', fh: 'PLTR' },
    { sym: 'HII',  fh: 'HII' },
    { sym: 'BA',   fh: 'BA' },
    { sym: 'TDG',  fh: 'TDG' },
    { sym: 'XOM',  fh: 'XOM' },
    // Crypto & FX (direct, exchange-qualified)
    { sym: 'BTC-USD',  fh: 'BINANCE:BTCUSDT' },
    { sym: 'EURUSD=X', fh: 'OANDA:EUR_USD' },
    // Indices via ETF proxies
    { sym: '^GSPC',    fh: 'SPY', proxy: 'SPY' },
    { sym: '^IXIC',    fh: 'QQQ', proxy: 'QQQ' },
    { sym: '^DJI',     fh: 'DIA', proxy: 'DIA' },
    { sym: '^STOXX50E', fh: 'FEZ', proxy: 'FEZ' },
    { sym: '^N225',    fh: 'EWJ', proxy: 'EWJ' },
    { sym: '^HSI',     fh: 'EWH', proxy: 'EWH' },
    // Futures / commodities via ETF proxies
    { sym: 'CL=F',     fh: 'USO', proxy: 'USO' },
    { sym: 'BZ=F',     fh: 'BNO', proxy: 'BNO' },
    { sym: 'GC=F',     fh: 'GLD', proxy: 'GLD' },
    { sym: 'DX-Y.NYB', fh: 'UUP', proxy: 'UUP' }
  ];

  // Symbols with no Finnhub feed — rendered from the snapshot (marked "S")
  // only when Finnhub is the active live source. With a same-origin
  // quotesEndpoint they DO have a direct feed (no proxies, no marks).
  var SNAPSHOT_ONLY = { '^VIX': true, '^TNX': true };

  // Active live source: 'endpoint' | 'finnhub' | null (snapshot only).
  // Initialized from config at boot; updated after every refresh cycle.
  var liveSource = null;

  function liveConfig() {
    if (typeof ACW_CONFIG === 'undefined' || !ACW_CONFIG) return {};
    return ACW_CONFIG;
  }

  function liveKey() {
    return String(liveConfig().finnhubKey || '').trim();
  }

  function endpointUrl() {
    return String(liveConfig().quotesEndpoint || '').trim();
  }

  function liveRefreshSeconds() {
    var s = Number(liveConfig().refreshSeconds);
    return (isNum(s) && s >= 5) ? s : 60;
  }

  // Snapshot-only mark is meaningful only when Finnhub is the live source
  function isSnapshotOnly(sym) {
    return liveSource === 'finnhub' && !!SNAPSHOT_ONLY[sym];
  }

  var CHART_SYMBOLS = [
    { sym: 'NVDA',  label: 'NVDA' },
    { sym: 'PLTR',  label: 'PLTR' },
    { sym: 'LMT',   label: 'LMT' },
    { sym: '^GSPC', label: 'S&P 500' },
    { sym: 'CL=F',  label: 'WTI' },
    { sym: 'GC=F',  label: 'GOLD' }
  ];

  var CCY = { USD: '$', EUR: '€', JPY: '¥', GBP: '£', HKD: 'HK$' };

  /* --------------------------- Formatting ---------------------------- */

  function isNum(v) { return typeof v === 'number' && isFinite(v); }

  // Price: 2 decimals, thousands separator
  function fmtPrice(v) {
    if (!isNum(v)) return '—';
    // Exchange rates such as EUR/USD 1.0704 need four decimals; nothing else on the board trades below 2.
    var dp = Math.abs(v) < 2 ? 4 : 2;
    return v.toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
  }

  // Signed change % with 2 decimals
  function fmtChgPct(v) {
    if (!isNum(v)) return '—';
    return (v >= 0 ? '+' : '') + v.toFixed(2) + '%';
  }

  // Signed absolute change
  function fmtChg(v) {
    if (!isNum(v)) return '—';
    return (v >= 0 ? '+' : '') + fmtPrice(Math.abs(v));
  }

  // Market cap: $1.23T / $45.6B / $789M
  function fmtMktCap(v) {
    if (!isNum(v)) return '—';
    var abs = Math.abs(v);
    if (abs >= 1e12) return '$' + (v / 1e12).toFixed(2) + 'T';
    if (abs >= 1e9)  return '$' + (v / 1e9).toFixed(2) + 'B';
    if (abs >= 1e6)  return '$' + (v / 1e6).toFixed(1) + 'M';
    return '$' + v.toLocaleString('en-US');
  }

  function fmtVol(v) {
    if (!isNum(v)) return '—';
    if (v >= 1e9) return (v / 1e9).toFixed(2) + 'B';
    if (v >= 1e6) return (v / 1e6).toFixed(1) + 'M';
    if (v >= 1e3) return (v / 1e3).toFixed(1) + 'K';
    return String(v);
  }

  // Index points, yields and exchange rates are not prices in a currency.
  function isPoints(sym) { return /^\^|=X$/.test(sym) || sym === 'DX-Y.NYB'; }
  function ccySym(q) {
    if (isPoints(q.symbol)) return '';
    return CCY[q.currency] || (q.currency ? q.currency + ' ' : '');
  }

  /* ---------------------- Freshness, per instrument ------------------
     Every quote carries its own last-trade time (q.time, unix seconds),
     its source and Yahoo's market state, and q.live says whether the last
     refresh cycle actually updated it. A row that missed the cycle is
     dimmed and says so instead of passing an old price off as live. */

  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function fmtTradeTime(t) {
    if (!isNum(t)) return '—';
    var d = new Date(t * 1000);
    var hh = String(d.getUTCHours()).padStart(2, '0');
    var mm = String(d.getUTCMinutes()).padStart(2, '0');
    return d.getUTCDate() + ' ' + MON[d.getUTCMonth()] + ' ' + hh + ':' + mm + ' UTC';
  }

  function stateLabel(st) {
    var m = { REGULAR: 'open', PRE: 'pre-market', PREPRE: 'pre-market', POST: 'after hours',
              POSTPOST: 'after hours', CLOSED: 'closed' };
    return st ? (m[st] || st.toLowerCase()) : 'state n/a';
  }

  function freshness(q) {
    return 'Last price ' + fmtTradeTime(q.time) + ' · ' + (q.source || 'Yahoo Finance') +
      ' (delayed) · market ' + stateLabel(q.state) +
      (q.stale ? ' · NOT UPDATED in the last refresh' : '');
  }

  function clsOf(v) { return !isNum(v) ? 'flat' : (v > 0 ? 'up' : v < 0 ? 'dn' : 'flat'); }

  /* --------------------------- DOM helpers --------------------------- */

  function $(id) { return document.getElementById(id); }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }

  // Subtle superscript "S" for snapshot-only symbols (no live feed)
  function snapMarkEl() {
    var sup = el('sup', 'snap-mark', 'S');
    sup.title = 'snapshot — no live feed';
    return sup;
  }

  /* --------------------------- Sparklines ---------------------------- */

  // Small inline sparkline (SVG string — numeric data only, safe to inject)
  function sparklineSVG(points, w, h, stroke) {
    if (!points || points.length < 2) return '';
    w = w || 60; h = h || 18;
    var min = Math.min.apply(null, points);
    var max = Math.max.apply(null, points);
    var span = (max - min) || 1;
    var pad = 1.5;
    var iw = w - pad * 2, ih = h - pad * 2;
    var step = iw / (points.length - 1);
    var path = points.map(function (p, i) {
      var x = pad + i * step;
      var y = pad + ih - ((p - min) / span) * ih;
      return (i === 0 ? 'M' : 'L') + x.toFixed(1) + ' ' + y.toFixed(1);
    }).join('');
    var col = stroke || (points[points.length - 1] >= points[0] ? '#00C176' : '#FF4D4D');
    return '<svg class="sparkcell" viewBox="0 0 ' + w + ' ' + h + '" width="' + w + '" height="' + h +
      '" aria-hidden="true"><path d="' + path + '" fill="none" stroke="' + col +
      '" stroke-width="1.2" stroke-linejoin="round" stroke-linecap="round"/></svg>';
  }

  // Big selectable chart with axis labels, min/max and last value.
  // range: '1M' (default, daily closes) | '1Y' (weekly closes).
  function bigChartSVG(points, quote, range) {
    var is1Y = range === '1Y';
    var xLabel = is1Y
      ? '1Y · ' + points.length + ' weekly closes'
      : '1M · ' + points.length + ' daily closes';
    var ariaLabel = (is1Y ? '1 year weekly closes chart' : '1 month daily closes chart') + ' (' + xLabel + ')';
    var W = 720, H = 200, padL = 54, padR = 112, padT = 18, padB = 24;
    var iw = W - padL - padR, ih = H - padT - padB;
    var min = Math.min.apply(null, points);
    var max = Math.max.apply(null, points);
    var span = (max - min) || 1;
    var step = iw / (points.length - 1);

    function X(i) { return padL + i * step; }
    function Y(p) { return padT + ih - ((p - min) / span) * ih; }

    var up = points[points.length - 1] >= points[0];
    var col = up ? '#00C176' : '#FF4D4D';

    var path = points.map(function (p, i) {
      return (i === 0 ? 'M' : 'L') + X(i).toFixed(1) + ' ' + Y(p).toFixed(1);
    }).join('');

    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + ariaLabel + '">';

    // gridlines + y labels (min, mid, max)
    [min, (min + max) / 2, max].forEach(function (v) {
      var y = Y(v);
      s += '<line x1="' + padL + '" y1="' + y + '" x2="' + (W - padR) + '" y2="' + y +
           '" stroke="#1E1E1E" stroke-width="1"/>';
      s += '<text x="' + (padL - 6) + '" y="' + (y + 4) + '" fill="#5C5C5C" font-size="10" ' +
           'font-family="inherit" text-anchor="end">' + fmtPrice(v) + '</text>';
    });

    // min / max markers
    var iMin = points.indexOf(min), iMax = points.indexOf(max);
    s += '<circle cx="' + X(iMin) + '" cy="' + Y(min) + '" r="2.5" fill="#FF4D4D"/>';
    s += '<circle cx="' + X(iMax) + '" cy="' + Y(max) + '" r="2.5" fill="#00C176"/>';
    s += '<text x="' + X(iMin) + '" y="' + Math.min(Y(min) + 14, H - 4) + '" fill="#FF4D4D" font-size="10" ' +
         'font-family="inherit" text-anchor="middle">MIN ' + fmtPrice(min) + '</text>';
    s += '<text x="' + X(iMax) + '" y="' + Math.max(Y(max) - 8, 10) + '" fill="#00C176" font-size="10" ' +
         'font-family="inherit" text-anchor="middle">MAX ' + fmtPrice(max) + '</text>';

    // the line + area hint
    s += '<path d="' + path + ' L' + X(points.length - 1).toFixed(1) + ' ' + (padT + ih) +
         ' L' + X(0).toFixed(1) + ' ' + (padT + ih) + ' Z" fill="' + col + '" opacity="0.07"/>';
    s += '<path d="' + path + '" fill="none" stroke="' + col + '" stroke-width="1.6" ' +
         'stroke-linejoin="round" stroke-linecap="round"/>';

    // last value marker
    var last = points[points.length - 1];
    s += '<circle cx="' + X(points.length - 1) + '" cy="' + Y(last) + '" r="3" fill="' + col + '"/>';
    s += '<text x="' + (W - padR + 6) + '" y="' + (Y(last) + 4) + '" fill="' + col + '" font-size="11" ' +
         'font-weight="bold" font-family="inherit">LAST ' + fmtPrice(last) + '</text>';

    // The range (1M or 1Y, and how many closes) is in the accessible label and
    // on the range buttons; drawn at the bottom it collided with the MIN marker.

    s += '</svg>';
    return s;
  }

  /* --------------------------- Clocks -------------------------------- */

  var CLOCKS = [
    { id: 'clk-utc', tz: 'UTC' },
    { id: 'clk-ny',  tz: 'America/New_York' },
    { id: 'clk-mad', tz: 'Europe/Madrid' },
    { id: 'clk-tyo', tz: 'Asia/Tokyo' }
  ];

  var clockFmt = {};
  CLOCKS.forEach(function (c) {
    try {
      clockFmt[c.id] = new Intl.DateTimeFormat('en-GB', {
        hour: '2-digit', minute: '2-digit', second: '2-digit',
        hour12: false, timeZone: c.tz
      });
    } catch (e) {
      clockFmt[c.id] = null;
    }
  });

  function tickClocks() {
    var now = new Date();
    CLOCKS.forEach(function (c) {
      var node = $(c.id);
      if (!node) return;
      if (clockFmt[c.id]) {
        node.textContent = clockFmt[c.id].format(now);
      } else {
        // Fallback: UTC only arithmetic
        node.textContent = now.toISOString().substr(11, 8);
      }
    });
  }

  /* --------------------------- Ticker tape --------------------------- */

  function buildTape() {
    var track = $('tape-track');
    track.textContent = '';
    var half = document.createDocumentFragment();

    Object.keys(DATA.quotes).forEach(function (sym) {
      var q = DATA.quotes[sym];
      var item = el('span', 'tape-item');
      item.setAttribute('role', 'button');
      item.setAttribute('tabindex', '0');
      item.dataset.sym = sym;
      var symSpan = el('span', 'tape-sym', sym);
      if (isSnapshotOnly(sym)) symSpan.appendChild(snapMarkEl());
      item.appendChild(symSpan);
      item.appendChild(el('span', 'tape-px', ccySym(q) + fmtPrice(q.price)));
      item.appendChild(el('span', clsOf(q.chgPct), fmtChgPct(q.chgPct)));
      half.appendChild(item);
    });

    // Duplicate for seamless -50% loop (clone BEFORE appending: a fragment
    // is emptied by appendChild)
    var half2 = half.cloneNode(true);
    track.appendChild(half);
    track.appendChild(half2);
  }

  function setTapePaused(p) {
    tapePaused = p;
    document.querySelector('.tape-wrap').classList.toggle('paused', p);
    var btn = $('tape-btn');
    btn.setAttribute('aria-pressed', String(p));
    btn.innerHTML = p ? '&#9654;' : '&#10074;&#10074;';
  }

  /* --------------------------- Quote tables -------------------------- */

  function quoteRow(q) {
    var tr = el('tr', q.stale ? 'stale' : null);
    tr.dataset.sym = q.symbol;
    tr.setAttribute('tabindex', '0');
    tr.title = ((q.name || '').trim() || q.symbol) + ' · ' + freshness(q);
    var symTd = el('td', 'sym', q.symbol);
    if (isSnapshotOnly(q.symbol)) symTd.appendChild(snapMarkEl());
    tr.appendChild(symTd);
    tr.appendChild(el('td', 'name', (q.name || '').trim() || '—'));
    tr.appendChild(el('td', 'px', fmtPrice(q.price)));
    tr.appendChild(el('td', 'chg ' + clsOf(q.chgPct), fmtChgPct(q.chgPct)));
    var sparkTd = el('td', 'r sparkcol');
    if (DATA.sparklines[q.symbol]) {
      sparkTd.innerHTML = sparklineSVG(DATA.sparklines[q.symbol]);
    } else {
      sparkTd.textContent = '·';
      sparkTd.classList.add('dim');
    }
    tr.appendChild(sparkTd);
    return tr;
  }

  function renderGroupTable(tbodyId, symbols) {
    var tbody = document.querySelector('#' + tbodyId + ' tbody');
    tbody.textContent = '';
    symbols.forEach(function (sym) {
      var q = DATA.quotes[sym];
      if (q) tbody.appendChild(quoteRow(q));
    });
  }

  /* --------------------------- Movers -------------------------------- */

  function moverRow(q) {
    var tr = el('tr');
    tr.dataset.sym = q.symbol;
    tr.setAttribute('tabindex', '0');
    tr.title = ((q.name || '').trim() || q.symbol) + ' · ' + ccySym(q) + fmtPrice(q.price);
    var mSymTd = el('td', 'sym', q.symbol);
    if (isSnapshotOnly(q.symbol)) mSymTd.appendChild(snapMarkEl());
    tr.appendChild(mSymTd);
    tr.appendChild(el('td', 'chg ' + clsOf(q.chgPct), fmtChgPct(q.chgPct)));
    return tr;
  }

  // Levels whose rise is not a gain for holders (fear gauge, yield, dollar,
  // exchange rate) are not "movers" in the gainers/losers sense.
  var NOT_MOVERS = { '^VIX': 1, '^TNX': 1, 'DX-Y.NYB': 1, 'EURUSD=X': 1 };

  function renderMovers() {
    var all = Object.keys(DATA.quotes).map(function (k) { return DATA.quotes[k]; })
      .filter(function (q) { return isNum(q.chgPct) && !NOT_MOVERS[q.symbol]; });
    var sorted = all.slice().sort(function (a, b) { return b.chgPct - a.chgPct; });
    // A gainer has to be up and a loser down: on a broad rally there may be fewer than five of either.
    var up = sorted.filter(function (q) { return q.chgPct > 0; }).slice(0, 5);
    var dn = sorted.filter(function (q) { return q.chgPct < 0; }).slice(-5).reverse();
    var upT = $('movers-up'), dnT = $('movers-dn');
    upT.textContent = ''; dnT.textContent = '';
    up.forEach(function (q) { upT.appendChild(moverRow(q)); });
    dn.forEach(function (q) { dnT.appendChild(moverRow(q)); });
  }

  /* --------------------------- Macro --------------------------------- */

  function renderMacro() {
    var tbody = document.querySelector('#tbl-macro tbody');
    tbody.textContent = '';
    var order = ['USA', 'CHN', 'JPN', 'DEU', 'GBR', 'IND'];
    order.forEach(function (c) {
      var m = DATA.macro[c];
      if (!m) return;
      var tr = el('tr');
      tr.appendChild(el('td', null, c));
      ['2025', '2026', '2027'].forEach(function (yr) {
        var v = m.gdp ? m.gdp[yr] : null;
        tr.appendChild(el('td', 'r', isNum(v) ? v.toFixed(1) : '—'));
      });
      var cpi = m.cpi ? m.cpi['2026'] : null;
      tr.appendChild(el('td', 'r', isNum(cpi) ? cpi.toFixed(1) : '—'));
      tbody.appendChild(tr);
    });
  }

  /* --------------------------- Chart widget -------------------------- */

  function renderChartButtons() {
    var wrap = $('chart-btns');
    wrap.textContent = '';
    CHART_SYMBOLS.forEach(function (c) {
      var b = el('button', null, c.label);
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(c.sym === selectedChart));
      b.dataset.sym = c.sym;
      b.addEventListener('click', function () {
        selectedChart = c.sym;
        renderChart();
      });
      wrap.appendChild(b);
    });
  }

  function renderChart() {
    var title = $('chart-title');
    if (title) {
      title.textContent = chartRange === '1Y' ? 'CHART · 1Y WEEKLY CLOSES' : 'CHART · 1M DAILY CLOSES';
    }
    var body = $('chart-body');
    var meta = $('chart-meta');
    var pts;
    if (chartRange === '1Y') {
      if (!HISTORY) {
        // Lazy one-time load of the 1Y weekly series
        body.textContent = 'Loading 1Y series…';
        meta.textContent = '';
        loadHistory();
        syncChartButtons();
        return;
      }
      pts = HISTORY.series ? HISTORY.series[selectedChart] : null;
    } else {
      pts = DATA.sparklines[selectedChart];
    }
    var q = DATA.quotes[selectedChart];
    $('chart-tag').textContent = (q ? q.symbol : selectedChart);
    if (!pts || pts.length < 2) {
      body.textContent = 'No ' + chartRange + ' series available for ' + selectedChart;
      meta.textContent = '';
      syncChartButtons();
      return;
    }
    body.innerHTML = bigChartSVG(pts, q, chartRange);

    meta.textContent = '';
    var first = pts[0], last = pts[pts.length - 1];
    var min = Math.min.apply(null, pts), max = Math.max.apply(null, pts);
    var periodChg = ((last - first) / first) * 100;
    var items = [
      ['SYMBOL', selectedChart],
      ['LAST', (q ? ccySym(q) : '') + fmtPrice(last)],
      [chartRange + ' Δ', (periodChg >= 0 ? '+' : '') + periodChg.toFixed(2) + '%'],
      ['MIN', fmtPrice(min)],
      ['MAX', fmtPrice(max)]
    ];
    if (chartRange === '1Y' && HISTORY && HISTORY.asOf) items.push(['AS OF', HISTORY.asOf]);
    items.forEach(function (kv) {
      var span = el('span');
      span.appendChild(document.createTextNode(kv[0] + ' '));
      span.appendChild(el('b', null, kv[1]));
      meta.appendChild(span);
    });

    syncChartButtons();
  }

  function syncChartButtons() {
    // sync selected state on symbol buttons
    Array.prototype.forEach.call($('chart-btns').children, function (b) {
      b.setAttribute('aria-selected', String(b.dataset.sym === selectedChart));
    });
    // sync selected state on range toggle
    Array.prototype.forEach.call($('chart-range').children, function (b) {
      b.setAttribute('aria-selected', String(b.dataset.range === chartRange));
    });
  }

  // Lazy, one-time loader for data/history_1y.json (weekly closes)
  function loadHistory() {
    if (HISTORY || historyLoading) return;
    historyLoading = true;
    fetch('data/history_1y.json')
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (j) {
        if (!j || !j.series || typeof j.series !== 'object') throw new Error('bad payload');
        HISTORY = j;
        if (chartRange === '1Y') renderChart();
      })
      .catch(function () {
        var body = $('chart-body');
        if (chartRange === '1Y') body.textContent = '1Y series unavailable (data/history_1y.json failed to load)';
      })
      .then(function () { historyLoading = false; });
  }

  /* --------------------------- Articles (RSS) ------------------------- */

  var MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
                      'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  // "Tue, 08 Sep 2026 09:00:00 GMT" -> "8 Sep 26"
  function fmtArticleDate(d) {
    var t = new Date(d);
    if (isNaN(t.getTime())) return '';
    return t.getUTCDate() + ' ' + MONTHS_SHORT[t.getUTCMonth()] + ' ' +
           String(t.getUTCFullYear()).slice(2);
  }

  // The source JSON keeps some titles entity-encoded; decode for display.
  function decodeEntities(s) {
    return String(s || '')
      .replace(/&#(\d+);/g, function (m, d) { return String.fromCodePoint(Number(d)); })
      .replace(/&#x([0-9a-fA-F]+);/g, function (m, h) { return String.fromCodePoint(parseInt(h, 16)); })
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'");
  }

  // Feed endpoint derived from quotesEndpoint: "/api/quotes" -> "/api/feed".
  // Returns null when no derivable feed exists (pure snapshot / Finnhub mode).
  function feedUrl() {
    var ep = endpointUrl();
    if (!ep || ep.indexOf('/api/quotes') === -1) return null;
    return ep.replace('/api/quotes', '/api/feed');
  }

  function renderArticles() {
    var ul = $('articles-list');
    var foot = $('articles-foot');
    ul.textContent = '';
    if (!ARTICLES || !ARTICLES.articles || ARTICLES.articles.length === 0) {
      ul.appendChild(el('li', 'articles-empty', 'No articles available'));
      return;
    }
    ARTICLES.articles.forEach(function (a) {
      if (!a || !a.title || !a.url) return;
      var li = el('li', 'article');
      var link = el('a', 'article-title', decodeEntities(a.title));
      link.href = a.url;
      li.appendChild(link);
      var metaRow = el('div', 'article-meta');
      if (a.category) metaRow.appendChild(el('span', 'article-cat', decodeEntities(a.category)));
      var date = fmtArticleDate(a.date);
      if (date) metaRow.appendChild(el('span', 'article-date', date));
      li.appendChild(metaRow);
      ul.appendChild(li);
    });
    if (foot) {
      foot.textContent = (ARTICLES.source || 'aicapitalwire.com') + ' · ' +
        ARTICLES.articles.length + ' articles';
    }
  }

  // Local snapshot of the feed (always available, rendered at boot)
  function loadArticles() {
    return fetch('data/articles.json')
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (j) {
        if (!j || !Array.isArray(j.articles)) throw new Error('bad payload');
        ARTICLES = j;
        renderArticles();
      })
      .catch(function () {
        var foot = $('articles-foot');
        if (foot) foot.textContent = 'data/articles.json failed to load';
      });
  }

  // Live refresh from the integration endpoint (/api/feed). On any failure
  // the local JSON already rendered stays in place.
  function refreshArticles() {
    var url = feedUrl();
    if (!url) return Promise.resolve(false);
    return fetch(url, { cache: 'no-store' })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (j) {
        if (!j || !Array.isArray(j.articles) || j.articles.length === 0) {
          throw new Error('bad payload');
        }
        ARTICLES = j;
        renderArticles();
        return true;
      })
      .catch(function () { return false; });
  }

  /* --------------------- Proprietary widgets (v5) -------------------
     DAILY BRIEF · ACW GPR GAUGE · AI CAPEX TRACKER ·
     DE-DOLLARIZATION MONITOR · MARKET WIRE
     All render client-side from data/*.json, SVG hand-built, no libs. */

  var GPR = null;    // parsed data/gpr.json
  var CAPEX = null;  // parsed data/capex.json
  var COFER = null;  // parsed data/cofer.json
  var NEWS = null;   // parsed data/news.json
  var BRIEF = null;  // parsed data/brief.json

  function loadJSON(url) {
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }

  /* 1. DAILY BRIEF ---------------------------------------------------- */

  function renderBrief() {
    var body = $('brief-body');
    body.textContent = '';
    if (!BRIEF || !Array.isArray(BRIEF.lines) || BRIEF.lines.length === 0) {
      body.appendChild(el('div', 'brief-line dim', 'data/brief.json unavailable'));
      return;
    }
    $('brief-title').textContent = BRIEF.title || 'DAILY BRIEF';
    BRIEF.lines.forEach(function (ln, i) {
      var row = el('div', 'brief-line');
      row.appendChild(el('span', 'brief-prefix', '>'));
      row.appendChild(el('span', 'brief-n', String(i + 1)));
      row.appendChild(document.createTextNode(' ' + ln));
      body.appendChild(row);
    });
    $('brief-foot').textContent = BRIEF.methodology_note || '';
  }

  function loadBrief() {
    return loadJSON('data/brief.json').then(function (j) {
      BRIEF = j;
      renderBrief();
    }).catch(function () {
      $('brief-body').textContent = 'data/brief.json failed to load';
    });
  }

  /* 2. ACW GPR GAUGE ----------------------------------------------------
     Component "percentile" = position of the current value inside its
     1-year weekly min-max range (0-100) — the gauge methodology in
     gpr.json ("percentile of the 1-year range"). Current value = live
     price when a live feed is active, snapshot price otherwise; ITA_REL
     has no live feed and is always the last ITA/^GSPC ratio point.
     gauge = Σ weight × percentile. Recomputed on every live cycle and
     on every WS trade. */

  var GPR_BANDS = [
    { max: 25, label: 'CALM', color: '#00C176' },
    { max: 45, label: 'LOW', color: '#79A63B' },
    { max: 65, label: 'ELEVATED', color: '#F28C00' },
    { max: 85, label: 'HIGH', color: '#F86C00' },
    { max: 101, label: 'EXTREME', color: '#FF4D4D' }
  ];

  function gprBand(v) {
    for (var i = 0; i < GPR_BANDS.length; i++) {
      if (v < GPR_BANDS[i].max) return GPR_BANDS[i];
    }
    return GPR_BANDS[GPR_BANDS.length - 1];
  }

  // Percentile rank: the share of the year's weekly readings below today's
  // value (ties count half). 70 means higher than 70% of the past year.
  // The same function runs on the server for the daily brief.
  function rangePctile(series, val) {
    if (!series.length) return 50;
    var below = 0, equal = 0;
    series.forEach(function (v) {
      if (v < val) below++;
      else if (v === val) equal++;
    });
    return (below + equal / 2) / series.length * 100;
  }

  function computeGpr() {
    if (!GPR || !DATA) return null;
    var s = GPR.series, w = GPR.weights;
    var comps = [
      { key: '^VIX', label: 'VIX' },
      { key: 'BZ=F', label: 'BRENT' },
      { key: 'ITA_REL', label: 'DEF/SPX' },
      { key: 'GC=F', label: 'GOLD' },
      { key: 'DX-Y.NYB', label: 'DXY' }
    ];
    var out = [];
    var gauge = 0, wsum = 0;
    comps.forEach(function (c) {
      var series, cur;
      if (c.key === 'ITA_REL') {
        if (!Array.isArray(s.ITA) || !Array.isArray(s['^GSPC'])) return;
        series = s.ITA.map(function (v, i) { return v / s['^GSPC'][i]; });
        cur = series[series.length - 1];
      } else {
        series = s[c.key];
        if (!Array.isArray(series) || series.length < 2) return;
        var q = DATA.quotes[c.key];
        cur = (q && isNum(q.price)) ? q.price : series[series.length - 1];
      }
      // Today's reading is part of the comparison window but not of the
      // history it's ranked against.
      var p = rangePctile(series.slice(0, -1), cur);
      var wt = isNum(w[c.key]) ? w[c.key] : 0;
      out.push({ key: c.key, label: c.label, pct: p, weight: wt, pts: wt * p });
      gauge += wt * p;
      wsum += wt;
    });
    if (wsum > 0 && Math.abs(wsum - 1) > 1e-9) gauge = gauge / wsum;
    return { gauge: gauge, comps: out };
  }

  // Semicircular gauge SVG (0-100): 5 colored band arcs, needle, value.
  function gaugeSVG(gauge) {
    var W = 220, H = 132, cx = 110, cy = 112, r = 86;
    function pt(angleDeg, rad) {
      var a = angleDeg * Math.PI / 180;
      return [cx + rad * Math.cos(a), cy - rad * Math.sin(a)];
    }
    function arc(v0, v1) { // values 0..100 map to 180..0 degrees
      var p0 = pt(180 - v0 * 1.8, r), p1 = pt(180 - v1 * 1.8, r);
      return 'M' + p0[0].toFixed(1) + ' ' + p0[1].toFixed(1) +
             ' A' + r + ' ' + r + ' 0 ' + ((v1 - v0) > 50 ? 1 : 0) + ' 1 ' +
             p1[0].toFixed(1) + ' ' + p1[1].toFixed(1);
    }
    var band = gprBand(gauge);
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="ACW GPR gauge ' +
            gauge.toFixed(0) + ' of 100 (' + band.label + ')">';
    var bounds = [0, 25, 45, 65, 85, 100];
    for (var i = 0; i < GPR_BANDS.length; i++) {
      s += '<path d="' + arc(bounds[i], bounds[i + 1]) + '" fill="none" stroke="' +
           GPR_BANDS[i].color + '" stroke-width="12" opacity="0.85"/>';
    }
    [0, 50, 100].forEach(function (v) {
      var p = pt(180 - v * 1.8, r + 11);
      s += '<text x="' + p[0].toFixed(1) + '" y="' + (p[1] + 4).toFixed(1) +
           '" fill="#5C5C5C" font-size="9" font-family="inherit" text-anchor="middle">' + v + '</text>';
    });
    var np = pt(180 - Math.max(0, Math.min(100, gauge)) * 1.8, r - 24);
    s += '<line x1="' + cx + '" y1="' + cy + '" x2="' + np[0].toFixed(1) + '" y2="' + np[1].toFixed(1) +
         '" stroke="' + band.color + '" stroke-width="2.5" stroke-linecap="round"/>';
    s += '<circle cx="' + cx + '" cy="' + cy + '" r="4.5" fill="' + band.color + '"/>';
    s += '<text class="gpr-value" x="' + cx + '" y="' + (cy - 32) + '" fill="' + band.color +
         '" font-size="26" font-weight="bold" font-family="inherit" text-anchor="middle">' +
         gauge.toFixed(0) + '</text>';
    s += '<text x="' + cx + '" y="' + (cy - 16) + '" fill="#5C5C5C" font-size="9" ' +
         'font-family="inherit" text-anchor="middle">/ 100</text>';
    s += '</svg>';
    return s;
  }

  function renderGpr() {
    var box = $('gpr-gauge');
    if (!GPR) {
      box.textContent = 'data/gpr.json failed to load';
      return;
    }
    var res = computeGpr();
    if (!res || res.comps.length === 0) {
      box.textContent = 'GPR series unavailable';
      return;
    }
    var band = gprBand(res.gauge);
    box.innerHTML = gaugeSVG(res.gauge);
    var bandTag = $('gpr-band');
    bandTag.textContent = band.label;
    bandTag.style.color = band.color;
    bandTag.style.borderColor = band.color;

    var bars = $('gpr-bars');
    bars.textContent = '';
    res.comps.forEach(function (c) {
      var row = el('div', 'gpr-bar-row');
      row.appendChild(el('span', 'gb-label', c.label));
      var track = el('div', 'gpr-bar-track');
      var fill = el('div', 'gpr-bar-fill');
      fill.style.width = c.pct.toFixed(1) + '%';
      fill.style.background = c.pct < 45 ? '#00C176' : (c.pct < 65 ? '#F28C00' : '#FF4D4D');
      track.appendChild(fill);
      row.appendChild(track);
      var val = el('span', 'gb-val', c.pct.toFixed(0));
      val.title = 'Percentile ' + c.pct.toFixed(0) + ' × weight ' + Math.round(c.weight * 100) +
        '% = ' + c.pts.toFixed(1) + ' points';
      row.appendChild(val);
      row.appendChild(el('span', 'gb-pts', '+' + c.pts.toFixed(1)));
      bars.appendChild(row);
    });
    var sum = el('div', 'gpr-sum');
    sum.textContent = 'PCTL × WEIGHT = PTS · ' + res.comps.map(function (c) {
      return c.label + ' ' + c.pct.toFixed(0) + '×' + Math.round(c.weight * 100) + '%';
    }).join(' + ') + ' = ' + res.gauge.toFixed(1) + ' / 100';
    bars.appendChild(sum);

    var foot = $('gpr-foot');
    foot.textContent = '';
    foot.appendChild(document.createTextNode((GPR.methodology || '') + ' '));
    var a = el('a', null, 'READ: Geopolitical risk premium ↗');
    a.href = '/geopolitical-risk-premium-oil/';
    foot.appendChild(a);
  }

  function loadGpr() {
    return loadJSON('data/gpr.json').then(function (j) {
      if (!j || !j.series || !j.weights) throw new Error('bad payload');
      GPR = j;
      renderGpr();
    }).catch(function () {
      $('gpr-gauge').textContent = 'data/gpr.json failed to load';
    });
  }

  /* 3. HYPERSCALER CAPEX ---------------------------------------------------
     Microsoft + Alphabet + Meta, purchases of property and equipment from
     their 10-Q/10-K cash-flow statements, by calendar quarter (Microsoft's
     fiscal quarters are mapped to the calendar quarter they end in). The
     change shown is year on year, against the same quarter a year earlier,
     so seasonality doesn't pass for growth. Amazon and Nvidia sit apart, by
     fiscal year, each linked to its filing. */

  var CAPEX_QTRLY = ['MSFT', 'GOOGL', 'META'];
  var CAPEX_FY = ['AMZN', 'NVDA'];
  var CAPEX_COLORS = { MSFT: '#F28C00', GOOGL: '#00C176', META: '#D6D6D6' };
  var CAPEX_NOTE = {
    AMZN: 'Includes finance leases; not in the total',
    NVDA: 'Chip supplier, not a buyer; not in the total'
  };

  function capexQLabel(q) { // '2026-03-31' -> 'Q1-26' (calendar quarter of the period end)
    var mm = Number(q.slice(5, 7));
    return 'Q' + Math.ceil(mm / 3) + '-' + q.slice(2, 4);
  }

  // Calendar-quarter key, so 2026-03-31 and 2026-03-29 land on the same quarter.
  function capexKey(q) { return q.slice(0, 4) + '-Q' + Math.ceil(Number(q.slice(5, 7)) / 3); }

  function renderCapex() {
    var kpi = $('capex-kpi'), chart = $('capex-chart'), side = $('capex-side');
    if (!CAPEX || !CAPEX.companies) {
      kpi.textContent = 'Capex data unavailable';
      return;
    }
    var comps = CAPEX.companies;
    var maps = CAPEX_QTRLY.map(function (co) {
      var m = {};
      (comps[co] || []).forEach(function (r) { m[capexKey(r.q)] = r; });
      return m;
    });
    var common = Object.keys(maps[0]).filter(function (k) {
      return maps.every(function (m) { return m[k] && isNum(m[k].capexB); });
    }).sort();
    if (common.length === 0) {
      kpi.textContent = 'No quarter reported by all of MSFT, GOOGL and META yet';
      return;
    }
    function total(k) {
      return CAPEX_QTRLY.reduce(function (acc, co, i) { return acc + maps[i][k].capexB; }, 0);
    }

    var lastK = common[common.length - 1];
    var yoyK = (Number(lastK.slice(0, 4)) - 1) + lastK.slice(4);
    var tot = total(lastK);
    var lastEnd = maps[0][lastK].q;

    kpi.textContent = '';
    function kpiSpan(k, v, cls, title) {
      var span = el('span');
      if (title) span.title = title;
      span.appendChild(document.createTextNode(k + ' '));
      span.appendChild(el('b', cls || null, v));
      kpi.appendChild(span);
    }
    kpiSpan(capexQLabel(lastEnd) + ' · MSFT+GOOGL+META', '$' + tot.toFixed(1) + 'B',
      null, 'Calendar quarter ending ' + lastEnd + '. Sum of the three companies\u2019 purchases of property and equipment.');
    if (common.indexOf(yoyK) !== -1) {
      var prev = total(yoyK);
      var d = tot - prev;
      var dPct = prev > 0 ? (d / prev) * 100 : null;
      kpiSpan('YoY vs ' + capexQLabel(maps[0][yoyK].q),
        (d >= 0 ? '+' : '−') + '$' + Math.abs(d).toFixed(1) + 'B' +
        (isNum(dPct) ? ' (' + (d >= 0 ? '+' : '−') + Math.abs(dPct).toFixed(0) + '%)' : ''),
        d >= 0 ? 'up' : 'dn', 'Year on year: the same calendar quarter a year earlier.');
    }

    var shown = common.slice(-8);
    var W = 340, H = 172, padL = 30, padR = 6, padT = 16, padB = 20;
    var iw = W - padL - padR, ih = H - padT - padB;
    var maxV = 0;
    shown.forEach(function (k) {
      CAPEX_QTRLY.forEach(function (co, i) { maxV = Math.max(maxV, maps[i][k].capexB); });
    });
    maxV = Math.max(10, Math.ceil(maxV / 10) * 10);
    function Y(v) { return padT + ih - (v / maxV) * ih; }
    var n = shown.length, bw = Math.min(16, (iw / n - 6) / 3);
    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Quarterly capex, Microsoft, Alphabet and Meta, billions of dollars">';
    [0, maxV / 2, maxV].forEach(function (v) {
      svg += '<line x1="' + padL + '" y1="' + Y(v) + '" x2="' + (W - padR) + '" y2="' + Y(v) +
           '" stroke="#1E1E1E" stroke-width="1"/>';
      svg += '<text x="' + (padL - 4) + '" y="' + (Y(v) + 3) + '" fill="#5C5C5C" font-size="9" ' +
           'font-family="inherit" text-anchor="end">' + v + '</text>';
    });
    shown.forEach(function (k, qi) {
      var groupX = padL + (iw / n) * qi + ((iw / n) - 3 * bw) / 2;
      CAPEX_QTRLY.forEach(function (co, ci) {
        var r = maps[ci][k];
        var x = groupX + ci * bw;
        svg += '<rect x="' + x.toFixed(1) + '" y="' + Y(r.capexB).toFixed(1) + '" width="' + (bw - 2).toFixed(1) +
             '" height="' + (padT + ih - Y(r.capexB)).toFixed(1) + '" fill="' + CAPEX_COLORS[co] + '" opacity="0.9">' +
             '<title>' + co + ' · quarter ended ' + r.q + ' · $' + r.capexB.toFixed(2) + 'B' +
             (r.filed ? ' · filed ' + r.filed : '') + '</title></rect>';
      });
      var gx = padL + (iw / n) * qi + (iw / n) / 2;
      var qTot = total(k);
      svg += '<text x="' + gx.toFixed(1) + '" y="' + (Y(Math.max(maps[0][k].capexB, maps[1][k].capexB, maps[2][k].capexB)) - 4).toFixed(1) +
           '" fill="#D6D6D6" font-size="9" font-family="inherit" text-anchor="middle">' + qTot.toFixed(0) + '</text>';
      svg += '<text x="' + gx.toFixed(1) + '" y="' + (H - 5) + '" fill="#5C5C5C" font-size="9" ' +
           'font-family="inherit" text-anchor="middle">' + capexQLabel(maps[0][k].q) + '</text>';
    });
    svg += '</svg>';
    chart.innerHTML = svg;
    var legend = el('div', 'capex-legend');
    CAPEX_QTRLY.forEach(function (co, i) {
      var lg = el('a', 'lg');
      var last = maps[i][lastK];
      lg.href = last.url;
      lg.target = '_blank';
      lg.rel = 'noopener';
      lg.title = co + ' latest filing' + (last.filed ? ' (filed ' + last.filed + ')' : '') + ' on SEC EDGAR';
      var sw = el('span', 'sw');
      sw.style.background = CAPEX_COLORS[co];
      lg.appendChild(sw);
      lg.appendChild(document.createTextNode(co + ' ↗'));
      legend.appendChild(lg);
    });
    legend.appendChild(el('span', 'dim', 'Label = total of the three, $B'));
    chart.appendChild(legend);

    side.textContent = '';
    side.appendChild(el('div', 'cs-title', 'BY FISCAL YEAR'));
    CAPEX_FY.forEach(function (co) {
      var a = CAPEX.annual && CAPEX.annual[co];
      if (!a) return;
      var box = el('div', 'cs-fy');
      var head = el('a', 'cs-co', co + ' ↗');
      head.href = a.url;
      head.target = '_blank';
      head.rel = 'noopener';
      head.title = a.form + (a.filed ? ' filed ' + a.filed : '') + ' on SEC EDGAR';
      box.appendChild(head);
      box.appendChild(el('span', 'cs-val', '$' + a.capexB.toFixed(1) + 'B'));
      box.appendChild(el('span', 'cs-tag', 'FY ended ' + a.end));
      box.appendChild(el('span', 'cs-note', CAPEX_NOTE[co] || ''));
      side.appendChild(box);
    });

    var foot = $('capex-foot');
    if (foot) {
      foot.textContent = '';
      foot.appendChild(document.createTextNode(
        (CAPEX.source || 'SEC EDGAR') + ' · purchases of property & equipment · calendar quarters · as of ' +
        (CAPEX.asOf || '—') + ' · '));
      var rd = el('a', null, 'READ: AI inflection year ↗');
      rd.href = '/2026-the-ai-inflection-year-why-wedbush-nvidia-and-alphabet-are-all-saying-the-same-thing/';
      foot.appendChild(rd);
    }
  }

  function loadCapex() {
    return loadJSON('data/capex.json').then(function (j) {
      if (!j || !j.companies) throw new Error('bad payload');
      CAPEX = j;
      renderCapex();
    }).catch(function () {
      $('capex-kpi').textContent = 'Capex data unavailable';
    });
  }

  /* 4. DE-DOLLARIZATION MONITOR (IMF COFER) ----------------------------- */

  var COFER_LINES = [
    { name: 'USD', color: '#F28C00' },
    { name: 'EUR', color: '#8A8A8A' },
    { name: 'CNY', color: '#FF4D4D' }
  ];

  function qOrdinal(q) { // '2026-Q1' -> sortable number
    var m = /^(\d{4})-Q([1-4])$/.exec(q);
    return m ? Number(m[1]) * 4 + Number(m[2]) : null;
  }

  function renderCofer() {
    var kpi = $('cofer-kpi'), box = $('cofer-chart');
    if (!COFER || !COFER.series) {
      box.textContent = 'data/cofer.json failed to load';
      return;
    }
    var series = COFER.series;
    var oMin = Infinity, oMax = -Infinity, yMax = 0;
    COFER_LINES.forEach(function (L) {
      (series[L.name] || []).forEach(function (p) {
        var o = qOrdinal(p.q);
        if (o === null) return;
        oMin = Math.min(oMin, o);
        oMax = Math.max(oMax, o);
        yMax = Math.max(yMax, p.share);
      });
    });
    if (!(oMax > oMin)) {
      box.textContent = 'COFER series unavailable';
      return;
    }
    yMax = Math.max(10, Math.ceil(yMax / 10) * 10);

    var W = 560, H = 200, padL = 36, padR = 74, padT = 14, padB = 20;
    var iw = W - padL - padR, ih = H - padT - padB;
    function X(o) { return padL + ((o - oMin) / (oMax - oMin)) * iw; }
    function Y(v) { return padT + ih - (v / yMax) * ih; }

    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="IMF COFER reserve currency shares 2015 to 2026-Q1">';
    [0, yMax / 2, yMax].forEach(function (v) {
      s += '<line x1="' + padL + '" y1="' + Y(v) + '" x2="' + (W - padR) + '" y2="' + Y(v) +
           '" stroke="#1E1E1E" stroke-width="1"/>';
      s += '<text x="' + (padL - 5) + '" y="' + (Y(v) + 3) + '" fill="#5C5C5C" font-size="9" ' +
           'font-family="inherit" text-anchor="end">' + v + '</text>';
    });
    // x labels: first / last quarter
    s += '<text x="' + padL + '" y="' + (H - 5) + '" fill="#5C5C5C" font-size="9" font-family="inherit">2015-Q1</text>';
    s += '<text x="' + (W - padR) + '" y="' + (H - 5) + '" fill="#5C5C5C" font-size="9" ' +
         'font-family="inherit" text-anchor="end">' + (COFER.asOf || '2026-Q1') + '</text>';

    COFER_LINES.forEach(function (L) {
      var pts = (series[L.name] || []).filter(function (p) { return qOrdinal(p.q) !== null; });
      if (pts.length < 2) return;
      var d = pts.map(function (p, i) {
        return (i === 0 ? 'M' : 'L') + X(qOrdinal(p.q)).toFixed(1) + ' ' + Y(p.share).toFixed(1);
      }).join('');
      s += '<path d="' + d + '" fill="none" stroke="' + L.color + '" stroke-width="1.6" ' +
           'stroke-linejoin="round" stroke-linecap="round"/>';
      var lastP = pts[pts.length - 1];
      var lx = X(qOrdinal(lastP.q)), ly = Y(lastP.share);
      s += '<circle cx="' + lx.toFixed(1) + '" cy="' + ly.toFixed(1) + '" r="2.5" fill="' + L.color + '"/>';
      s += '<text x="' + (lx + 5).toFixed(1) + '" y="' + (ly + 3).toFixed(1) + '" fill="' + L.color +
           '" font-size="9" font-weight="bold" font-family="inherit">' + L.name + ' ' +
           lastP.share.toFixed(2) + '</text>';
    });
    s += '</svg>';
    box.innerHTML = s;

    // KPIs: USD now + delta in pp since first point, CNY now
    kpi.textContent = '';
    var usd = series.USD || [], cny = series.CNY || [];
    function kpiSpan(k, v, cls) {
      var span = el('span');
      span.appendChild(document.createTextNode(k + ' '));
      span.appendChild(el('b', cls || null, v));
      kpi.appendChild(span);
    }
    if (usd.length) {
      var first = usd[0], lastUsd = usd[usd.length - 1];
      var dpp = lastUsd.share - first.share;
      kpiSpan('USD ' + lastUsd.q, lastUsd.share.toFixed(2) + '%');
      kpiSpan('Δ SINCE ' + first.q,
        (dpp >= 0 ? '+' : '−') + Math.abs(dpp).toFixed(2) + 'pp', dpp >= 0 ? 'up' : 'dn');
    }
    if (cny.length) {
      var lastCny = cny[cny.length - 1];
      kpiSpan('CNY ' + lastCny.q, lastCny.share.toFixed(2) + '%');
    }
  }

  function loadCofer() {
    return loadJSON('data/cofer.json').then(function (j) {
      if (!j || !j.series) throw new Error('bad payload');
      COFER = j;
      renderCofer();
    }).catch(function () {
      $('cofer-chart').textContent = 'data/cofer.json failed to load';
    });
  }

  /* 5. MARKET WIRE ------------------------------------------------------ */

  function renderWire() {
    var ul = $('wire-list');
    ul.textContent = '';
    if (!NEWS || !Array.isArray(NEWS.news) || NEWS.news.length === 0) {
      ul.appendChild(el('li', 'dim', 'No wire items available'));
      return;
    }
    NEWS.news.forEach(function (n) {
      if (!n || !n.title || !n.url) return;
      var li = el('li');
      if (n.ticker) li.appendChild(el('span', 'wire-tag', '[' + n.ticker + ']'));
      var a = el('a', null, n.title);
      a.href = n.url;
      a.target = '_blank';
      a.rel = 'noopener';
      if (n.summary) a.title = n.summary; // tooltip with the summary
      li.appendChild(a);
      ul.appendChild(li);
    });
    $('wire-tag').textContent = NEWS.news.length + ' ITEMS';
    $('wire-foot').textContent = 'Yahoo Finance News · latest headlines per ticker · external links';
  }

  function loadWire() {
    return loadJSON('data/news.json').then(function (j) {
      NEWS = j;
      renderWire();
    }).catch(function () {
      $('wire-list').innerHTML = '<li class="dim">data/news.json failed to load</li>';
    });
  }

  // Loads are independent of each other; each failure degrades only its widget.
  /* 6. OFFICIAL DATA (FRED · ECB · CFTC · SEC Form 4) ----------------------
     Built server-side from the institutions' own releases. Each row keeps
     its own observation date and links to the series page, so a reader can
     check the number where it was published. */

  var OFFICIAL = null;

  function fmtNum(v, dp) {
    if (!isNum(v)) return '—';
    return v.toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
  }

  function dpOf(v) {
    var s = String(v);
    var i = s.indexOf('.');
    return i === -1 ? 0 : Math.min(4, s.length - i - 1);
  }

  function fmtDateShort(d) { // '2026-12-17' -> '17 Dec 26', '2026-11-01' (monthly) -> 'Nov 26'
    if (!d) return '—';
    var y = d.slice(2, 4), m = MON[Number(d.slice(5, 7)) - 1] || '';
    var day = Number(d.slice(8, 10));
    return (d.length === 7 || day === 1 ? '' : day + ' ') + m + ' ' + y;
  }

  function fmtCompact(v) {
    if (!isNum(v)) return '—';
    var a = Math.abs(v), sg = v < 0 ? '−' : '';
    if (a >= 1e9) return sg + '$' + (a / 1e9).toFixed(1) + 'B';
    if (a >= 1e6) return sg + '$' + (a / 1e6).toFixed(1) + 'M';
    if (a >= 1e3) return sg + '$' + (a / 1e3).toFixed(0) + 'k';
    return sg + '$' + a.toFixed(0);
  }

  function extLink(text, href, title) {
    var a = el('a', null, text);
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener';
    if (title) a.title = title;
    return a;
  }

  function renderOfficialMacro() {
    var tb = document.querySelector('#tbl-official tbody');
    tb.textContent = '';
    var rows = (OFFICIAL && OFFICIAL.macro) || [];
    if (!rows.length) {
      var tr0 = el('tr');
      var td0 = el('td', 'dim', 'Official series unavailable right now');
      td0.colSpan = 5;
      tr0.appendChild(td0);
      tb.appendChild(tr0);
      return;
    }
    var group = null;
    rows.forEach(function (r) {
      if (r.group !== group) {
        group = r.group;
        var gtr = el('tr', 'grp');
        var gtd = el('td', null, group);
        gtd.colSpan = 5;
        gtr.appendChild(gtd);
        tb.appendChild(gtr);
      }
      var dp = dpOf(r.value);
      var tr = el('tr');
      tr.title = r.label + ' · ' + r.source + ' · latest observation ' + r.date +
        (r.prevDate ? ' · previous ' + fmtNum(r.prev, dp) + ' on ' + r.prevDate : '');
      var nm = el('td', 'name off-name');
      nm.appendChild(extLink(r.label + ' ↗', r.url, r.source));
      tr.appendChild(nm);
      tr.appendChild(el('td', 'px', fmtNum(r.value, dp) + (r.unit === '%' ? '%' : '')));
      var ch = el('td', 'chg ' + clsOf(r.change), isNum(r.change) ? (r.change > 0 ? '+' : '') + fmtNum(r.change, dp) : '—');
      ch.title = 'Change vs previous release';
      tr.appendChild(ch);
      tr.appendChild(el('td', 'r dim', fmtDateShort(r.date)));
      var sp = el('td', 'r sparkcol');
      var pts = (r.history || []).map(function (o) { return o[1]; });
      if (pts.length > 2) sp.innerHTML = sparklineSVG(pts);
      tr.appendChild(sp);
      tb.appendChild(tr);
    });
  }

  function renderCot() {
    var tb = document.querySelector('#tbl-cot tbody');
    tb.textContent = '';
    var rows = (OFFICIAL && OFFICIAL.positioning) || [];
    rows.forEach(function (r) {
      var tr = el('tr');
      tr.title = r.who + ' net position (long minus short contracts) · report of ' + r.date +
        ' · open interest ' + fmtNum(r.openInterest, 0);
      var nm = el('td', 'name off-name');
      nm.appendChild(extLink(r.label, r.url, r.source));
      nm.appendChild(el('span', 'dim off-who', r.who));
      tr.appendChild(nm);
      tr.appendChild(el('td', 'px ' + clsOf(r.net), (r.net > 0 ? '+' : '') + fmtNum(r.net, 0)));
      tr.appendChild(el('td', 'chg ' + clsOf(r.netChange), isNum(r.netChange) ? (r.netChange > 0 ? '+' : '') + fmtNum(r.netChange, 0) : '—'));
      var pc = el('td', 'r', isNum(r.pctile) ? String(r.pctile) : '—');
      pc.title = 'Percentile rank of this week\'s net position against the past year';
      tr.appendChild(pc);
      var sp = el('td', 'r sparkcol');
      var pts = (r.history || []).map(function (o) { return o[1]; });
      if (pts.length > 2) sp.innerHTML = sparklineSVG(pts);
      tr.appendChild(sp);
      tb.appendChild(tr);
    });
    var d = rows.length ? rows[0].date : null;
    $('cot-foot').textContent = 'CFTC Commitments of Traders' + (d ? ' · positions as of ' + d + ' (Tuesday), published Friday' : '') +
      ' · NET = long − short contracts · Δ = vs prior week · PCTL = 1-year percentile rank';
  }

  function renderInsiders() {
    var ul = $('insider-list');
    ul.textContent = '';
    var ins = OFFICIAL && OFFICIAL.insiders;
    var trades = (ins && ins.trades) || [];
    if (!trades.length) {
      ul.appendChild(el('li', 'dim', ins ? 'No open-market insider buys or sells since ' + ins.since : 'Form 4 data unavailable'));
    }
    trades.forEach(function (t) {
      var li = el('li', 'ins-row');
      li.appendChild(el('span', 'wire-tag', '[' + t.ticker + ']'));
      li.appendChild(el('span', 'ins-side ' + (t.side === 'BUY' ? 'up' : 'dn'), t.side));
      var who = el('span', 'ins-who', t.owner + ' · ' + t.role);
      li.appendChild(who);
      var amt = el('span', 'ins-amt',
        fmtNum(t.shares, 0) + ' sh' + (isNum(t.price) ? ' @ $' + fmtNum(t.price, 2) : '') +
        (isNum(t.valueUSD) ? ' = ' + fmtCompact(t.valueUSD) : ''));
      li.appendChild(amt);
      var meta = el('span', 'ins-meta dim', fmtDateShort(t.date) + (t.plan10b5_1 ? ' · 10b5-1 plan' : ''));
      if (t.plan10b5_1) meta.title = 'Traded under a 10b5-1 plan, set up in advance: not a fresh decision.';
      li.appendChild(meta);
      li.appendChild(extLink('Form 4 ↗', t.url, 'Filed ' + t.filed + ' on SEC EDGAR'));
      ul.appendChild(li);
    });
    $('insider-tag').textContent = trades.length + ' TRADES';
    $('insider-foot').textContent = 'SEC EDGAR · Form 4 · open-market buys (P) and sells (S) only, since ' +
      ((ins && ins.since) || '—') + ' · ' + ((ins && ins.companies) || 0) + ' US-listed issuers checked';
  }

  function loadOfficial() {
    return loadJSON('data/official.json').then(function (j) {
      OFFICIAL = j;
      renderOfficialMacro();
      renderCot();
      renderInsiders();
      $('official-foot').textContent = (j.fredConfigured ? 'FRED (Federal Reserve Board, Treasury, BLS, BEA, EIA) · ' : '') +
        'ECB Data Portal · Eurostat · ' +
        'each row is dated to its latest release · built ' + (j.generatedUTC || '—');
    }).catch(function () {
      $('official-foot').textContent = 'Official data unavailable right now';
    });
  }

  /* AI INFRASTRUCTURE TRACKER ------------------------------------------
   * data/infra.json is the same file the tracker page reads. Each value is
   * linked to the document that states it; a field no document states reads
   * UNKNOWN rather than a guess. */

  var INFRA_STATUS = { anunciado: 'ANNOUNCED', en_construccion: 'BUILDING', operativo: 'OPERATING', pausado: 'PAUSED', cancelado: 'CANCELLED' };
  var INFRA_MONEY = { anuncio: 'ann.', compromiso: 'commit.', financiacion: 'fin.', gasto_ejecutado: 'spent' };
  var INFRA_MONEY_LONG = { anuncio: 'announced', compromiso: 'committed', financiacion: 'financing', gasto_ejecutado: 'spent' };
  var INFRA_SYM = { USD: '$', EUR: '€', GBP: '£' };

  function infraCell(text, d, cls) {
    var td = el('td', cls || null);
    if (!d || d.valor === null || d.valor === undefined || !d.fuente || !/^https?:\/\//.test(d.fuente.url || '')) {
      td.appendChild(el('span', 'dim', 'UNKNOWN'));
      return td;
    }
    td.appendChild(extLink(text, d.fuente.url, (d.fuente.emisor || '') + (d.fuente.fecha ? ' · ' + d.fuente.fecha : '') +
      (d.nota_en ? ' · ' + d.nota_en : '') +
      (d.tipo ? ' · ' + (INFRA_MONEY_LONG[d.tipo] || d.tipo) : '') +
      (d.historial && d.historial.length ? ' · changed ' + d.historial.length + '×, see the page' : '')));
    return td;
  }

  function infraPower(mw) {
    return mw >= 1000 ? (Math.round(mw / 100) / 10) + ' GW' : Math.round(mw) + ' MW';
  }

  function infraMoney(d) {
    var v = Number(d.valor), cur = d.moneda || 'USD';
    var s = v >= 1e9 ? (Math.round(v / 1e8) / 10) + 'B' : v >= 1e6 ? Math.round(v / 1e6) + 'M' : String(v);
    return (d.minimo ? '>' : '') + (INFRA_SYM[cur] || cur + ' ') + s + (d.tipo ? ' ' + (INFRA_MONEY[d.tipo] || d.tipo) : '');
  }

  function renderInfra(j) {
    var tb = document.querySelector('#tbl-infra tbody');
    tb.textContent = '';
    var names = {};
    (j.entidades || []).forEach(function (e) { names[e.id] = e.ticker ? e.nombre + ' (' + e.ticker + ')' : e.nombre; });
    var page = (j.pagina && j.pagina.en) || '/ai-infrastructure/';
    var rows = j.proyectos || [];
    if (!rows.length) {
      var tr0 = el('tr');
      var td0 = el('td', 'dim', 'No verified projects yet: a project appears once its documents have been opened and quoted.');
      td0.colSpan = 6;
      tr0.appendChild(td0);
      tb.appendChild(tr0);
    }
    rows.forEach(function (p) {
      var tr = el('tr');
      var nm = el('td', 'infra-name');
      var a = el('a', null, p.nombre);
      a.href = page + '#infra-' + p.id;
      a.title = 'Every field, its source, its history and the related companies';
      nm.appendChild(a);
      tr.appendChild(nm);
      tr.appendChild(infraCell(p.operador && p.operador.valor ? (names[p.operador.valor] || p.operador.valor) : '', p.operador));
      tr.appendChild(infraCell(p.ubicacion && p.ubicacion.valor ? (p.ubicacion.valor_en || p.ubicacion.valor) + (p.ubicacion.pais ? ', ' + p.ubicacion.pais : '') : '', p.ubicacion, 'infra-where'));
      tr.appendChild(infraCell(p.potencia_mw && p.potencia_mw.valor ? (p.potencia_mw.minimo ? '>' : '') + infraPower(p.potencia_mw.valor) : '', p.potencia_mw, 'r'));
      tr.appendChild(infraCell(p.inversion && p.inversion.valor ? infraMoney(p.inversion) : '', p.inversion, 'r'));
      tr.appendChild(infraCell(p.estado && p.estado.valor ? (INFRA_STATUS[p.estado.valor] || p.estado.valor) : '', p.estado));
      tb.appendChild(tr);
    });
    if (j.sintetico) {
      $('infra-tag').textContent = 'SYNTHETIC';
      $('infra-tag').title = 'Development fixture: not real projects or figures';
    }
    var foot = $('infra-foot');
    foot.textContent = (j.sintetico ? 'SYNTHETIC DEVELOPMENT DATA · ' : '') + rows.length + ' projects · issuers\u2019 documents only · ' +
      (j.actualizado ? 'updated ' + j.actualizado + ' · ' : '');
    var rd = el('a', null, 'FULL TRACKER: sources, history, related companies ↗');
    rd.href = page;
    foot.appendChild(rd);
  }

  function loadInfra() {
    return loadJSON('data/infra.json').then(renderInfra).catch(function () {
      $('infra-foot').textContent = 'Tracker data unavailable right now';
    });
  }

  function loadProprietaryWidgets() {
    loadBrief();
    loadGpr();
    loadCapex();
    loadInfra();
    loadCofer();
    loadWire();
    loadOfficial();
  }

  /* --------------------------- Heatmap ------------------------------- */

  function isEquity(sym, q) {
    if (q.group === 'INDICES') return false;
    if (sym.charAt(0) === '^') return false;       // rates / volatility indexes
    if (sym.indexOf('=') !== -1) return false;     // futures & FX
    if (sym.indexOf('.') !== -1) return false;     // e.g. DX-Y.NYB dollar index
    if (sym.indexOf('-USD') !== -1) return false;  // crypto
    return true;
  }

  function heatColor(chgPct) {
    if (!isNum(chgPct)) return '#262626';
    var t = Math.max(-3, Math.min(3, chgPct)) / 3; // -1..1
    var r, g, b;
    if (t >= 0) { // grey -> green
      r = Math.round(38 + (0 - 38) * t);
      g = Math.round(38 + (193 - 38) * t);
      b = Math.round(38 + (118 - 38) * t);
    } else {      // red -> grey
      var u = -t;
      r = Math.round(38 + (255 - 38) * u);
      g = Math.round(38 + (77 - 38) * u);
      b = Math.round(38 + (77 - 38) * u);
    }
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }

  function renderHeatmap() {
    var wrap = $('heatmap');
    wrap.textContent = '';
    Object.keys(DATA.quotes).forEach(function (sym) {
      var q = DATA.quotes[sym];
      if (!isEquity(sym, q)) return;
      var tile = el('div', 'tile');
      tile.dataset.sym = sym;
      tile.setAttribute('tabindex', '0');
      tile.setAttribute('role', 'button');
      tile.style.background = heatColor(q.chgPct);
      tile.title = sym + ' · ' + ((q.name || '').trim()) + ' · ' + fmtChgPct(q.chgPct);
      var symEl = el('span', 't-sym', sym);
      var chgEl = el('span', 't-chg', fmtChgPct(q.chgPct));
      // readable text over the tile
      var t = Math.max(-3, Math.min(3, q.chgPct || 0)) / 3;
      var fg = Math.abs(t) > 0.45 ? '#050505' : '#D6D6D6';
      symEl.style.color = fg; chgEl.style.color = fg;
      tile.appendChild(symEl);
      tile.appendChild(chgEl);
      wrap.appendChild(tile);
    });
  }

  /* --------------------------- Inspector ----------------------------- */

  function openInspector(sym) {
    var q = DATA.quotes[sym];
    if (!q) return;
    var body = $('inspector-body');
    body.textContent = '';

    body.appendChild(el('div', 'insp-name', (q.name || '').trim() || sym));
    body.appendChild(el('div', 'insp-sub',
      sym + ' · ' + (q.exchange || '—') + ' · ' + (q.currency || '') + ' · STATE: ' + (q.state || '—')));

    // Data feed provenance
    if (!q.proxy) {
      body.appendChild(el('div', 'insp-feed' + (q.stale ? ' stale' : ' live'), freshness(q)));
    } else if (q.live && q.proxy) {
      body.appendChild(el('div', 'insp-feed live', 'Live via ' + q.proxy + ' ETF proxy · Finnhub'));
    } else if (q.live) {
      body.appendChild(el('div', 'insp-feed live', 'Live · Finnhub'));
    } else {
      body.appendChild(el('div', 'insp-feed', 'Snapshot ' + DATA.asOf));
    }

    var pxRow = el('div', 'insp-px-row');
    pxRow.appendChild(el('span', 'insp-px', ccySym(q) + fmtPrice(q.price)));
    pxRow.appendChild(el('span', 'insp-chg ' + clsOf(q.chgPct),
      fmtChg(q.chg) + ' (' + fmtChgPct(q.chgPct) + ')'));
    body.appendChild(pxRow);

    var kv = el('table', 'kv');
    var rows = [
      ['OPEN', fmtPrice(q.open)],
      ['PREV CLOSE', fmtPrice(q.prevClose)],
      ['DAY LOW', fmtPrice(q.dayLow)],
      ['DAY HIGH', fmtPrice(q.dayHigh)],
      ['52W LOW', fmtPrice(q.w52Low)],
      ['52W HIGH', fmtPrice(q.w52High)],
      ['MARKET CAP', fmtMktCap(q.mktCap)],
      ['50 DMA', fmtPrice(q.fiftyDayAvg)],
      ['200 DMA', fmtPrice(q.twoHundredDayAvg)],
      ['VOLUME', fmtVol(q.volume)]
    ];
    rows.forEach(function (r) {
      var tr = el('tr');
      tr.appendChild(el('td', 'k', r[0]));
      tr.appendChild(el('td', null, r[1]));
      kv.appendChild(tr);
    });
    body.appendChild(kv);

    if (DATA.sparklines[sym]) {
      body.appendChild(el('div', 'insp-spark-title', '1M DAILY CLOSES'));
      var sv = el('div');
      sv.innerHTML = bigChartSVG(DATA.sparklines[sym], q);
      body.appendChild(sv);
    }

    showPanel('inspector');
  }

  /* --------------------------- Data status --------------------------- */

  function renderDataStatus() {
    var body = $('datastatus-body');
    body.textContent = '';

    var tbl = el('table', 'kv ds-tbl');
    var hd = el('tr');
    ['SYM', 'LAST PRICE (UTC)', 'MARKET', 'STATUS'].forEach(function (h) { hd.appendChild(el('td', 'k', h)); });
    tbl.appendChild(hd);
    Object.keys(DATA.quotes).forEach(function (sym) {
      var q = DATA.quotes[sym];
      var tr = el('tr', q.stale ? 'stale' : null);
      tr.appendChild(el('td', 'sym', sym));
      tr.appendChild(el('td', null, fmtTradeTime(q.time)));
      tr.appendChild(el('td', null, stateLabel(q.state)));
      tr.appendChild(el('td', q.stale ? 'dn' : 'up', q.stale ? 'NOT UPDATED' : 'OK'));
      tbl.appendChild(tr);
    });

    var adapters = [
      { name: 'YAHOO FINANCE', role: 'quotes — delayed, refreshed every ' + liveRefreshSeconds() + ' s' },
      { name: 'IMF WEO', role: 'macro forecasts — GDP / CPI / unemployment' }
    ];
    adapters.forEach(function (a) {
      var box = el('div', 'adapter');
      box.appendChild(el('span', 'a-name', a.name));
      box.appendChild(el('span', 'a-role', a.role));
      var line = el('div');
      line.appendChild(el('span', 'a-ok', '● OK'));
      line.appendChild(document.createTextNode(' — as of ' + DATA.asOf));
      box.appendChild(line);
      body.appendChild(box);
    });

    var prov = el('div', 'provenance');
    prov.appendChild(el('b', null, 'PROVENANCE'));
    prov.appendChild(el('p', null, 'Board built ' + (DATA.generatedUTC || '—') +
      ' from delayed Yahoo Finance data, then refreshed in place. Times below are each instrument\'s last trade.'));
    (DATA.sources || []).forEach(function (s) {
      prov.appendChild(el('p', null, '· ' + s));
    });
    prov.appendChild(el('p', null, 'Instruments: ' + Object.keys(DATA.quotes).length +
      ' quotes · ' + Object.keys(DATA.sparklines).length + ' series · ' +
      Object.keys(DATA.macro).length + ' macro countries.'));
    body.appendChild(prov);
    body.appendChild(tbl);
  }

  /* --------------------------- Panels -------------------------------- */

  function showPanel(id) {
    ['inspector', 'datastatus'].forEach(function (p) {
      $(p).hidden = (p !== id);
    });
  }

  function togglePanel(id) {
    if ($(id).hidden) showPanel(id);
    else $(id).hidden = true;
  }

  function closePanels() {
    ['inspector', 'datastatus'].forEach(function (p) { $(p).hidden = true; });
  }

  /* --------------------------- Events -------------------------------- */

  function onSymbolActivate(target) {
    var sym = target && target.dataset ? target.dataset.sym : null;
    if (sym && DATA && DATA.quotes[sym]) openInspector(sym);
  }

  function bindEvents() {
    // Delegated clicks: table rows, heatmap tiles, tape items
    document.addEventListener('click', function (e) {
      var t = e.target.closest('[data-sym]');
      if (t) onSymbolActivate(t);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && e.target.closest) {
        var t = e.target.closest('[data-sym]');
        if (t && (t.tagName === 'TR' || t.classList.contains('tile') || t.classList.contains('tape-item'))) {
          onSymbolActivate(t);
        }
      }
    });

    $('tape-btn').addEventListener('click', function () { setTapePaused(!tapePaused); });

    // Chart range toggle (1M snapshot sparklines / 1Y weekly history)
    Array.prototype.forEach.call($('chart-range').children, function (b) {
      b.addEventListener('click', function () {
        if (chartRange === b.dataset.range) return;
        chartRange = b.dataset.range;
        if (DATA) renderChart();
      });
    });

    // Page Visibility: pause the live-refresh timer and the tape animation
    // while the tab is hidden; resume with an immediate cycle on return.
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        if (liveTimer) { clearInterval(liveTimer); liveTimer = null; }
        document.body.classList.add('tab-hidden');
      } else {
        document.body.classList.remove('tab-hidden');
        if (liveStarted && !liveTimer) {
          refreshLive();
          liveTimer = setInterval(refreshLive, liveRefreshSeconds() * 1000);
        }
      }
    });

    Array.prototype.forEach.call(document.querySelectorAll('.panel-close'), function (b) {
      b.addEventListener('click', function () { $(b.dataset.close).hidden = true; });
    });

    // Global shortcuts
    document.addEventListener('keydown', function (e) {
      if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
      switch (e.key) {
        case 't': case 'T': setTapePaused(!tapePaused); break;
        case 'j': case 'J': togglePanel('inspector'); break;
        case 'd': case 'D': togglePanel('datastatus'); break;
        case 'Escape': closePanels(); break;
      }
    });
  }

  /* --------------------------- Boot ---------------------------------- */

  // Quotes-driven widgets (safe to re-render on every live refresh)
  function renderMarketData() {
    buildTape();
    renderGroupTable('tbl-indices', DATA.groups.INDICES || []);
    renderGroupTable('tbl-ai', DATA.groups.AI_SEMIS || []);
    renderGroupTable('tbl-defense', DATA.groups.DEFENSE || []);
    renderGroupTable('tbl-energy', DATA.groups.ENERGY_MACRO || []);
    renderMovers();
    renderHeatmap();
  }

  function renderAll() {
    $('snapshot-badge').textContent = 'DELAYED · AS OF ' + DATA.generatedUTC;
    $('about-asof').textContent = DATA.asOf;
    $('about-gen').textContent = DATA.generatedUTC || '—';
    var srcUl = $('about-sources');
    srcUl.textContent = '';
    (DATA.sources || []).forEach(function (s) { srcUl.appendChild(el('li', null, s)); });

    renderMarketData();
    renderMacro();
    renderChartButtons();
    renderChart();
    renderDataStatus();
  }

  /* --------------------- Finnhub WebSocket (v5) -------------------------

     When a Finnhub key is configured AND Finnhub is the active live source
     (no working quotesEndpoint), the terminal upgrades from REST polling to
     the Finnhub trade WebSocket:

       wss://ws.finnhub.io?token=KEY   ·   {"type":"subscribe","symbol":...}

     Design decision (SPEC v5 §6): while the socket is OPEN the timer cycle
     SKIPS fetchLiveCycle() entirely — the WS covers every symbol in
     LIVE_MAP (US equities direct, ETF proxies for indices/futures,
     BINANCE:BTCUSDT, OANDA:EUR_USD), so per-symbol REST polling is
     redundant. refreshArticles() still runs on the timer, and a timer tick
     re-renders the aggregate widgets (movers/heatmap) from the
     WS-maintained quotes. chg/chgPct are computed vs prevClose (snapshot /
     last REST merge). Fallback: if the socket closes or errors, wsActive
     flips to false, the badge reverts to "LIVE · FINNHUB · Ns", REST
     polling resumes on the next timer cycle, and a WS reconnect is
     retried every 15s. */

  var ws = null;                // active WebSocket (or null)
  var wsActive = false;         // socket is open and subscribed
  var wsConnecting = false;     // a connection attempt is in flight
  var wsReconnectTimer = null;  // pending reconnect setTimeout handle
  var FH_TO_SYM = {};           // Finnhub symbol -> snapshot symbol
  LIVE_MAP.forEach(function (m) { FH_TO_SYM[m.fh] = m.sym; });

  function ensureWS() {
    if (wsActive || wsConnecting || ws) return;
    if (!liveKey() || liveSource !== 'finnhub') return;
    if (typeof WebSocket === 'undefined') return;
    wsConnecting = true;
    var sock;
    try {
      sock = new WebSocket('wss://ws.finnhub.io?token=' + encodeURIComponent(liveKey()));
    } catch (e) {
      wsConnecting = false;
      scheduleWSReconnect();
      return;
    }
    ws = sock;
    sock.onopen = function () {
      wsConnecting = false;
      wsActive = true;
      LIVE_MAP.forEach(function (m) {
        try { sock.send(JSON.stringify({ type: 'subscribe', symbol: m.fh })); } catch (e) {}
      });
      setBadgeLive({ ok: 1, source: 'finnhub' }); // badge -> LIVE · FINNHUB WS
    };
    sock.onmessage = function (ev) { onWSMessage(ev); };
    sock.onerror = function () { /* onclose follows — handled there */ };
    sock.onclose = function () {
      ws = null;
      wsActive = false;
      wsConnecting = false;
      if (liveSource === 'finnhub') {
        // Fallback: badge back to polling mode; REST resumes next cycle.
        setBadgeLive({ ok: 1, source: 'finnhub' });
        scheduleWSReconnect();
      }
    };
  }

  function scheduleWSReconnect() {
    if (wsReconnectTimer) return;
    wsReconnectTimer = setTimeout(function () {
      wsReconnectTimer = null;
      if (liveStarted && liveKey() && liveSource === 'finnhub') ensureWS();
    }, 15000);
  }

  // Transient green/red flash on a symbol's cells (~600ms, CSS animation).
  function flashSymbol(sym, delta) {
    var q = DATA && DATA.quotes[sym];
    if (!q) return;
    var flash = delta > 0 ? 'flash-up' : delta < 0 ? 'flash-dn' : null;
    // Quote tables + movers (rows keyed by data-sym)
    Array.prototype.forEach.call(
      document.querySelectorAll('tr[data-sym="' + sym + '"]'),
      function (tr) {
        Array.prototype.forEach.call(tr.children, function (td) {
          var isPx = td.classList.contains('px');
          var isChg = td.classList.contains('chg');
          if (isPx) td.textContent = fmtPrice(q.price);
          if (isChg) {
            td.textContent = fmtChgPct(q.chgPct);
            td.classList.remove('up', 'dn', 'flat');
            td.classList.add(clsOf(q.chgPct));
          }
          if (flash && (isPx || isChg)) {
            td.classList.remove('flash-up', 'flash-dn');
            void td.offsetWidth; // restart the CSS animation
            td.classList.add(flash);
            setTimeout(function () { td.classList.remove(flash); }, 650);
          }
        });
      }
    );
    // Ticker tape items (text only — no flash on the moving tape)
    Array.prototype.forEach.call(
      document.querySelectorAll('.tape-item[data-sym="' + sym + '"]'),
      function (item) {
        var px = item.querySelector('.tape-px');
        if (px) px.textContent = ccySym(q) + fmtPrice(q.price);
        var chg = item.querySelector('.up, .dn, .flat');
        if (chg) {
          chg.textContent = fmtChgPct(q.chgPct);
          chg.classList.remove('up', 'dn', 'flat');
          chg.classList.add(clsOf(q.chgPct));
        }
      }
    );
  }

  function onWSMessage(ev) {
    var msg;
    try { msg = JSON.parse(ev.data); } catch (e) { return; }
    if (!msg || msg.type !== 'trade' || !Array.isArray(msg.data)) return;
    var touched = false;
    msg.data.forEach(function (t) {
      var sym = FH_TO_SYM[t.s];
      if (!sym || !DATA || !DATA.quotes[sym] || !isNum(t.p)) return;
      var q = DATA.quotes[sym];
      var prev = q.price;
      q.price = t.p;
      if (isNum(q.prevClose) && q.prevClose > 0) {
        q.chg = t.p - q.prevClose;
        q.chgPct = (q.chg / q.prevClose) * 100;
      }
      q.live = true;
      q.feed = 'finnhub';
      flashSymbol(sym, isNum(prev) ? t.p - prev : 0);
      touched = true;
    });
    if (touched) renderGpr(); // gauge recomputes with live prices
  }

  /* --------------------------- Live refresh -------------------------- */

  // Same-origin quotes endpoint (e.g. Next.js /api/quotes backed by Yahoo).
  // Response: { asOf, fetchedAt, source, quotes: { SYM: {price, chg, chgPct,
  // open, dayHigh, dayLow, prevClose, state} } } — partial quotes merged over
  // the snapshot. All symbols come DIRECT (no ETF proxies, no "S" marks).
  function fetchEndpointCycle() {
    return fetch(endpointUrl(), { cache: 'no-store' })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (j) {
        if (!j || !j.quotes || typeof j.quotes !== 'object') {
          throw new Error('bad payload');
        }
        var ok = 0;
        Object.keys(DATA.quotes).forEach(function (sym) { DATA.quotes[sym].stale = true; });
        Object.keys(j.quotes).forEach(function (sym) {
          var t = j.quotes[sym];
          var q = DATA.quotes[sym];
          if (!q || !t || !isNum(t.price)) return;
          // Merge live fields over the snapshot (keep name/exchange/mktCap/…)
          q.price = t.price;
          q.chg = isNum(t.chg) ? t.chg : null;
          q.chgPct = isNum(t.chgPct) ? t.chgPct : null;
          q.dayHigh = isNum(t.dayHigh) ? t.dayHigh : null;
          q.dayLow = isNum(t.dayLow) ? t.dayLow : null;
          q.open = isNum(t.open) ? t.open : null;
          q.prevClose = isNum(t.prevClose) ? t.prevClose : null;
          if (typeof t.state === 'string' && t.state) q.state = t.state;
          if (isNum(t.time)) q.time = t.time;
          q.source = 'Yahoo Finance';
          q.live = true;
          q.stale = false;
          q.feed = 'endpoint';
          delete q.proxy;
          ok++;
        });
        if (ok === 0) throw new Error('no usable quotes');
        return ok;
      });
  }

  // One Finnhub quote call per mapped symbol; each failure is isolated so
  // the affected symbol simply keeps its snapshot value.
  function fetchLiveCycle() {
    var key = liveKey();
    var jobs = LIVE_MAP.map(function (m) {
      var url = 'https://finnhub.io/api/v1/quote?symbol=' + encodeURIComponent(m.fh) +
                '&token=' + encodeURIComponent(key);
      return fetch(url)
        .then(function (r) {
          if (!r.ok) throw new Error('HTTP ' + r.status);
          return r.json();
        })
        .then(function (j) {
          // Finnhub returns {c,d,dp,h,l,o,pc,t}; all-zero payloads mean no data
          if (!j || !isNum(j.c) || (j.c === 0 && !isNum(j.pc))) {
            throw new Error('bad payload');
          }
          return { map: m, q: j };
        });
    });
    return Promise.allSettled(jobs).then(function (results) {
      var ok = 0;
      results.forEach(function (res) {
        if (res.status !== 'fulfilled') return;
        var m = res.value.map, j = res.value.q;
        var q = DATA.quotes[m.sym];
        if (!q) return;
        // Merge live fields over the snapshot (keep name/exchange/mktCap/…)
        q.price = j.c;
        q.chg = isNum(j.d) ? j.d : null;
        q.chgPct = isNum(j.dp) ? j.dp : null;
        q.dayHigh = isNum(j.h) ? j.h : null;
        q.dayLow = isNum(j.l) ? j.l : null;
        q.open = isNum(j.o) ? j.o : null;
        q.prevClose = isNum(j.pc) ? j.pc : null;
        q.live = true;
        q.feed = 'finnhub';
        if (m.proxy) q.proxy = m.proxy;
        ok++;
      });
      return ok;
    });
  }

  function setBadgeLive(res) {
    var badge = $('snapshot-badge');
    var total = DATA ? Object.keys(DATA.quotes).length : 0;
    if (res.ok > 0 && res.source === 'endpoint') {
      var full = res.ok >= Math.ceil(total * 0.9);
      // Say when Wall Street is shut: on a weekend the board shows Friday's close, not live prices.
      var spx = DATA.quotes['^GSPC'];
      var shut = spx && spx.state && spx.state !== 'REGULAR' && spx.state !== 'PRE' && spx.state !== 'POST';
      var closeDay = shut && isNum(spx.time)
        ? new Date(spx.time * 1000).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'America/New_York' }).toUpperCase()
        : '';
      badge.textContent = !full
        ? 'PARTIAL · ' + res.ok + '/' + total + ' UPDATED · ' + liveRefreshSeconds() + 's'
        : shut
          ? 'US MARKET CLOSED · LAST CLOSE ' + closeDay + ' · ' + res.ok + '/' + total + ' FEEDS'
          : 'DELAYED · ' + res.ok + '/' + total + ' UPDATED · ' + liveRefreshSeconds() + 's';
      badge.title = full
        ? 'Delayed quotes from Yahoo Finance, refreshed every ' + liveRefreshSeconds() + ' s. Press D for each instrument\'s time and source.'
        : (total - res.ok) + ' instruments were not updated in the last refresh and are dimmed. Press D for details.';
      badge.classList.remove('badge-failed');
      badge.classList.toggle('badge-live', full);
      badge.classList.toggle('badge-partial', !full);
    } else if (res.ok > 0) {
      badge.textContent = wsActive
        ? 'LIVE · FINNHUB WS'
        : 'LIVE · FINNHUB · ' + liveRefreshSeconds() + 's';
      badge.classList.remove('badge-failed');
      badge.classList.add('badge-live');
    } else {
      badge.textContent = 'REFRESH FAILED · PRICES AS OF ' + (DATA ? DATA.generatedUTC : '—');
      badge.classList.remove('badge-live');
      badge.classList.add('badge-failed');
    }
  }

  // Source priority: quotesEndpoint -> Finnhub (fallback) -> snapshot.
  function runSourceChain() {
    var ep = endpointUrl();
    var first = ep
      ? fetchEndpointCycle().then(
          function (ok) { return { ok: ok, source: 'endpoint' }; },
          function () { return { ok: 0, source: null }; }
        )
      : Promise.resolve({ ok: 0, source: null });
    return first.then(function (res) {
      if (res.ok > 0 || !liveKey()) return res;
      return fetchLiveCycle().then(
        function (ok) { return { ok: ok, source: ok > 0 ? 'finnhub' : null }; },
        function () { return { ok: 0, source: null }; }
      );
    });
  }

  function refreshLive() {
    if (!DATA) return Promise.resolve({ ok: 0, source: null });
    refreshArticles(); // best-effort feed refresh (keeps local JSON on failure)
    if (wsActive && liveSource === 'finnhub') {
      // WebSocket push active: REST polling is suspended for Finnhub
      // symbols (the socket covers the full LIVE_MAP — see WS section).
      // The timer tick only re-renders aggregates (movers/heatmap) from
      // the WS-maintained quotes.
      renderMarketData();
      setBadgeLive({ ok: 1, source: 'finnhub' });
      return Promise.resolve({ ok: 1, source: 'finnhub' });
    }
    return runSourceChain().then(function (res) {
      liveSource = res.source;
      setBadgeLive(res);
      if (res.ok > 0) {
        renderMarketData();
        renderGpr(); // gauge recomputes with the merged live prices
      }
      if (typeof renderDataStatus === 'function') renderDataStatus();
      if (res.source === 'finnhub') ensureWS(); // upgrade polling -> WS push
      var bootEl = $('boot');
      bootEl.textContent = 'ACW://TERMINAL READY · ' + Object.keys(DATA.quotes).length +
        ' INSTRUMENTS · ' + (res.ok > 0
          ? (res.source === 'endpoint'
              ? 'AUTO-REFRESH (' + res.ok + ' DELAYED FEEDS · ' + endpointUrl() + ')'
              : 'LIVE MODE (' + res.ok + '/' + LIVE_MAP.length + ' FEEDS OK · FINNHUB)')
          : 'LIVE FAILED · SNAPSHOT MODE');
      bootEl.classList.toggle('error', res.ok === 0);
      bootEl.classList.toggle('ready', res.ok > 0);
      return res;
    }).catch(function () {
      liveSource = null;
      setBadgeLive({ ok: 0, source: null });
      return { ok: 0, source: null };
    });
  }

  function startLive() {
    liveStarted = true;
    refreshLive();
    if (!document.hidden) {
      liveTimer = setInterval(refreshLive, liveRefreshSeconds() * 1000);
    }
  }

  function boot() {
    tickClocks();
    setInterval(tickClocks, 1000);
    bindEvents();
    loadArticles(); // RSS widget renders from local JSON (independent of quotes)

    fetch('data/market_snapshot.json')
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + r.statusText);
        return r.json();
      })
      .then(function (json) {
        DATA = json;
        // Initial source guess (updated after the first refresh cycle):
        // drives the "S" snapshot marks on the first render in Finnhub mode.
        liveSource = endpointUrl() ? 'endpoint' : (liveKey() ? 'finnhub' : null);
        renderAll();
        loadProprietaryWidgets(); // v5 widgets: brief, GPR gauge, capex, COFER, wire
        var boot = $('boot');
        boot.textContent = 'ACW://TERMINAL READY · ' +
          Object.keys(DATA.quotes).length + ' INSTRUMENTS · SNAPSHOT MODE';
        boot.classList.add('ready');
        if (endpointUrl() || liveKey()) startLive();
      })
      .catch(function (err) {
        var e = $('load-error');
        e.hidden = false;
        $('load-error-detail').textContent = String(err);
        var boot = $('boot');
        boot.textContent = 'ACW://TERMINAL ERROR · DATA LOAD FAILED';
        boot.classList.add('error');
      });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

})();
