// TV host: runs the whole game. The TV is the only thing that decides outcomes.
(function () {
  const $ = (id) => document.getElementById(id);

  function randomCode() {
    const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    let s = '';
    for (let i = 0; i < 4; i++) s += letters[Math.floor(Math.random() * letters.length)];
    return s;
  }

  const params = new URLSearchParams(location.search);
  if (!params.get('room')) {
    params.set('room', randomCode());
    location.search = params.toString();
    return;
  }
  const room = params.get('room').toUpperCase();
  // Solo test mode: tv.html?room=CODE&bots=3 adds computer players, so one screen can run a game.
  const botCount = Math.min(7, parseInt(params.get('bots') || '0', 10) || 0);
  const T = new SATransport(room);

  const joinUrl = new URL('phone.html', location.href);
  joinUrl.searchParams.set('room', room);
  $('joinUrl').textContent = joinUrl.href;
  $('roomCode').textContent = room;

  const G = {
    phase: 'lobby',
    players: {},        // id -> {name, sprite} (from phones)
    bots: {},           // id -> {name, sprite} (solo test mode)
    botActs: {},        // bot id -> latest action, kept apart from phone actions
    acts: {},           // id -> latest phone action {round, kind, value}
    money: {},
    items: {},          // id -> [{key, name, clues}]
    points: {},
    itemPool: [], itemPos: 0, auctionCount: 0,
    clipPool: [], clipTimer: null,
    current: null,
    round: null,        // e.g. 'item:i3', 'cat:1', 'vote:0'
    endsAt: 0, onEnd: null, clueShown: 0,
    catText: '', cats: [], catPos: 0, catSubs: [], catResults: [],
    options: [], voteList: [], votePos: 0,
  };

  const everyone = () => ({ ...G.players, ...G.bots });
  const ids = () => Object.keys(everyone());
  const nameOf = (id) => (everyone()[id] && everyone()[id].name) || '?';
  const actOf = (id) => (G.bots[id] ? G.botActs[id] : G.acts[id]);

  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function show(name) {
    ['lobby', 'auction', 'cat', 'vote', 'end'].forEach((s) => $(s).classList.toggle('hidden', s !== name));
  }

  // Publish public state (for phones) and each player's private view (money, items).
  function publish() {
    T.set('state', {
      phase: G.phase,
      round: G.round,
      endsAt: G.endsAt,
      catText: G.catText || '',
      options: G.phase === 'vote' ? G.options.map((o) => ({ key: o.key, name: o.name, owner: o.owner })) : null,
      points: G.phase === 'end' ? G.points : null,
    });
    ids().forEach((id) => {
      T.set('priv/' + id, {
        money: G.money[id] || 0,
        items: (G.items[id] || []).map((it) => ({ key: it.key, name: it.name })),
      });
    });
  }

  // ---- Lobby ----
  function renderRoster() {
    $('roster').innerHTML = ids().map((id) => `<li>${esc(nameOf(id))} (${esc(everyone()[id].sprite || '')})</li>`).join('');
    $('startBtn').disabled = ids().length < SA.MIN_PLAYERS;
  }

  T.on('players', (p) => {
    G.players = p || {};
    if (G.phase === 'lobby') renderRoster();
  });
  T.on('acts', (a) => {
    G.acts = a || {};
  });

  $('startBtn').onclick = startGame;

  // ---- Timers ----
  function startTimer(seconds, onEnd) {
    G.endsAt = Date.now() + seconds * 1000;
    G.onEnd = onEnd;
    G.clueShown = 0;
    if (botCount) scheduleBots(G.round, seconds);
  }

  // Solo test mode: each bot acts once at a random moment in the round.
  function scheduleBots(round, seconds) {
    Object.keys(G.bots).forEach((id) => {
      const delay = 1000 + Math.random() * Math.max(0, seconds - 2) * 1000;
      setTimeout(() => botAct(id, round), delay);
    });
  }

  function botAct(id, round) {
    if (G.round !== round || !G.bots[id]) return;
    const act = (kind, value) => { G.botActs[id] = { round, kind, value }; };
    if (round.startsWith('item:')) {
      const money = G.money[id] || 0;
      if (money >= 1 && Math.random() < 0.7) act('bid', 1 + Math.floor(Math.random() * Math.min(40, money)));
    } else if (round.startsWith('cat:')) {
      const mine = G.items[id] || [];
      if (mine.length && Math.random() < 0.7) act('sub', pick(mine).key);
    } else if (round.startsWith('vote:')) {
      const choices = G.options.filter((o) => G.options.length < 3 || o.owner !== id);
      if (choices.length && Math.random() < 0.9) act('vote', pick(choices).key);
    }
  }

  function addClue(i) {
    const text = G.current.clues[i];
    if (!text) return;   // clues not written yet
    const li = document.createElement('li');
    li.textContent = text;
    $('clues').appendChild(li);
  }

  function tick() {
    if (!G.endsAt) return;
    const left = Math.max(0, (G.endsAt - Date.now()) / 1000);
    const label = Math.ceil(left) + 's';
    $('timer').textContent = label;
    $('catTimer').textContent = label;
    $('voteTimer').textContent = label;
    if (G.phase === 'auction') {
      while (G.clueShown < SA.CLUE_AT.length && left <= SA.CLUE_AT[G.clueShown]) {
        addClue(G.clueShown);
        G.clueShown++;
      }
    }
    if (left <= 0 && G.onEnd) {
      const cb = G.onEnd;
      G.onEnd = null;
      G.endsAt = 0;
      cb();
    }
  }
  setInterval(tick, 200);

  // ---- Ella clip: plays 3 loops with a short pause, from a pool with no repeats per game ----
  function nextClip() {
    if (!G.clipPool.length) G.clipPool = shuffle(Array.from({ length: SA.CLIP_COUNT }, (_, i) => i + 1));
    return G.clipPool.pop();
  }

  function playClip() {
    const img = $('ella');
    clearTimeout(G.clipTimer);
    const n = nextClip();
    const path = 'assets/ella/ella_' + String(n).padStart(2, '0') + '.gif';
    let plays = 0;
    (function play() {
      if (plays >= 3) {
        img.style.visibility = 'hidden';
        return;
      }
      plays++;
      img.src = path + '?p=' + plays + '-' + G.auctionCount;
      img.style.visibility = 'visible';
      G.clipTimer = setTimeout(() => {
        img.style.visibility = 'hidden';
        G.clipTimer = setTimeout(play, SA.CLIP_GAP_MS);
      }, SA.CLIP_PLAY_MS);
    })();
  }

  // ---- Game flow ----
  function startGame() {
    if (ids().length < SA.MIN_PLAYERS) return;
    G.phase = 'auction';
    ids().forEach((id) => {
      G.money[id] = SA.START_MONEY;
      G.items[id] = [];
      G.points[id] = 0;
    });
    G.itemPool = shuffle(ITEMS.slice());
    G.itemPos = 0;
    G.auctionCount = 0;
    G.clipPool = [];
    G.cats = shuffle(CATEGORIES.slice()).slice(0, ids().length);
    nextItem();
  }

  function needMoreItems() {
    if (G.auctionCount < itemsNeeded(ids().length)) return true;
    return ids().some((id) => G.items[id].length < SA.MIN_ITEMS_PER_PLAYER);
  }

  function nextItem() {
    if (!needMoreItems()) return startCategories();
    const base = G.itemPool[G.itemPos % G.itemPool.length];
    G.itemPos++;
    G.current = { key: 'i' + G.auctionCount, name: base.name, clues: base.clues };
    G.round = 'item:' + G.current.key;
    G.lastWinner = '';
    show('auction');
    $('box').textContent = '?';
    $('clues').innerHTML = '';
    $('result').textContent = '';
    playClip();
    startTimer(SA.AUCTION_SECONDS, resolveItem);   // start the timer before publishing so phones get the end time
    publish();
  }

  function resolveItem() {
    const round = G.round;
    G.round = null;

    const bids = ids()
      .map((id) => ({ id, a: actOf(id) }))
      .filter(({ a }) => a && a.round === round && a.kind === 'bid')
      .map(({ id, a }) => ({ id, amount: Number(a.value) }))
      .filter((b) => Number.isInteger(b.amount) && b.amount >= 1 && b.amount <= Math.min(SA.MAX_BID, G.money[b.id]));

    let winner;
    let text;
    if (bids.length) {
      const top = Math.max(...bids.map((b) => b.amount));
      let tops = bids.filter((b) => b.amount === top);
      const fewest = Math.min(...tops.map((b) => G.items[b.id].length));
      tops = tops.filter((b) => G.items[b.id].length === fewest);
      winner = pick(tops).id;
      G.money[winner] -= top;
      text = nameOf(winner) + ' wins the item!';
    } else {
      winner = pick(ids());
      text = 'No bids. The item goes to ' + nameOf(winner) + ' for free.';
    }
    G.items[winner].push(G.current);
    G.auctionCount++;
    $('result').textContent = text;
    G.endsAt = 0;
    publish();
    setTimeout(nextItem, SA.RESULT_PAUSE_MS);
  }

  // Category round: each player may submit one of their items to the category.
  function startCategories() {
    G.phase = 'cat';
    G.catPos = 0;
    G.catSubs = [];
    G.catResults = [];
    publish();
    nextCat();
  }

  function nextCat() {
    if (G.catPos >= G.cats.length) return startVotes();
    const i = G.catPos;
    G.catText = G.cats[i];
    G.round = 'cat:' + i;
    show('cat');
    $('catText').textContent = G.catText;
    $('catInfo').textContent = 'Submit one of your items';
    startTimer(SA.CATEGORY_SECONDS, () => resolveCat(i));
    publish();
  }

  function resolveCat(i) {
    const round = 'cat:' + i;
    G.round = null;
    const subs = [];
    ids().forEach((id) => {
      const a = actOf(id);
      if (!a || a.round !== round || a.kind !== 'sub') return;
      const idx = G.items[id].findIndex((it) => it.key === a.value);
      if (idx < 0) return;
      const [item] = G.items[id].splice(idx, 1);
      subs.push({ owner: id, item });
    });
    G.catSubs[i] = subs;
    G.catPos++;
    $('catInfo').textContent = subs.length + ' item(s) submitted';
    G.endsAt = 0;
    publish();
    setTimeout(nextCat, SA.RESULT_PAUSE_MS);
  }

  // Voting: each player votes once per category for an item that is not their own.
  function startVotes() {
    G.phase = 'vote';
    // A category with one entry wins automatically (no vote). Entries with no votes score nothing.
    G.catSubs.forEach((subs, i) => {
      if (subs && subs.length === 1) {
        G.catResults[i] = {
          cat: G.cats[i],
          winners: [{ name: subs[0].item.name, owner: subs[0].owner }],
        };
      }
    });
    G.voteList = G.catSubs.map((s, i) => (s && s.length >= 2 ? i : -1)).filter((i) => i >= 0);
    G.votePos = 0;
    publish();
    nextVote();
  }

  function nextVote() {
    if (G.votePos >= G.voteList.length) return startEnd();
    const i = G.voteList[G.votePos];
    G.round = 'vote:' + i;
    G.options = G.catSubs[i].map((s) => ({ key: s.item.key, name: s.item.name, owner: s.owner }));
    show('vote');
    $('voteText').textContent = G.cats[i];
    $('options').innerHTML = G.options.map((o) => `<li>${esc(o.name)}</li>`).join('');
    startTimer(SA.VOTE_SECONDS, () => resolveVote(i));
    publish();
  }

  function resolveVote(i) {
    const round = 'vote:' + i;
    G.round = null;
    const counts = {};
    G.options.forEach((o) => { counts[o.key] = 0; });
    ids().forEach((voter) => {
      const a = actOf(voter);
      if (!a || a.round !== round || a.kind !== 'vote') return;
      const opt = G.options.find((o) => o.key === a.value);
      if (!opt) return;
      // Categories with 3+ entries: no voting for your own item. With 2 entries, self-votes are allowed.
      const entries = G.options.length;
      if (entries >= 3 && opt.owner === voter) return;
      counts[opt.key]++;
      G.points[opt.owner] = (G.points[opt.owner] || 0) + 1;
    });
    const max = Math.max(0, ...Object.values(counts));
    const winners = G.options
      .filter((o) => max > 0 && counts[o.key] === max)
      .map((o) => ({ name: o.name, owner: o.owner }));
    G.catResults[i] = { cat: G.cats[i], winners };
    G.votePos++;
    G.endsAt = 0;
    publish();
    setTimeout(nextVote, SA.RESULT_PAUSE_MS);
  }

  function startEnd() {
    G.phase = 'end';
    G.round = null;
    G.endsAt = 0;
    G.onEnd = null;
    show('end');
    const ranking = ids().slice().sort((a, b) => (G.points[b] || 0) - (G.points[a] || 0));
    $('scores').innerHTML = ranking.map((id) => `<li>${esc(nameOf(id))}: ${G.points[id] || 0} points</li>`).join('');
    $('catResults').innerHTML = G.catResults
      .filter(Boolean)
      .map((r) => {
        const w = r.winners.length
          ? r.winners.map((x) => `${esc(x.name)} (${esc(nameOf(x.owner))})`).join(', ')
          : 'No votes';
        return `<li>${esc(r.cat)}: ${w}</li>`;
      })
      .join('');
    publish();
  }

  for (let i = 1; i <= botCount; i++) {
    G.bots['bot' + i] = { name: 'Bot ' + i, sprite: SA.SPRITES[(i + 2) % SA.SPRITES.length] };
  }
  show('lobby');
  renderRoster();
})();
