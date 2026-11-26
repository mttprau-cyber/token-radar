// Token Radar's dashboard. It reads window.RADAR (written beside dashboard/
// by main.ts) and renders the ranked board: sortable, searchable, filterable
// by category and chain, with a detail view per protocol that shows the
// model's own inputs and the protocol's farm plan. No network: every byte
// shown here comes from data.js.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;

  var state = { q: '', category: 'all', chain: 'all', tab: 'pre', sort: 'implied', dir: -1, selected: null };

  var money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return money.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }

  // The radar-2 model, recomputed in the page so the code and the board's
  // numbers are visibly the same arithmetic: TVL x 0.30, a growth factor,
  // a maturity factor over four years, and a small reach factor per chain.
  function impliedOf(row, model) {
    var change = row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d;
    var growth = Math.min(model.growth_cap, Math.max(model.growth_floor, change));
    var growthMult = 1 + (growth / 100) * model.growth_weight;
    var age = row.age_days === null || row.age_days === undefined ? model.unknown_age_days : row.age_days;
    var maturity = model.maturity_floor + (Math.min(Math.max(age, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
    var extra = Math.min(Math.max((row.chains || []).length - 1, 0), model.chain_cap);
    var chainMult = 1 + model.chain_step * extra;
    return Math.max(1, Math.round(row.tvl_usd * model.base_multiple * growthMult * maturity * chainMult));
  }

  // The farm plan, the same derivation main.ts writes into board.json:
  // category, chains, TVL and age decide the action, the capital, the hold
  // and every cost and time. No name is special-cased.
  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function capitalFor(p) {
    if (p.tvl_usd >= 5e9) return 400;
    if (p.tvl_usd >= 1e9) return 200;
    if (p.tvl_usd >= 1e8) return 100;
    return 50;
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 45;
    if (age < 180) return 90;
    if (age < 365) return 60;
    return 45;
  }
  function actionFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Lend $' + capital + ' of USDC on ' + name + ' (' + chain + ') and leave the deposit earning.';
    if (c.indexOf('dex') >= 0 || c.indexOf('yield') >= 0 || c.indexOf('leveraged farm') >= 0) return 'Add $' + capital + ' of liquidity to the main pool of ' + name + ' on ' + chain + ' and leave the LP position in place.';
    if (c.indexOf('bridge') >= 0) return 'Move $' + capital + ' of USDC to ' + chain + ' with ' + name + ', then use the bridged funds inside its app.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return 'Stake $' + capital + ' of the staking asset through ' + name + ' and hold the receipt token.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0) return 'Post $' + capital + ' of USDC as margin on ' + name + ' and open a single small hedged trade.';
    if (c.indexOf('prediction') >= 0) return 'Deposit $' + capital + ' on ' + name + ' and take one market position.';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0) return 'Put $' + capital + ' into a ' + name + ' vault on ' + chain + ' and hold the vault shares.';
    if (c.indexOf('stable') >= 0) return 'Mint or hold $' + capital + ' of the stable asset issued through ' + name + ' on ' + chain + '.';
    if (c.indexOf('rwa') >= 0) return 'Buy $' + capital + ' of the yield-bearing asset ' + name + ' issues on ' + chain + ' and hold it.';
    if (c.indexOf('insurance') >= 0) return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy active.';
    return 'Put $' + capital + ' of USDC to work in ' + name + ' on ' + chain + ' and leave the position open.';
  }
  function stepText(step) {
    var s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    if (s.length < 20) s = s + ' Keep the position and check the protocol\'s own page each week.';
    return s;
  }
  function farmSteps(p) {
    var chain = chainOf(p);
    var capital = capitalFor(p);
    var hold = holdDaysFor(p.age_days);
    return [
      { text: 'Set up a wallet used only for farming, and store its recovery phrase on paper, never in a file.', cost: 'nothing to create, under $2 of gas for the first transaction', time: '10 minutes' },
      { text: 'Read ' + p.name + '\'s own docs page first and confirm the pool or vault address it lists.', cost: 'nothing', time: '15 minutes' },
      { text: actionFor(p, capital, chain), cost: '$' + capital + ' of capital and about $' + (capital >= 200 ? 10 : 5) + ' of gas', time: '20 minutes to set up' },
      { text: 'Do one real action every week — a deposit, a swap, a vote, or a borrow — and keep the receipts.', cost: 'about $2 of gas a week', time: '10 minutes a week' },
      { text: 'Keep the position open for at least ' + hold + ' days so it spans more than one activity snapshot.', cost: 'the $' + capital + ' stays locked in the position', time: hold + ' days' },
      { text: 'When a rewards page appears, open it only from the protocol\'s own site and never pay a fee to claim.', cost: 'no fee to check', time: '10 minutes' },
      { text: 'Log the wallet, the dates and every transaction hash, so you can repeat the farm or unwind it cleanly.', cost: 'nothing but the log', time: '5 minutes' }
    ].map(stepText);
  }

  function $(id) { return document.getElementById(id); }
  function text(tag, cls, s) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    n.textContent = s;
    return n;
  }

  function readHash() {
    var params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    if (params.get('q')) state.q = params.get('q');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('tab')) state.tab = params.get('tab');
    if (params.get('sort')) state.sort = params.get('sort');
    if (params.get('p')) state.selected = params.get('p');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.tab !== 'pre') params.set('tab', state.tab);
    if (state.sort !== 'implied') params.set('sort', state.sort);
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    var url = next ? '#' + next : window.location.pathname;
    if (window.location.hash.replace(/^#/, '') !== next) history.replaceState(null, '', url);
  }

  function sortValue(row, key) {
    if (key === 'rank') return row.rank || 0;
    if (key === 'name') return (row.name || '').toLowerCase();
    if (key === 'category') return (row.category || '').toLowerCase();
    if (key === 'chains') return (row.chains || []).join(',').toLowerCase();
    if (key === 'tvl') return row.tvl_usd || 0;
    if (key === 'growth') return row.change_7d === null || row.change_7d === undefined ? -999 : row.change_7d;
    if (key === 'age') return row.age_days === null || row.age_days === undefined ? -1 : row.age_days;
    if (key === 'implied') return row.implied_value_usd || 0;
    return 0;
  }
  function cmp(a, b) {
    if (typeof a === 'string') return a < b ? -1 : a > b ? 1 : 0;
    return a - b;
  }

  function filteredRows() {
    var rows = state.tab === 'live' ? DATA.live.slice() : DATA.rows.slice();
    var q = state.q.trim().toLowerCase();
    if (q) rows = rows.filter(function (r) {
      return (r.name || '').toLowerCase().indexOf(q) >= 0 || (r.slug || '').toLowerCase().indexOf(q) >= 0;
    });
    if (state.category !== 'all') rows = rows.filter(function (r) { return (r.category || '') === state.category; });
    if (state.chain !== 'all') rows = rows.filter(function (r) { return (r.chains || []).indexOf(state.chain) >= 0; });
    var key = state.sort;
    var dir = state.dir;
    rows.sort(function (a, b) { return cmp(sortValue(a, key), sortValue(b, key)) * dir; });
    return rows;
  }

  function renderStats() {
    var stats = $('stats');
    stats.innerHTML = '';
    var items = [
      ['Snapshot', DATA.as_of],
      ['Watchlist', String(DATA.watchlist_size) + ' protocols'],
      ['Board', String(DATA.board_size) + ' rows'],
      ['Early finds', String(DATA.early_size) + ' below the floor'],
      ['Live tokens', String(DATA.live_size) + ' set aside']
    ];
    items.forEach(function (pair) {
      var cell = document.createElement('div');
      cell.appendChild(text('dt', null, pair[0]));
      cell.appendChild(text('dd', null, pair[1]));
      stats.appendChild(cell);
    });
    var m = DATA.model;
    $('model-note').textContent = 'Model ' + DATA.model_version + ': implied = TVL x ' + m.base_multiple +
      ' x (1 + clamped 7d change x ' + m.growth_weight + ') x maturity over ' + m.maturity_days +
      ' days (unknown age ' + m.unknown_age_days + 'd) x reach (1 + ' + m.chain_step + ' per extra chain, up to ' +
      m.chain_cap + '). Floor ' + fmtUsd(DATA.floor_usd) + '. No name is special-cased.';
    $('source-note').textContent = 'Source: ' + DATA.source + ' — snapshot as of ' + DATA.as_of + '.';
  }

  function fillOptions() {
    var cats = {};
    var chains = {};
    DATA.rows.concat(DATA.live).forEach(function (r) {
      if (r.category) cats[r.category] = true;
      (r.chains || []).forEach(function (c) { chains[c] = true; });
    });
    var catSel = $('category');
    Object.keys(cats).sort().forEach(function (c) {
      var o = document.createElement('option');
      o.value = c; o.textContent = c;
      catSel.appendChild(o);
    });
    var chainSel = $('chain');
    Object.keys(chains).sort().forEach(function (c) {
      var o = document.createElement('option');
      o.value = c; o.textContent = c;
      chainSel.appendChild(o);
    });
  }

  function renderTable() {
    var rows = filteredRows();
    var body = $('rows');
    body.innerHTML = '';
    var shown = rows.slice(0, 100);
    shown.forEach(function (r) {
      var tr = document.createElement('tr');
      if (state.selected === r.slug) tr.className = 'selected';
      tr.addEventListener('click', function () { select(r.slug); });
      var rank = text('td', 'num', state.tab === 'live' ? '—' : String(r.rank));
      var nameCell = document.createElement('td');
      nameCell.appendChild(text('div', 'name', r.name));
      nameCell.appendChild(text('div', 'slug', r.slug));
      var cat = text('td', null, r.category || '—');
      var chainCell = document.createElement('td');
      (r.chains || []).slice(0, 3).forEach(function (c) {
        chainCell.appendChild(text('span', 'badge', c));
        chainCell.appendChild(document.createTextNode(' '));
      });
      if ((r.chains || []).length === 0) chainCell.textContent = '—';
      var tvl = text('td', 'num', fmtUsd(r.tvl_usd));
      var growth = text('td', 'num ' + ((r.change_7d || 0) >= 0 ? 'up' : 'down'), fmtPct(r.change_7d));
      var age = text('td', 'num', fmtAge(r.age_days));
      var value = state.tab === 'live'
        ? text('td', 'num', fmtUsd(r.mcap_usd))
        : text('td', 'num', fmtUsd(r.implied_value_usd));
      tr.appendChild(rank);
      tr.appendChild(nameCell);
      tr.appendChild(cat);
      tr.appendChild(chainCell);
      tr.appendChild(tvl);
      tr.appendChild(growth);
      tr.appendChild(age);
      tr.appendChild(value);
      body.appendChild(tr);
    });
    var watch = new Set(DATA.rows.filter(function (r) { return r.watchlist; }).map(function (r) { return r.slug; }));
    void watch;
    $('count').textContent = rows.length + ' protocol' + (rows.length === 1 ? '' : 's') +
      (state.tab === 'live' ? ' with tokens trading' : ' without a recorded token') +
      (rows.length > 100 ? ' — showing the first 100' : '') + '.';
    var heads = document.querySelectorAll('#table th');
    heads.forEach(function (th) {
      var key = th.getAttribute('data-sort');
      var label = th.textContent.replace(/ [▲▼]$/, '');
      th.textContent = label + (state.sort === key ? (state.dir === -1 ? ' ▼' : ' ▲') : '');
      if (key === 'tvl' || key === 'growth' || key === 'age' || key === 'implied' || key === 'rank') th.className = 'num';
    });
  }

  function renderDetail() {
    var box = $('detail');
    box.innerHTML = '';
    var row = null;
    if (state.selected) {
      row = DATA.rows.find(function (r) { return r.slug === state.selected; }) ||
        DATA.live.find(function (r) { return r.slug === state.selected; }) || null;
    }
    if (!row) {
      box.appendChild(text('p', 'detail-empty', 'Select a protocol on the board to see its detail and farm plan.'));
      return;
    }
    var head = document.createElement('div');
    head.className = 'detail-head';
    head.appendChild(text('h2', null, row.name));
    head.appendChild(text('span', 'badge', row.slug));
    if (row.category) head.appendChild(text('span', 'badge', row.category));
    if (state.tab !== 'live' && row.watchlist) {
      head.appendChild(text('span', 'badge watch', 'Watchlist'));
    }
    box.appendChild(head);

    var grid = document.createElement('div');
    grid.className = 'detail-grid';
    var cells = state.tab === 'live' || row.mcap_usd !== null && row.implied_value_usd === undefined
      ? [['TVL', fmtUsd(row.tvl_usd)], ['Market cap', fmtUsd(row.mcap_usd)], ['7-day change', fmtPct(row.change_7d)], ['Chains', (row.chains || []).join(', ') || '—']]
      : [['Implied value', fmtUsd(row.implied_value_usd)], ['TVL', fmtUsd(row.tvl_usd)], ['7-day change', fmtPct(row.change_7d)], ['Age without a token', fmtAge(row.age_days)], ['Chains', (row.chains || []).join(', ') || '—'], ['Rank', '#' + row.rank]];
    cells.forEach(function (pair) {
      var cell = document.createElement('div');
      cell.className = 'cell';
      cell.appendChild(text('span', null, pair[0]));
      cell.appendChild(text('strong', null, pair[1]));
      grid.appendChild(cell);
    });
    box.appendChild(grid);

    if (row.implied_value_usd !== undefined && row.implied_value_usd !== null) {
      var check = impliedOf(row, DATA.model);
      var line = 'Model: TVL ' + fmtUsd(row.tvl_usd) + ' x ' + DATA.model.base_multiple +
        ' x growth ' + row.growth_multiplier.toFixed(4) + ' x maturity ' + row.maturity_multiplier.toFixed(4) +
        ' x reach ' + row.chain_multiplier.toFixed(4) + ' = ' + fmtUsd(row.implied_value_usd) +
        (check === row.implied_value_usd ? ' (page recomputes the same number)' : ' (page recomputes ' + fmtUsd(check) + ')');
      box.appendChild(text('p', 'model-line', line));
      var farm = document.createElement('div');
      farm.className = 'farm';
      farm.appendChild(text('h3', null, 'How to farm it'));
      var ol = document.createElement('ol');
      farmSteps(row).forEach(function (s) {
        var li = document.createElement('li');
        li.appendChild(document.createTextNode(s));
        ol.appendChild(li);
      });
      farm.appendChild(ol);
      box.appendChild(farm);
    } else {
      box.appendChild(text('p', 'model-line', 'This protocol already trades, so the board shows the market\u2019s own value instead of a model value.'));
    }
  }

  function render() {
    renderStats();
    renderTable();
    renderDetail();
    $('q').value = state.q;
    $('category').value = state.category;
    $('chain').value = state.chain;
    $('sort').value = state.sort;
    $('tab-pre').setAttribute('aria-selected', state.tab === 'pre' ? 'true' : 'false');
    $('tab-live').setAttribute('aria-selected', state.tab === 'live' ? 'true' : 'false');
    writeHash();
    window.__radarReady = true;
  }

  function select(slug) {
    state.selected = state.selected === slug ? null : slug;
    render();
    if (state.selected) $('detail').scrollIntoView({ block: 'nearest' });
  }

  function setTab(tab) {
    state.tab = tab;
    state.selected = null;
    render();
  }

  readHash();
  fillOptions();
  renderStats();

  $('q').addEventListener('input', function (e) { state.q = e.target.value; renderTable(); renderDetail(); writeHash(); });
  $('category').addEventListener('change', function (e) { state.category = e.target.value; renderTable(); writeHash(); });
  $('chain').addEventListener('change', function (e) { state.chain = e.target.value; renderTable(); writeHash(); });
  $('sort').addEventListener('change', function (e) { state.sort = e.target.value; state.dir = -1; renderTable(); writeHash(); });
  $('tab-pre').addEventListener('click', function () { setTab('pre'); });
  $('tab-live').addEventListener('click', function () { setTab('live'); });
  document.querySelectorAll('#table th').forEach(function (th) {
    th.addEventListener('click', function () {
      var key = th.getAttribute('data-sort');
      if (state.sort === key) state.dir = -state.dir;
      else { state.sort = key; state.dir = key === 'name' || key === 'category' || key === 'chains' ? 1 : -1; }
      renderTable();
      writeHash();
    });
  });

  render();
})();
