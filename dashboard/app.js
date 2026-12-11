/* Token Radar v35's page. One static file, no framework, no network: window.RADAR is written by the
   build from the same objects board.json is written from, and everything below is formatting.

   Two views, both addressable: the cover (#q=&cat=&tab=) and a protocol's detail page (#p=<slug>).
   The cover's first band is the evidence — six tiles, the accounting bar, the recompute line and the
   three tables — because the page's claim is that its numbers can be checked, not that they are big. */
(() => {
  'use strict';

  const D = window.RADAR;
  const EV = D.evidence;
  const main = document.getElementById('main');

  const esc = (s) =>
    String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const usd = (n) => {
    if (n === null || n === undefined || !Number.isFinite(n)) return '—';
    const a = Math.abs(n);
    if (a >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
    if (a >= 1e8) return `$${Math.round(n / 1e6)}M`;
    if (a >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
    if (a >= 1e3) return `$${Math.round(n).toLocaleString('en-US')}`;
    if (a >= 1) return `$${n.toFixed(2)}`;
    return `$${n.toFixed(3)}`;
  };
  const money = (n) => (n < 0 ? `−${usd(Math.abs(n))}` : `+${usd(n)}`);
  const pct = (n) => (n === null ? '—' : `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(1)}%`);
  const ageText = (d) => (d === null ? 'undated' : d >= 365 ? `${(d / 365).toFixed(1)}y` : `${d}d`);
  const fix = (n, d) => (n === null || n === undefined ? '—' : n.toFixed(d));
  const sgn = (n, d = 4) => {
    if (n === null || n === undefined) return '—';
    if (Math.abs(n) < 0.5 * 10 ** -d) return (0).toFixed(d);
    return `${n < 0 ? '−' : '+'}${Math.abs(n).toFixed(d)}`;
  };

  const state = { q: '', cat: '', tab: 'ranked', key: 'rank', dir: 0 };

  /** The hash's parameters, so every view can be linked and screenshotted from a plain URL. */
  function hashParams() {
    return new URLSearchParams(location.hash.replace(/^#/, ''));
  }

  function go(params) {
    const q = new URLSearchParams(params).toString();
    history.replaceState(null, '', q === '' ? location.pathname : `#${q}`);
  }

  // ---------------------------------------------------------------- cover

  function tiles() {
    return EV.tiles
      .map(
        (t) =>
          `<div class="tile ${t.tone}"><em>${esc(t.label)}</em><b>${esc(t.figure)}</b><p>${esc(t.note)}</p></div>`,
      )
      .join('');
  }

  function accounting() {
    const L = D.ledger;
    const share = (n) => `${((100 * n) / L.total).toFixed(2)}%`;
    return `<div class="band">
      <div class="bar3">
        <span class="ranked" style="width:${share(L.ranked)}">${L.ranked} ranked</span>
        <span class="live" style="width:${share(L.live)}">${L.live} live tokens</span>
        <span class="aside" style="width:${share(L.setAside)}">${L.setAside} set aside</span>
      </div>
      <div class="band-note">
        <b>${L.total} protocols</b><span>=</span><b>${L.ranked} ranked</b><span>+</span><b>${L.live} live-token</b><span>+</span><b>${L.setAside} set aside</b>
        <span class="sub">${esc(L.note)}</span>
      </div>
    </div>`;
  }

  function tableCard(t) {
    const head = t.columns.map((c) => `<th>${esc(c)}</th>`).join('');
    const rows = t.rows
      .map((r) => `<tr class="${r.status}">${r.cells.map((c) => `<td>${c}</td>`).join('')}</tr>`)
      .join('');
    return `<div class="card">
      <div class="card-head"><h2>${esc(t.title)}</h2><p>${esc(t.kicker)}</p></div>
      <table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>
      <div class="foot">${esc(t.foot)}</div>
    </div>`;
  }

  function cover() {
    const L = D.ledger;
    const model = `<span class="num">implied = round(TVL × ${D.model.base_multiple} × (1 + clamp(7d, ${D.model.growth_floor}, ${D.model.growth_cap})/100 × ${D.model.growth_weight}) × (${D.model.maturity_floor} + min(age, ${D.model.maturity_days})/${D.model.maturity_days} × ${D.model.maturity_range}))</span>`;
    main.className = 'shell';
    main.innerHTML = `
      <header class="top">
        <div class="brand"><i class="mark"></i><span>Token Radar · v35</span></div>
        <div class="top-meta">
          <span>${esc(D.as_of)} snapshot</span>
          <span>${esc(D.source)}</span>
          <span>sha ${D.snapshot_sha.slice(0, 10)}</span>
          <span>${D.snapshot_bytes.toLocaleString('en-US')} B</span>
        </div>
      </header>

      <div class="lede">
        <div>
          <h1>A radar for tokens that do not exist yet.</h1>
          <p>${L.ranked} pre-token protocols, ranked by the value the curve gives them, on a board that also
          prints how badly the curve misses and which terms it had to drop. Every figure is recomputed from
          the sealed snapshot at build time; nothing here was typed in by hand.</p>
        </div>
        <div class="facts">
          <div class="fact"><span>Board floor</span><b>${usd(D.floor_usd)}</b></div>
          <div class="fact"><span>Protocols read</span><b>${D.counts.protocols}</b></div>
          <div class="fact"><span>Watchlist</span><b>${D.counts.watchlist}</b></div>
          <div class="fact"><span>Early radar</span><b>${D.counts.early}</b></div>
          <div class="fact"><span>Live tokens</span><b>${D.counts.live}</b></div>
        </div>
      </div>

      <section class="tiles" aria-label="Evidence">${tiles()}</section>
      ${accounting()}
      <div class="recompute">${esc(D.recompute)}</div>

      <section class="tables" aria-label="The three tables">${EV.tables.map(tableCard).join('')}</section>

      <section id="board">
        <div class="board-head">
          <div class="head-row"><h2>The board</h2><span class="count" id="count"></span></div>
          <div class="head-row">
            <div class="field"><label for="q">Search</label><input id="q" type="search" placeholder="name, slug or category" value="${esc(state.q)}"></div>
            <div class="field"><label for="cat">Category</label><select id="cat">${catOptions()}</select></div>
            <div class="tabs" role="group" aria-label="View">${tabs()}</div>
          </div>
        </div>
        <div class="panel"><div class="scroll"><table id="rows"></table></div></div>
        <p class="foot-note" style="margin-top:6px">Click a row for the arithmetic, the category prior, the number to quote and the farm verdict.</p>
      </section>

      <footer style="margin-top:14px;border-top:1px solid var(--border);padding-top:8px;display:grid;gap:3px">
        <div class="foot-note">${model}</div>
        <div class="foot-note">The curve ranks protocols with no market; its terms were measured on the ${EV.value.earlyN + EV.value.lateN} live-token protocols that do have one, and the miss is printed, not hidden. Category enters only token existence: it never enters the value curve.</div>
      </footer>`;
    paintBoard();
  }

  function catOptions() {
    const cats = [...new Set(D.rows.map((r) => r.category).filter((c) => c !== null))].sort((a, b) => (a < b ? -1 : 1));
    return `<option value="">all</option>${cats
      .map((c) => `<option value="${esc(c)}"${state.cat === c ? ' selected' : ''}>${esc(c)}</option>`)
      .join('')}`;
  }

  function tabs() {
    const items = [
      ['ranked', `${D.counts.board} ranked`],
      ['live', `${D.counts.live} live`],
      ['aside', `${D.counts.aside} set aside`],
    ];
    return items.map(([k, l]) => `<button data-tab="${k}" aria-pressed="${state.tab === k}">${l}</button>`).join('');
  }

  /** The rows of the current tab, filtered by the search box and the category select. */
  function visible() {
    const q = state.q.trim().toLowerCase();
    const hit = (text) => q === '' || text.toLowerCase().includes(q);
    const list =
      state.tab === 'ranked'
        ? D.rows.filter((r) => hit(`${r.name} ${r.slug} ${r.category}`) && (state.cat === '' || r.category === state.cat))
        : state.tab === 'live'
          ? D.live.filter((r) => hit(`${r.name} ${r.slug} ${r.category}`) && (state.cat === '' || r.category === state.cat))
          : D.aside.filter((r) => hit(`${r.name} ${r.slug} ${r.category} ${r.label}`) && (state.cat === '' || r.category === state.cat));
    return list;
  }

  function sortRows(list) {
    if (state.dir === 0 || state.tab !== 'ranked') return list;
    const key = state.key;
    const pick = (r) =>
      key === 'implied'
        ? r.implied_value_usd
        : key === 'tvl'
          ? r.tvl_usd
          : key === 'p'
            ? r.p
            : key === 'net'
              ? r.farm.net
              : key === 'change'
                ? (r.change_7d ?? -1e9)
                : key === 'age'
                  ? (r.age_days ?? -1)
                  : r.rank;
    return [...list].sort((a, b) => (pick(a) - pick(b)) * state.dir || a.rank - b.rank);
  }

  const HEAD = {
    ranked: [
      ['rank', 'Rank', 'n'],
      ['name', 'Protocol', ''],
      ['cat', 'Category', ''],
      ['chains', 'Chains', 'n'],
      ['tvl', 'TVL', 'n'],
      ['change', '7d', 'n'],
      ['age', 'Age', 'n'],
      ['implied', 'Implied value', 'n'],
      ['p', 'Token odds', 'n'],
      ['net', 'Farm net', 'n'],
    ],
    live: [
      ['name', 'Protocol', ''],
      ['cat', 'Category', ''],
      ['chains', 'Chains', 'n'],
      ['tvl', 'TVL', 'n'],
      ['mcap', 'Market cap', 'n'],
      ['change', '7d', 'n'],
      ['age', 'Age', 'n'],
      ['p', 'Token odds', 'n'],
    ],
    aside: [
      ['name', 'Protocol', ''],
      ['cat', 'Category', ''],
      ['tvl', 'TVL', 'n'],
      ['why', 'Set aside because', ''],
    ],
  };

  function paintBoard() {
    const table = document.getElementById('rows');
    if (table === null) return;
    const list = sortRows(visible());
    const head = HEAD[state.tab]
      .map(([k, l, cls]) => {
        const on = state.tab === 'ranked' && state.key === k && state.dir !== 0;
        const label = state.tab === 'ranked' && k !== 'name' && k !== 'cat' && k !== 'chains' ? `<button data-sort="${k}" class="${on ? 'on' : ''}">${l}${on ? (state.dir > 0 ? ' ↑' : ' ↓') : ''}</button>` : l;
        return `<th class="${cls}">${label}</th>`;
      })
      .join('');
    const body = list
      .map((r) => {
        if (state.tab === 'ranked') {
          return `<tr data-slug="${esc(r.slug)}">
            <td class="rank">${r.rank}</td>
            <td class="nm">${esc(r.name)}<i>${esc(r.slug)}</i></td>
            <td>${esc(r.category ?? '—')}</td>
            <td class="n">${r.chains.length}</td>
            <td class="n">${usd(r.tvl_usd)}</td>
            <td class="n ${r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg'}">${r.change_7d === null ? '—' : pct(r.change_7d)}</td>
            <td class="n">${ageText(r.age_days)}</td>
            <td class="n">${usd(r.implied_value_usd)}</td>
            <td class="n">${fix(r.p, 3)}</td>
            <td class="n ${r.farm.worth ? 'good' : 'bad'}">${money(r.farm.net)}</td>
          </tr>`;
        }
        if (state.tab === 'live') {
          return `<tr data-slug="${esc(r.slug)}">
            <td class="nm">${esc(r.name)}<i>${esc(r.slug)}</i></td>
            <td>${esc(r.category ?? '—')}</td>
            <td class="n">${r.chains.length}</td>
            <td class="n">${usd(r.tvl_usd)}</td>
            <td class="n">${usd(r.mcap_usd)}</td>
            <td class="n ${r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg'}">${r.change_7d === null ? '—' : pct(r.change_7d)}</td>
            <td class="n">${ageText(r.age_days)}</td>
            <td class="n">${fix(r.p, 3)}</td>
          </tr>`;
        }
        return `<tr data-slug="${esc(r.slug)}">
          <td class="nm">${esc(r.name)}<i>${esc(r.slug)}</i></td>
          <td>${esc(r.category ?? '—')}</td>
          <td class="n">${usd(r.tvl_usd)}</td>
          <td>${esc(r.label)}</td>
        </tr>`;
      })
      .join('');
    table.innerHTML = `<thead><tr>${head}</tr></thead><tbody>${body}</tbody>`;
    if (list.length === 0) table.innerHTML += `<tbody><tr><td class="empty" colspan="10">No row matches that search and category.</td></tr></tbody>`;
    const count = document.getElementById('count');
    if (count !== null) count.textContent = `${list.length} of ${state.tab === 'ranked' ? D.counts.board : state.tab === 'live' ? D.counts.live : D.counts.aside} rows`;
    document.querySelectorAll('.tabs button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tab === state.tab)));
  }

  // ---------------------------------------------------------------- detail

  function eqLines(row, kind) {
    const lines = [
      ['TVL', `${usd(row.tvl_usd)} × ${D.model.base_multiple} = ${usd(row.base)}`],
      ['7-day growth, clamped to ±, weight ' + D.model.growth_weight, `${pct(row.growth_pct)} → ×${row.growth_multiplier.toFixed(3)}`],
      ['maturity, age ' + ageText(row.age_days), `×${row.maturity_multiplier.toFixed(3)}`],
    ];
    if (kind === 'ranked') lines.push(['implied value', `<em>${usd(row.implied_value_usd)}</em>`]);
    else if (kind === 'live') {
      lines.push(['value the curve gives it', `<em>${usd(row.implied)}</em>`]);
      lines.push([
        'the market says',
        row.mcap_usd === null ? '— no market cap' : `${usd(row.mcap_usd)} → miss ×${(row.mcap_usd / row.implied).toFixed(2)}`,
      ]);
    } else lines.push(['if it were ranked', `<em>${usd(row.implied)}</em>`]);
    return `<div class="eq">${lines.map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join('')}</div>`;
  }

  function block1(row, kind) {
    const tested = EV.tested
      .map(
        (t) =>
          `<div><u>${esc(t.term)}</u><b>${esc(t.delta)}</b><b>${esc(t.wins)}</b></div>`,
      )
      .join('');
    const note =
      kind === 'ranked'
        ? 'The row is ranked by the figure at the bottom of this block, not by the odds and not by its name.'
        : kind === 'live'
          ? 'A live token is not ranked: the market already prices it, and the curve is scored against that price.'
          : 'Set aside: no rank, but the same curve, so the number is comparable rather than absent.';
    return `<div class="block">
      <h3><i>1</i>How the figure is made</h3>
      <p>${note}</p>
      ${eqLines(row, kind)}
      <div><h3 style="margin-top:4px">Tested, not used</h3></div>
      <div class="tested">${tested}</div>
      <p>Each line is the Brier a term added on top of the category stage, with how many of 30 held-out splits it improved. None of the three earned that column, so none is in the curve.</p>
    </div>`;
  }

  function block2(row) {
    const own = row.category;
    const cats = [...EV.category].sort((a, b) => b.n - a.n).slice(0, 8);
    const shift = (name) => {
      const c = EV.category.find((x) => x.name === name);
      return c === undefined ? 'n/a' : sgn(c.delta, 3);
    };
    const rows = cats
      .map(
        (c) => `<tr><td class="${c.name === own ? 'hi' : ''}">${esc(c.name)}</td>
        <td class="${c.name === own ? 'hi' : ''}">${c.n}</td>
        <td class="${c.name === own ? 'hi' : ''}">${fix(c.withPrior, 3)}</td>
        <td class="${c.name === own ? 'hi' : ''}">${fix(c.without, 3)}</td>
        <td class="${c.name === own ? 'hi' : ''}">${sgn(c.delta, 3)}</td></tr>`,
      )
      .join('');
    const s = EV.sensitivity;
    return `<div class="block">
      <h3><i>2</i>The category prior</h3>
      <p>Mean token odds with the prior and without it, over the pre-token protocols of each category; Δ is what the category buys. ${own ? `This row is <b>${esc(own)}</b>.` : ''}</p>
      <table class="delta">
        <thead><tr><th>Category</th><th>n</th><th>+prior</th><th>base</th><th>Δ</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <div class="sens">
        <div><span>CEX · Dexs · Lending mean shift</span><b>${shift('CEX')} · ${shift('Dexs')} · ${shift('Lending')}</b></div>
        <div><span>board top 20, by prior vs by base</span><b>${s.boardTop20} of 20</b></div>
        <div><span>board rows moving ≥10 places</span><b>${s.move10} of ${s.rows}</b></div>
      </div>
      <p class="muted">Across the whole pre-token universe the two orders agree at ρ ${s.spearman.toFixed(3)}; the board is where the prior is actually read.</p>
      <p>${esc(EV.era)}</p>
    </div>`;
  }

  function block3() {
    const q = EV.quote;
    const top = Math.max(q.figure, q.bar) * 1.15;
    return `<div class="block">
      <h3><i>3</i>The number to quote</h3>
      <p>Held-out Brier of the token-odds stage: lower is better. The bar is a constant that predicts the base rate for every protocol.</p>
      <div class="quote">
        <b>${esc(q.figure)}</b>
        <div class="bar">
          <span>with category · ${esc(q.figure)}</span>
          <div class="qbar"><i style="width:${(100 * q.figure) / top}%;background:var(--accent)"></i></div>
          <span>constant bar · ${esc(q.bar)}</span>
          <div class="qbar"><i style="width:${(100 * q.bar) / top}%;background:var(--amber)"></i></div>
        </div>
      </div>
      <p><b style="color:var(--accent)">Met: ${sgn(-q.gap, 4)} Brier</b> against the constant, better in ${q.wins} of ${EV.stage.splits} held-out splits — the one number on this page that clears its own bar, and the one we ask to be quoted.</p>
      <p>The splits are 30 random 70/30 cuts of the same snapshot; a fit never sees its test rows. It would be falsified if TVL, growth, chain count or a slug-hash placebo improved on the category stage — all four failed in block 1, which is why the odds are age and category and nothing else.</p>
    </div>`;
  }

  function block4(row, kind) {
    if (kind === 'live') {
      return `<div class="block">
        <h3><i>4</i>Farm verdict</h3>
        <span class="flag">Already trades</span>
        <p>${esc(row.name)} has a market cap, so the market has priced the token for us. There is no launch to farm and no plan is printed — only the odds reading above.</p>
        <div class="verdict-table">
          <div><span>token odds, with category</span><b>${fix(row.p, 3)}</b></div>
          <div><span>value the curve gives it</span><b>${usd(row.implied)}</b></div>
          <div><span>market cap</span><b>${usd(row.mcap_usd)}</b></div>
        </div>
      </div>`;
    }
    if (kind === 'aside') {
      return `<div class="block">
        <h3><i>4</i>Farm verdict</h3>
        <span class="flag">${row.reason === 'venue' ? 'Venue, not a launch' : 'Not ranked'}</span>
        <p>${esc(row.label)}. ${
          row.reason === 'venue'
            ? 'An exchange is a venue for other people\'s tokens, not a protocol with a launch ahead: the plan is suppressed rather than invented.'
            : 'The board ranks pre-token protocols that are neither venues nor pools of another protocol, so this one is set aside and no plan is printed.'
        }</p>
        <div class="verdict-table">
          <div><span>token odds, with category</span><b>${fix(row.p, 3)}</b></div>
          <div><span>curve value, for comparison only</span><b>${usd(row.implied)}</b></div>
          <div><span>TVL</span><b>${usd(row.tvl_usd)}</b></div>
        </div>
      </div>`;
    }
    const f = row.farm;
    const steps = row.steps
      .map((s) => {
        const at = s.indexOf(' Cost: ');
        const text = at < 0 ? s : s.slice(0, at);
        const meta = at < 0 ? '' : s.slice(at + 7);
        return `<li><b>${esc(text)}</b><span>${esc(meta)}</span></li>`;
      })
      .join('');
    return `<div class="block">
      <h3><i>4</i>Farm verdict</h3>
      <p>At the printed ${usd(EV.worth.capital)} position: the expected share, less the T-bill carry a holder gives up and two transactions of gas.</p>
      <div class="verdict-table">
        <div><span>expected value, ${fix(row.p, 3)} × ${usd(row.implied_value_usd)} ÷ ${usd(row.tvl_usd)} × ${EV.worth.share} × ${usd(EV.worth.capital)}</span><b>${usd(f.expected)}</b></div>
        <div><span>T-bill carry, ${f.hold} days at ${(EV.worth.tbill * 100).toFixed(1)}%</span><b>−${usd(f.carry)}</b></div>
        <div><span>gas, two transactions</span><b>−${usd(f.gas)}</b></div>
        <div><span>net</span><b style="color:${f.net > 0 ? 'var(--accent)' : '#a3472c'}">${money(f.net)}</b></div>
      </div>
      <p>${esc(f.line)}</p>
      <ol class="steps">${steps}</ol>
    </div>`;
  }

  function detail(slug) {
    const rankedRow = D.rows.find((r) => r.slug === slug);
    const liveRow = D.live.find((r) => r.slug === slug);
    const asideRow = D.aside.find((r) => r.slug === slug);
    const row = rankedRow ?? liveRow ?? asideRow;
    if (row === undefined) {
      cover();
      return;
    }
    const kind = rankedRow !== undefined ? 'ranked' : liveRow !== undefined ? 'live' : 'aside';
    const where =
      kind === 'ranked'
        ? `rank ${row.rank} of ${D.counts.board}`
        : kind === 'live'
          ? 'live token · not ranked'
          : `set aside · ${row.label}`;
    const meta = [row.category ?? 'uncategorised', `${row.chains.length} chain${row.chains.length === 1 ? '' : 's'}`, usd(row.tvl_usd), where]
      .map((x) => esc(x))
      .join(' · ');
    main.className = 'detail-shell';
    document.title = `${row.name} — Token Radar v35`;
    main.innerHTML = `
      <header class="detail-top">
        <a class="back" href="#">← board</a>
        <h1>${esc(row.name)}</h1>
        <div class="sub">${meta}</div>
      </header>
      <div class="detail-grid">
        ${block1(row, kind)}
        ${block2(row)}
        ${block3()}
        ${block4(row, kind)}
      </div>
      <div class="detail-foot">
        <span>recomputed from the ${esc(D.as_of)} snapshot</span>
        <span>sha ${D.snapshot_sha.slice(0, 16)}</span>
        <span>${esc(D.model.version)}</span>
        <span>${esc(EV.boundary)}</span>
      </div>`;
  }

  // ---------------------------------------------------------------- routing

  function render() {
    const params = hashParams();
    const slug = params.get('p');
    state.q = params.get('q') ?? '';
    state.cat = params.get('cat') ?? '';
    const tab = params.get('tab');
    if (tab === 'live' || tab === 'aside' || tab === 'ranked') state.tab = tab;
    const sort = params.get('sort');
    if (sort !== null) {
      state.key = sort;
      state.dir = params.get('dir') === 'asc' ? 1 : -1;
    } else {
      state.key = 'rank';
      state.dir = 0;
    }
    if (slug !== null) detail(slug);
    else {
      document.title = 'Token Radar v35 — pre-token protocols ranked by implied value';
      cover();
      // #at=board lands on the table itself, so the board can be linked and screenshotted head-on.
      if (params.get('at') === 'board') document.getElementById('board')?.scrollIntoView({ block: 'start' });
    }
  }

  main.addEventListener('click', (event) => {
    const target = event.target.closest('button, tr');
    if (target === null) return;
    if (target.dataset.tab !== undefined) {
      state.tab = target.dataset.tab;
      state.key = 'rank';
      state.dir = 0;
      go({ q: state.q, cat: state.cat, tab: state.tab });
      paintBoard();
      return;
    }
    if (target.dataset.sort !== undefined) {
      const key = target.dataset.sort;
      if (state.key === key) state.dir = state.dir === -1 ? 1 : state.dir === 1 ? 0 : -1;
      else {
        state.key = key;
        state.dir = -1;
      }
      if (state.dir === 0) go({ q: state.q, cat: state.cat, tab: state.tab });
      else go({ q: state.q, cat: state.cat, tab: state.tab, sort: state.key, dir: state.dir > 0 ? 'asc' : 'desc' });
      paintBoard();
      return;
    }
    if (target.dataset.slug !== undefined) {
      location.hash = `p=${encodeURIComponent(target.dataset.slug)}`;
    }
  });

  main.addEventListener('input', (event) => {
    const el = event.target;
    if (el.id === 'q') {
      state.q = el.value;
      go({ q: state.q, cat: state.cat, tab: state.tab });
      paintBoard();
    } else if (el.id === 'cat') {
      state.cat = el.value;
      go({ q: state.q, cat: state.cat, tab: state.tab });
      paintBoard();
    }
  });

  window.addEventListener('hashchange', render);
  render();
})();
