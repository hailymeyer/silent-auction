// Phone: join, bid, submit an item, and vote. The TV decides every outcome.
(function () {
  const $ = (id) => document.getElementById(id);

  let me = sessionStorage.getItem('sa-id');
  if (!me) {
    me = Math.random().toString(36).slice(2, 10);
    sessionStorage.setItem('sa-id', me);
  }
  let room = (new URLSearchParams(location.search).get('room') || sessionStorage.getItem('sa-room') || '').toUpperCase();
  let joined = sessionStorage.getItem('sa-joined') === '1';
  let T = null;
  let state = { phase: 'lobby' };
  let priv = { money: 0, items: [] };
  let sprite = null;
  let bidStr = '';
  let picked = null;
  let lastRound = null;

  function connect() {
    if (T) return;
    T = new SATransport(room);
    T.on('state', (s) => { state = s || { phase: 'lobby' }; render(); });
    T.on('priv/' + me, (p) => { priv = p || { money: 0, items: [] }; render(); });
  }

  // Sprite picker
  SA.SPRITES.forEach((name) => {
    const b = document.createElement('button');
    b.textContent = name;
    b.onclick = () => {
      sprite = name;
      [...$('sprites').children].forEach((c) => c.classList.toggle('on', c === b));
    };
    $('sprites').appendChild(b);
  });

  $('room').value = room;

  $('joinBtn').onclick = () => {
    room = $('room').value.trim().toUpperCase();
    const name = $('name').value.trim().slice(0, 12);
    if (!room || !name || !sprite) {
      $('joinMsg').textContent = 'Enter a room code, a name and pick a sprite.';
      return;
    }
    joined = true;
    sessionStorage.setItem('sa-room', room);
    sessionStorage.setItem('sa-joined', '1');
    connect();
    T.set('players/' + me, { name, sprite });
    render();
  };

  // Keypad (digits are placeholders for the ASL number signs in the design)
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', ''].forEach((d) => {
    const b = document.createElement('button');
    b.textContent = d;
    b.disabled = d === '';
    b.onclick = () => {
      if (d === 'C') bidStr = '';
      else if (bidStr.length < 2) bidStr += d;
      if (bidStr.startsWith('0')) bidStr = bidStr.replace(/^0+/, '');
      $('display').textContent = '$' + (bidStr || '0');
    };
    $('keypad').appendChild(b);
  });

  function remainingSeconds() {
    return Math.max(0, ((state.endsAt || 0) - Date.now()) / 1000);
  }

  $('bidBtn').onclick = () => {
    const limit = Math.min(SA.MAX_BID, priv.money || 0);
    const n = Number(bidStr);
    if (!Number.isInteger(n) || n < 1 || n > limit) {
      $('bidMsg').textContent = 'Bid between $1 and $' + limit + '.';
      return;
    }
    if (remainingSeconds() <= 0) {
      $('bidMsg').textContent = 'Bidding is closed.';
      return;
    }
    T.set('acts/' + me, { round: state.round, kind: 'bid', value: n });
    $('bidMsg').textContent = 'Bid sent: $' + n + '. You can change it until time runs out.';
  };

  $('subBtn').onclick = () => {
    if (!picked) {
      $('subMsg').textContent = 'Pick an item first.';
      return;
    }
    if (remainingSeconds() <= 0) {
      $('subMsg').textContent = 'Submissions are closed.';
      return;
    }
    T.set('acts/' + me, { round: state.round, kind: 'sub', value: picked });
    $('subMsg').textContent = 'Submitted.';
  };

  $('voteBtn').onclick = () => {
    if (!picked) {
      $('voteMsg').textContent = 'Pick an item first.';
      return;
    }
    if (remainingSeconds() <= 0) {
      $('voteMsg').textContent = 'Voting is closed.';
      return;
    }
    T.set('acts/' + me, { round: state.round, kind: 'vote', value: picked });
    $('voteMsg').textContent = 'Vote sent.';
  };

  function radioList(containerId, options) {
    const box = $(containerId);
    box.innerHTML = '';
    options.forEach((o) => {
      const label = document.createElement('label');
      label.style.display = 'block';
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = containerId;
      input.value = o.key;
      input.style.width = 'auto';
      input.checked = picked === o.key;
      input.onchange = () => { picked = o.key; };
      label.appendChild(input);
      label.appendChild(document.createTextNode(' ' + o.name));
      box.appendChild(label);
    });
  }

  function show(id) {
    ['join', 'wait', 'bid', 'sub', 'votePh', 'endPh'].forEach((s) => $(s).classList.toggle('hidden', s !== id));
  }

  function render() {
    if (state.round !== lastRound) {
      lastRound = state.round;
      bidStr = '';
      picked = null;
      $('display').textContent = '$0';
      $('bidMsg').textContent = '';
      $('subMsg').textContent = '';
      $('voteMsg').textContent = '';
    }
    if (!joined) return show('join');

    const ph = state.phase;
    const r = state.round || '';

    if (ph === 'end') {
      $('pts').textContent = (state.points && state.points[me]) || 0;
      return show('endPh');
    }
    if (ph === 'auction' && r.startsWith('item:')) {
      $('money').textContent = priv.money;
      $('bidBtn').disabled = priv.money < 1;
      return show('bid');
    }
    if (ph === 'cat' && r.startsWith('cat:')) {
      $('subText').textContent = state.catText || '';
      radioList('subList', (priv.items || []).map((it) => ({ key: it.key, name: it.name })));
      return show('sub');
    }
    if (ph === 'vote' && r.startsWith('vote:')) {
      $('voteText').textContent = state.catText || '';
      const opts = state.options || [];
      // With 3+ entries you can't vote for your own item. With 2, you can vote for either.
      radioList('voteList', opts.length >= 3 ? opts.filter((o) => o.owner !== me) : opts);
      return show('votePh');
    }
    $('waitMsg').textContent = ph === 'lobby'
      ? 'You are in. Waiting for the host to start...'
      : 'Hang tight. Waiting for the next round...';
    show('wait');
  }

  // Countdown
  setInterval(() => {
    const left = remainingSeconds();
    $('clock').textContent = state.endsAt && left > 0 ? Math.ceil(left) + 's' : '';
  }, 200);

  if (joined && room) connect();
  render();
})();
