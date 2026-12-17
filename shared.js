// Shared constants, helpers and the sync layer for Silent Auction.
// Both tv.html and phone.html load this file.

const SA = {
  START_MONEY: 100,
  MAX_BID: 99,
  MIN_PLAYERS: 4,
  MIN_ITEMS_PER_PLAYER: 2,
  AUCTION_SECONDS: 15,          // from the game notes
  CLUE_AT: [12, 8, 4],          // seconds remaining when clue 1, 2, 3 appear (assumed)
  CATEGORY_SECONDS: 10,         // from the game notes
  VOTE_SECONDS: 20,             // placeholder, not in the notes yet
  RESULT_PAUSE_MS: 3000,        // pause to show a result before the next item
  CLIP_PLAY_MS: 3000,           // each Ella GIF is 3 seconds
  CLIP_GAP_MS: 500,             // pause between the 3 loops
  CLIP_COUNT: 20,        // 10 originals plus 10 time-reversed copies (not mirrored)
  SPRITES: ['Dawn', 'Ryan', 'Tyler', 'Evan', 'Heidi', 'Haily', 'Ella', 'Aubry'],
};

function itemsNeeded(playerCount) {
  return Math.ceil(playerCount * 2.5);
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

// Sync layer. Uses Firebase Realtime Database when window.SA_FIREBASE_CONFIG is set,
// otherwise BroadcastChannel so the TV and phone can be tested in one browser.
class SATransport {
  constructor(room) {
    this.base = 'silentauction/' + room + '/';
    this.listeners = [];
    this.store = {};
    if (window.SA_FIREBASE_CONFIG && window.firebase) {
      if (!firebase.apps.length) firebase.initializeApp(window.SA_FIREBASE_CONFIG);
      this.db = firebase.database();
      this.mode = 'firebase';
    } else {
      this.mode = 'local';
      this.channel = new BroadcastChannel('silentauction-' + room);
      this.channel.onmessage = (e) => this._apply(e.data.path, e.data.value);
    }
  }

  set(path, value) {
    if (this.mode === 'firebase') return this.db.ref(this.base + path).set(value);
    this._apply(path, value);
    this.channel.postMessage({ path, value });
  }

  on(path, cb) {
    if (this.mode === 'firebase') {
      this.db.ref(this.base + path).on('value', (snap) => cb(snap.val()));
      return;
    }
    this.listeners.push({ path, cb });
    cb(this._get(path));
  }

  _get(path) {
    let o = this.store;
    for (const k of path.split('/').filter(Boolean)) {
      if (o === null || typeof o !== 'object' || !(k in o)) return null;
      o = o[k];
    }
    return o === undefined ? null : o;
  }

  _write(path, value) {
    const parts = path.split('/').filter(Boolean);
    let o = this.store;
    parts.slice(0, -1).forEach((k) => {
      if (typeof o[k] !== 'object' || o[k] === null) o[k] = {};
      o = o[k];
    });
    const last = parts[parts.length - 1];
    if (value === null || value === undefined) delete o[last];
    else o[last] = JSON.parse(JSON.stringify(value));
  }

  _apply(path, value) {
    this._write(path, value);
    this.listeners.forEach((l) => {
      if (l.path === path || l.path.startsWith(path + '/') || path.startsWith(l.path + '/')) {
        l.cb(this._get(l.path));
      }
    });
  }
}
