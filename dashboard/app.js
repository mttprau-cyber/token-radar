// Token Radar radar-3: renders window.RADAR into the board.
// Everything shown comes from data.js, written by main.ts from the sealed
// snapshot: the fitted board, the live list and the set-aside list. The
// page never fetches and never recomputes a value — the numbers on screen
// are the numbers in board.json, so a screenshot and the code agree.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;

  var state = { q: '', lane: '', cat: '', wl: false, sort: 'rank', dir: 1, selected: null };

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

  function money(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function pct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(1) + '%';
  }
  function age(n) {
    if (n === null || n === undefined) return 'unknown';
    if (n >= 365) return (n / 365).toFixed(1) + 'y';
    return Math.round(n) + 'd';
  }
  function el(id) { return document.getElementById(id); }
  function node(tag, cls, s) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    n.textContent = s;
    return n;
  }

  function readHash() {
    var p = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    if (p.get('q')) state.q = p.get('q');
    if (p.get('lane')) state.lane = p.get('lane');
    if (p.get('cat')) state.cat = p.get('cat');
    if (p.get('wl')) state.wl = p.get('wl') === '1';
    if (p.get('sort')) state.sort = p.get('sort');
    if (p.get('p')) state.selected = p.get('p');
  }
  function writeHash() {
    var p = new URLSearchParams();
    if (state.q) p.set('q', state.q);
    if (state.lane) p.set('lane', state.lane);
    if (state.cat) p.set('cat', state.cat);
    if (state.wl) p.set('wl', '1');
    if (state.sort !== 'rank') p.set('sort', state.sort);
    if (state.selected) p.set('p', state.selected);
    var next = p.toString();
    var url = next ? '#' + next : window.location.pathname;
    if (window.location.hash.replace(/^#/, '') !== next) history.replaceState(null, '', url);
  }

  function sortKey(r, k) {
    if (k === 'rank') return r.rank || 0;
    if (k === 'name') return (r.name || '').toLowerCase();
    if (k === 'category') return (r.category || '').toLowerCase();
    if (k === 'lane') return r.lane || '';
    if (k === 'tvl') return r.tvl_usd || 0;
    if (k === 'growth') return r.change_7d === null || r.change_7d === undefined ? -999 : r.change_7d;
    if (k === 'age') return r.age_days === null || r.age_days === undefined ? -1 : r.age_days;
    if (k === 'odds') return r.odds_pct || 0;
    if (k === 'implied') return r.implied_value_usd || 0;
    return 0;
  }
  function cmpVals(a, b) {
    if (typeof a === 'string') return a < b ? -1 : a > b ? 1 : 0;
    return a - b;
  }

  function visibleRows() {
    var rows = DATA.rows.slice();
    var q = state.q.trim().toLowerCase();
    if (q) rows = rows.filter(function (r) {
      return (r.name || '').toLowerCase().indexOf(q) >= 0 || (r.slug || '').toLowerCase().indexOf(q) >= 0;
    });
    if (state.lane) rows = rows.filter(function (r) { return r.lane === state.lane; });
    if (state.cat) rows = rows.filter(function (r) { return (r.category || '') === state.cat; });
    if (state.wl) rows = rows.filter(function (r) { return r.lane === 'watchlist'; });
    var key = state.sort;
    var dir = key === 'rank' ? 1 : state.dir;
    rows.sort(function (a, b) { return cmpVals(sortKey(a, key), sortKey(b, key)) * dir; });
    return rows;
  }

  function renderHead() {
    el('meta').textContent = 'Snapshot ' + DATA.as_of + ' · ' + DATA.source + ' · floor ' + money(DATA.floor_usd) + '.';
    var f = DATA.fit;
    var cards = [
      ['Protocols', String(DATA.counts.protocols), 'in the snapshot'],
      ['Watchlist', String(DATA.counts.watchlist), 'at or above the floor'],
      ['Board rows', String(DATA.counts.board), 'ranked pre-token'],
      ['Live set aside', String(DATA.counts.live), 'tokens already trading'],
      ['Held-out, random', '×' + f.random.factor.toFixed(2), 'median error, 80/20'],
      ['Held-out, by time', '×' + f.time.factor.toFixed(2), 'median error, older-to-newer']
    ];
    var box = el('kpis');
    box.innerHTML = '';
    cards.forEach(function (c) {
      var d = document.createElement('div');
      d.className = 'kpi';
      d.appendChild(node('span', null, c[0]));
      d.appendChild(node('strong', null, c[1]));
      d.appendChild(node('em', null, c[2]));
      box.appendChild(d);
    });
    el('tally').textContent = DATA.counts.board + ' on the board + ' + DATA.counts.live + ' already trading + ' +
      DATA.counts.setAside + ' set aside = ' + DATA.counts.protocols + '.';
  }

  function fillCats() {
    var cats = {};
    DATA.rows.forEach(function (r) { if (r.category) cats[r.category] = true; });
    var sel = el('cat');
    Object.keys(cats).sort().forEach(function (c) {
      var o = document.createElement('option');
      o.value = c;
      o.textContent = c;
      sel.appendChild(o);
    });
  }

  function renderBoard() {
    var rows = visibleRows();
    var body = el('rows');
    body.innerHTML = '';
    rows.slice(0, 100).forEach(function (r) {
      var tr = document.createElement('tr');
      if (state.selected === r.slug) tr.className = 'sel';
      tr.addEventListener('click', function () { pick(r.slug); });
      tr.appendChild(node('td', 'num', String(r.rank)));
      var nameCell = document.createElement('td');
      nameCell.appendChild(node('div', 'nm', r.name));
      nameCell.appendChild(node('div', 'sl', r.slug));
      tr.appendChild(nameCell);
      tr.appendChild(node('td', null, r.category || '—'));
      var laneCell = document.createElement('td');
      laneCell.appendChild(node('span', 'tag' + (r.lane === 'watchlist' ? ' watch' : ''), r.lane));
      tr.appendChild(laneCell);
      tr.appendChild(node('td', 'num', money(r.tvl_usd)));
      tr.appendChild(node('td', 'num ' + ((r.change_7d || 0) >= 0 ? 'up' : 'down'), pct(r.change_7d)));
      tr.appendChild(node('td', 'num', age(r.age_days)));
      tr.appendChild(node('td', 'num', r.odds_pct + '%'));
      tr.appendChild(node('td', 'num', money(r.implied_value_usd)));
      body.appendChild(tr);
    });
    el('count').textContent = rows.length + ' protocol' + (rows.length === 1 ? '' : 's') +
      (rows.length > 100 ? ' — showing the first 100' : '') + '.';
    document.querySelectorAll('#board th').forEach(function (th) {
      var k = th.getAttribute('data-k');
      var label = th.textContent.replace(/ [▲▼]$/, '');
      th.textContent = label + (state.sort === k ? (state.dir === -1 ? ' ▼' : ' ▲') : '');
    });
  }

  function renderDetail() {
    var box = el('detail');
    box.innerHTML = '';
    var row = null;
    if (state.selected) {
      for (var i = 0; i < DATA.rows.length; i++) {
        if (DATA.rows[i].slug === state.selected) { row = DATA.rows[i]; break; }
      }
    }
    if (!row) {
      box.appendChild(node('p', 'hint', 'Click a row to see its model, its odds and its farm plan.'));
      return;
    }
    var head = document.createElement('div');
    head.appendChild(node('h2', null, '#' + row.rank + ' ' + row.name));
    var tags = document.createElement('p');
    tags.appendChild(node('span', 'tag', row.slug));
    tags.appendChild(document.createTextNode(' '));
    if (row.category) { tags.appendChild(node('span', 'tag', row.category)); tags.appendChild(document.createTextNode(' ')); }
    tags.appendChild(node('span', 'tag' + (row.lane === 'watchlist' ? ' watch' : ''), row.lane + ' lane'));
    head.appendChild(tags);
    box.appendChild(head);

    var grid = document.createElement('div');
    grid.className = 'grid';
    var cells = [
      ['Implied value', money(row.implied_value_usd)],
      ['Multiple', row.model.multiple.toFixed(3) + '× TVL'],
      ['TVL', money(row.tvl_usd)],
      ['7-day change', pct(row.change_7d)],
      ['Age', age(row.age_days)],
      ['Launch odds', row.odds_pct + '%'],
      ['Chains', (row.chains || []).join(', ') || '—'],
      ['Listed', row.listed_at || 'unknown']
    ];
    cells.forEach(function (c) {
      var cell = document.createElement('div');
      cell.className = 'cell';
      cell.appendChild(node('span', null, c[0]));
      cell.appendChild(node('strong', null, c[1]));
      grid.appendChild(cell);
    });
    box.appendChild(grid);

    var m = row.model;
    box.appendChild(node('p', 'terms',
      'Model (log10): TVL term ' + m.tvl_term.toFixed(3) + ' · growth term ' + m.growth_term.toFixed(3) +
      ' · age term ' + m.age_term.toFixed(3) + ' · chain term ' + m.chain_term.toFixed(3) +
      ' · sum ' + m.log_implied.toFixed(3) + ' = ' + money(row.implied_value_usd) + '. ' +
      'Odds ' + row.odds_pct + '% from the category token rate, decayed with age — shown, not folded into the value.'));
    box.appendChild(node('h3', null, 'How to farm it'));
    var ol = document.createElement('ol');
    (row.farm_steps || []).forEach(function (s, i) {
      var li = document.createElement('li');
      if (i === row.farm_steps.length - 1) {
        var b = document.createElement('b');
        b.textContent = s;
        li.appendChild(b);
      } else {
        li.textContent = s;
      }
      ol.appendChild(li);
    });
    box.appendChild(ol);
  }

  function renderSide() {
    var live = el('liverows');
    live.innerHTML = '';
    DATA.live.slice(0, 20).forEach(function (r) {
      var tr = document.createElement('tr');
      var nameCell = document.createElement('td');
      nameCell.appendChild(node('div', 'nm', r.name));
      nameCell.appendChild(node('div', 'sl', r.slug));
      tr.appendChild(nameCell);
      tr.appendChild(node('td', null, r.category || '—'));
      tr.appendChild(node('td', 'num', money(r.tvl_usd)));
      tr.appendChild(node('td', 'num', money(r.mcap_usd)));
      tr.appendChild(node('td', 'num ' + ((r.change_7d || 0) >= 0 ? 'up' : 'down'), pct(r.change_7d)));
      live.appendChild(tr);
    });
    var sa = el('sarows');
    sa.innerHTML = '';
    DATA.setAside.forEach(function (r) {
      var tr = document.createElement('tr');
      var nameCell = document.createElement('td');
      nameCell.appendChild(node('div', 'nm', r.name));
      nameCell.appendChild(node('div', 'sl', r.slug));
      tr.appendChild(nameCell);
      tr.appendChild(node('td', null, r.category || '—'));
      tr.appendChild(node('td', 'num', money(r.tvl_usd)));
      tr.appendChild(node('td', null, r.reason));
      sa.appendChild(tr);
    });
  }

  function render() {
    renderHead();
    renderBoard();
    renderDetail();
    el('q').value = state.q;
    el('lane').value = state.lane;
    el('cat').value = state.cat;
    el('wl').checked = state.wl;
    el('sort').value = state.sort;
    writeHash();
    window.__radarReady = true;
  }

  function pick(slug) {
    state.selected = state.selected === slug ? null : slug;
    render();
    if (state.selected) el('detail').scrollIntoView({ block: 'nearest' });
  }

  readHash();
  fillCats();
  renderSide();
  renderHead();

  el('q').addEventListener('input', function (e) { state.q = e.target.value; renderBoard(); writeHash(); });
  el('lane').addEventListener('change', function (e) { state.lane = e.target.value; renderBoard(); writeHash(); });
  el('cat').addEventListener('change', function (e) { state.cat = e.target.value; renderBoard(); writeHash(); });
  el('wl').addEventListener('change', function (e) { state.wl = e.target.checked; renderBoard(); writeHash(); });
  el('sort').addEventListener('change', function (e) {
    state.sort = e.target.value;
    state.dir = state.sort === 'name' || state.sort === 'category' || state.sort === 'lane' ? 1 : -1;
    renderBoard();
    writeHash();
  });
  document.querySelectorAll('#board th').forEach(function (th) {
    th.addEventListener('click', function () {
      var k = th.getAttribute('data-k');
      if (state.sort === k) state.dir = -state.dir;
      else { state.sort = k; state.dir = k === 'name' || k === 'category' || k === 'lane' ? 1 : -1; }
      renderBoard();
      writeHash();
    });
  });

  render();
})();
