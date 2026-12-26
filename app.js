const app = document.getElementById('app');
let db, me = null, people = [], notes = [], items = [], tab = 'Notes', view = null, list, recovering = location.hash.includes('type=recovery'), loadedFor = null;

const h = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(Boolean)); return e; };
const btn = (label, onclick, className = '') => h('button', { textContent: label, onclick, className });
const input = (placeholder, type = 'text') => h('input', { placeholder, type, ariaLabel: placeholder });
const hero = (title, sub, extra) => h('div', { className: 'hero' }, h('h1', { textContent: title }), h('p', { textContent: sub }), extra);
const bar = h('p', { id: 'msg', role: 'alert' });
app.before(bar);
const say = t => bar.textContent = t || '';
const nick = id => people.find(p => p.id === id)?.nick || 'your friend';
const run = async q => { const r = await q; say(r.error?.message); return !r.error; };

function loginScreen() {
  const email = input('Email', 'email'), code = input('Your code', 'password');
  const name = input('Your name'), nickname = input('Your nickname');
  const newEmail = input('Your email', 'email'), newCode = input('Create your code (6+ characters)', 'password');
  app.replaceChildren(hero('Our Space', 'Just the two of us.'),
    h('h2', { textContent: 'Unlock' }), email, code,
    h('div', { className: 'row' },
      btn('Unlock', () => {
        if (!email.value.trim() || !code.value) return say('Type your email and code.');
        run(db.auth.signInWithPassword({ email: email.value.trim(), password: code.value }));
      }),
      btn('I forgot my code', async () => {
        if (!email.value.trim()) return say('Type your email first.');
        if (await run(db.auth.resetPasswordForEmail(email.value.trim(), { redirectTo: location.origin }))) say('If you already have an account, a reset link is on its way.');
      }, 'off')),
    h('h2', { textContent: 'First time here' }), name, nickname, newEmail, newCode,
    btn('Continue', async () => {
      if (!name.value.trim() || !nickname.value.trim() || !newEmail.value.trim() || newCode.value.length < 6) return say('Fill all four boxes. Your code needs 6+ characters.');
      const ok = await run(db.auth.signUp({ email: newEmail.value.trim(), password: newCode.value,
        options: { emailRedirectTo: location.origin, data: { name: name.value.trim(), nick: nickname.value.trim() } } }));
      if (ok) say('Check your email (and spam) to confirm, then unlock.');
    }));
}

function resetScreen() {
  const code = input('New code (6+ characters)', 'password');
  app.replaceChildren(hero('New code', 'Choose one you will remember.'), code,
    btn('Save new code', async () => {
      if (await run(db.auth.updateUser({ password: code.value }))) { recovering = false; history.replaceState(null, '', '/'); start(); }
    }));
}

async function load() {
  const [p, n, i] = await Promise.all([
    db.from('profiles').select(), db.from('notes').select().order('created_at', { ascending: false }),
    db.from('items').select().eq('removed', false).order('done').order('created_at', { ascending: false })]);
  const error = p.error || n.error || i.error;
  if (error) { say(error.message); return false; }
  people = p.data; notes = n.data; items = i.data; return true;
}

function drawPad() {
  const c = h('canvas', { width: 300, height: 150 }), x = c.getContext('2d'), lines = [];
  let line;
  x.strokeStyle = '#fff'; x.lineWidth = 2;
  const point = e => { const r = c.getBoundingClientRect(); return [Math.round((e.clientX - r.left) * 300 / r.width), Math.round((e.clientY - r.top) * 150 / r.height)]; };
  c.onpointerdown = e => { c.setPointerCapture(e.pointerId); line = [point(e)]; lines.push(line); };
  c.onpointermove = e => { if (!line) return; const a = line.at(-1), b = point(e); line.push(b); x.beginPath(); x.moveTo(...a); x.lineTo(...b); x.stroke(); };
  c.onpointerup = c.onpointercancel = () => line = null;
  return { c, data: () => lines.map(l => l.join(' ')).join(';'), clear: () => { lines.length = 0; x.clearRect(0, 0, 300, 150); } };
}

function drawing(data) {
  const make = t => document.createElementNS('http://www.w3.org/2000/svg', t), svg = make('svg');
  svg.setAttribute('viewBox', '0 0 300 150');
  for (const l of data.split(';')) {
    const p = make('polyline');
    p.setAttribute('points', l); p.setAttribute('fill', 'none'); p.setAttribute('stroke', '#fff'); p.setAttribute('stroke-width', 2);
    svg.append(p);
  }
  return svg;
}

function noteForm() {
  const text = h('textarea', { rows: 3, placeholder: 'Write something just for them', ariaLabel: 'Note' }), pad = drawPad();
  return h('div', {}, text, h('small', { textContent: 'Or draw below' }), pad.c,
    h('div', { className: 'row' }, btn('Send note', async () => {
      if (!text.value.trim() && !pad.data()) return say('Write or draw something first.');
      if (await run(db.from('notes').insert({ body: text.value.trim(), draw: pad.data() }))) { text.value = ''; pad.clear(); refresh(); }
    }), btn('Clear drawing', pad.clear, 'off')));
}

function itemForm() {
  const text = input('What do we want to achieve?');
  const kind = h('select', { ariaLabel: 'Type' }, ...['Goal', 'Plan', 'Task'].map(v => h('option', { textContent: v })));
  const who = h('select', { ariaLabel: 'For' }, h('option', { value: 'both', textContent: 'Both of us' }), ...people.map(p => h('option', { value: p.id, textContent: p.nick })));
  return h('div', {}, text, kind, who, btn('Add', async () => {
    if (!text.value.trim()) return;
    if (await run(db.from('items').insert({ body: text.value.trim(), kind: kind.value, who: who.value }))) { text.value = ''; refresh(); }
  }));
}

const itemCard = i => h('div', { className: 'card' + (i.done ? ' done' : '') },
  h('span', { textContent: i.body }),
  h('small', { textContent: `${i.kind} for ${i.who === 'both' ? 'both of us' : nick(i.who)}` }),
  h('div', { className: 'row' },
    btn(i.done ? 'Reopen' : 'Mark done', async () => { if (await run(db.from('items').update({ done: !i.done }).eq('id', i.id))) refresh(); }),
    btn('Remove', async () => { if (confirm('Remove this?') && await run(db.from('items').update({ removed: true }).eq('id', i.id))) refresh(); }, 'off')));

// Only the list is redrawn on updates, so typing is never lost
function drawList() {
  const empty = t => [h('p', { textContent: t })];
  let cards;
  if (view) {
    const mine = items.filter(i => i.who === view || i.who === 'both');
    cards = [h('h2', { textContent: people.find(p => p.id === view).name }),
      h('p', { textContent: `${mine.filter(i => !i.done).length} still to do, ${mine.filter(i => i.done).length} achieved` }), ...mine.map(itemCard)];
  } else if (tab === 'Notes') {
    cards = notes.length ? notes.map(n => h('div', { className: 'card' },
      h('small', { textContent: `From ${nick(n.from_id)}, ${new Date(n.created_at).toLocaleDateString()}` }),
      h('span', { textContent: n.body }), n.draw && drawing(n.draw))) : empty('No notes yet. Leave the first one.');
  } else cards = items.length ? items.map(itemCard) : empty('Add your first goal.');
  list.replaceChildren(...cards);
}

function home() {
  list = h('div');
  const names = h('div', { className: 'row' }, ...people.map(p => btn(p.nick, () => { view = p.id; home(); }, view === p.id ? '' : 'off')),
    btn('Turn on notifications', enablePush, 'off'),
    btn('Lock', () => db.auth.signOut(), 'off'));
  app.replaceChildren(hero(`Hey, ${nick(me.id)}`, 'Tap a name to check in.', names),
    h('div', { className: 'row' }, ...['Notes', 'Goals and tasks'].map(t => btn(t, () => { tab = t; view = null; home(); }, !view && tab === t ? '' : 'off'))),
    view ? '' : tab === 'Notes' ? noteForm() : itemForm(), list);
  drawList();
}

async function refresh() { if (me && await load() && list) drawList(); }

async function start() {
  const { data: { session } } = await db.auth.getSession();
  me = session?.user || null;
  if (recovering) return resetScreen();
  if (!me) { loadedFor = null; view = null; people = []; notes = []; items = []; return loginScreen(); }
  if (loadedFor === me.id) return;
  loadedFor = me.id;
  const { name, nick: n } = me.user_metadata;
  const saved = await run(db.from('profiles').upsert({ id: me.id, name, nick: n }, { onConflict: 'id', ignoreDuplicates: true }));
  if (saved && await load()) home();
  else { loadedFor = null; app.replaceChildren(btn('Lock and go back', () => db.auth.signOut())); }
}

if (SUPABASE_URL.startsWith('PASTE')) app.textContent = 'Add your Supabase details in config.js.';
else {
  db = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
  db.auth.onAuthStateChange(event => { if (event === 'PASSWORD_RECOVERY') recovering = true; setTimeout(start); });
  db.channel('space').on('postgres_changes', { event: '*', schema: 'public' }, refresh).subscribe();
  document.addEventListener('visibilitychange', () => document.hidden || refresh());
}

// Phone notifications
const PUSH_KEY = "BGd3ceILt1aIfYLrOQoW6c4QcD7CQPnZQr0okZarFxfUzWWibsJyCTTDfStOImkS2Tc2xXQy8wks7Sr6fpy2aJo";
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');

async function enablePush() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window))
    return say('Open this in Chrome on Android. On iPhone, add it to your Home Screen and open it from that icon.');
  try {
    if (await Notification.requestPermission() !== 'granted') return say('Notifications are blocked. Allow them in your phone settings.');
    const reg = await navigator.serviceWorker.ready;
    const key = Uint8Array.from(atob(PUSH_KEY.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    if (await run(db.from('push_subs').upsert({ endpoint: sub.endpoint, user_id: me.id, sub: sub.toJSON() }))) say('Notifications are on for this phone.');
  } catch (e) { say(e.message); }
}
