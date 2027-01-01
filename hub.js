/* Hub views: all users, affiliates and apps. Data comes from supabase/hub.sql in the first app's project.
   Uses $, esc, fmt, ago, tz, client, APPS, DEMO and stats from index.html. */
let hub = null, hubError = '', view = 'home', userQ = '', userApp = '';
const peso = (n) => '₱' + Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: Number(n || 0) % 1 ? 2 : 0, maximumFractionDigits: 2 });
const day = (ts) => new Date(ts).toLocaleDateString('en-PH', { ...tz, month: 'short', day: 'numeric' });
const appName = (id) => (hub?.apps.find(a => a.id === id) || APPS.find(a => a.id === id))?.name || id;

async function loadHub() {
  hubError = '';
  if (DEMO) { hub = hub || demoHub(); return renderHub(); }
  const { data, error } = await client(APPS[0]).rpc('lh_overview');
  hub = error ? null : data;
  if (error) hubError = error.code === 'PGRST202' ? 'The hub database is not set up yet. Run supabase/hub.sql once.' : error.message;
  renderHub();
}

/* Apps in APPS list their own users, and may also report sign-ups to the hub. One person is shown once per app:
   the app's own row, with the affiliate and payments the hub knows. */
function allUsers() {
  const key = (app, email) => app + ' ' + (email || '').toLowerCase();
  const reported = new Map((hub?.users || []).filter(u => u.email).map(u => [key(u.app, u.email), u]));
  const own = APPS.flatMap(a => (stats[a.id]?.users || []).map(u => {
    const h = reported.get(key(a.id, u.email));
    return { app: a.id, name: u.name, email: u.email, joined: u.joined, last_active: u.last_active, affiliate: h?.affiliate || null, paid: h?.paid || 0 };
  }));
  const listed = new Set(own.map(u => key(u.app, u.email)));
  return own.concat((hub?.users || []).filter(u => !u.email || !listed.has(key(u.app, u.email))))
    .sort((a, b) => new Date(b.last_active || 0) - new Date(a.last_active || 0));
}

function renderHub() {
  if (!$('views')) return;
  $('nav').querySelectorAll('button').forEach(b => b.setAttribute('aria-selected', b.dataset.v === view));
  ['home', 'rsvps', 'users', 'affiliates', 'apps'].forEach(v => $('v-' + v).hidden = v !== view);
  const users = allUsers(), affs = hub?.affiliates || [], sum = (list, k) => list.reduce((t, x) => t + Number(x[k] || 0), 0);
  const month = Date.now() - 30 * 864e5;
  const tile = (label, num, sub) => `<div class="card tile"><div class="label">${label}</div><div class="num">${num}</div><div class="sub">${sub}</div></div>`;
  $('totals').innerHTML =
    tile('All users', fmt(users.length), `${fmt(users.filter(u => new Date(u.last_active || 0) > month).length)} active in 30 days`) +
    tile('Sales', hub ? peso(sum(hub.apps, 'revenue')) : '–', 'all time') +
    tile('Affiliates', hub ? fmt(affs.length) : '–', hub ? `${peso(sum(affs, 'earned'))} earned` : '&nbsp;') +
    tile('To pay out', hub ? peso(sum(affs, 'unpaid')) : '–', 'unpaid commission');
  $('hubMsg').textContent = hubError;
  $('hubMsg').hidden = !hubError;
  renderUsers(); renderAffiliates(); renderApps();
}

function renderUsers() {
  const users = allUsers(), ids = [...new Set([...APPS.map(a => a.id), ...(hub?.apps.map(a => a.id) || [])])];
  $('appFilter').innerHTML = '<option value="">All apps</option>' + ids.map(id => `<option value="${esc(id)}"${id === userApp ? ' selected' : ''}>${esc(appName(id))}</option>`).join('');
  const q = userQ.toLowerCase();
  const list = users.filter(u => (!userApp || u.app === userApp) && `${u.name || ''} ${u.email || ''} ${u.ref || ''} ${u.affiliate || ''}`.toLowerCase().includes(q));
  $('allCount').textContent = `(${list.length})`;
  $('allRows').innerHTML = list.map(u => `<div class="row">
    <div class="grow"><b>${esc(u.name || u.email || u.ref)}</b><small>${esc(appName(u.app))}${u.name && u.email ? ' · ' + esc(u.email) : ''}${u.affiliate ? ' · via ' + esc(u.affiliate) : ''}</small></div>
    <div class="end">${ago(u.last_active)}<small>${Number(u.paid) ? 'paid ' + peso(u.paid) : 'joined ' + day(u.joined)}</small></div>
  </div>`).join('') || '<div class="empty">No users yet.</div>';
}

function renderAffiliates() {
  const affs = [...(hub?.affiliates || [])].sort((a, b) => b.unpaid - a.unpaid || b.earned - a.earned);
  $('affRows').innerHTML = affs.map(f => `<div class="row">
    <div class="grow"><b>${esc(f.name || f.code)}</b><small>${esc(f.code)} · ${fmt(f.referred)} referred · ${peso(f.sales)} sales</small>
      <small>${Object.entries(f.by_app).map(([id, v]) => `${esc(appName(id))} ${peso(v)}`).join(' · ') || 'No earnings yet'}</small></div>
    <div class="end">${peso(f.earned)}<small>${Number(f.unpaid) ? peso(f.unpaid) + ' unpaid' : 'all paid'}</small>
      ${Number(f.unpaid) ? `<button class="ghost" data-pay="${esc(f.code)}">Mark paid</button>` : ''}</div>
  </div>`).join('') || '<div class="empty">No affiliates yet. They appear when an app reports one.</div>';

  const names = { 'affiliate.created': 'New affiliate', 'user.signed_up': 'Signed up', 'user.active': 'Active', 'cafe.created': 'New café',
    'payment.received': 'Payment', 'subscription.paid': 'Subscription paid', 'cafe.suspended': 'Suspended', 'cafe.resumed': 'Resumed', test: 'Test',
    'voucher.created': 'New voucher', 'voucher.redeemed': 'Voucher used' };
  $('feed').innerHTML = (hub?.activity || []).map(e => `<div class="row">
    <div class="grow"><b>${esc(names[e.type] || e.type)}${e.amount ? ' ' + peso(e.amount) : ''}</b><small>${esc(appName(e.app))}${e.who ? ' · ' + esc(e.who) : ''}${e.affiliate ? ' · via ' + esc(e.affiliate) : ''}</small></div>
    <div class="end">${ago(e.at)}</div></div>`).join('') || '<div class="empty">No activity yet.</div>';
}

function renderApps() {
  const rows = (hub?.apps || []).map(a => `<div class="row">
    <div class="grow"><b>${esc(a.name)}</b><small>${fmt(a.users)} user${a.users === 1 ? '' : 's'} · ${fmt(a.active_30)} active · ${peso(a.revenue)} sales · ${Number(a.percent)}% commission</small>
      <small>${a.last_event ? 'Last event ' + day(a.last_event) : a.connected ? 'Key saved, no events yet' : 'Not connected yet'}</small></div>
    <div class="end"><button class="ghost" data-edit="${esc(a.id)}">Edit</button></div></div>`);
  $('appRows').innerHTML = rows.join('') || '<div class="empty">No apps yet.</div>';
}

function editApp(a) {
  const f = $('appForm');
  f.hidden = false;
  f.app_id.value = a?.id || ''; f.app_id.readOnly = !!a;
  f.app_name.value = a?.name || ''; f.app_url.value = a?.url || ''; f.app_percent.value = a ? Number(a.percent) : 30;
  f.app_secret.value = '';
  $('formTitle').textContent = a ? 'Edit ' + a.name : 'Add an app';
  $('formErr').textContent = '';
  feedUrl();
  f.scrollIntoView({ behavior: 'smooth' });
}
const feedUrl = () => $('feedUrl').textContent = `${APPS[0].supabaseUrl}/functions/v1/lh-ingest?app=${$('appForm').app_id.value || '<id>'}`;

$('nav').onclick = (e) => { const b = e.target.closest('button'); if (b) { view = b.dataset.v; renderHub(); } };
$('allQ').oninput = (e) => { userQ = e.target.value; renderUsers(); };
$('appFilter').onchange = (e) => { userApp = e.target.value; renderUsers(); };
$('addApp').onclick = () => editApp(null);
$('cancelApp').onclick = () => $('appForm').hidden = true;
$('appForm').app_id.oninput = feedUrl;
$('appRows').onclick = (e) => { const b = e.target.closest('[data-edit]'); if (b) editApp(hub.apps.find(a => a.id === b.dataset.edit)); };

$('genKey').onclick = () => {
  $('appForm').app_secret.value = [...crypto.getRandomValues(new Uint8Array(32))].map(b => b.toString(16).padStart(2, '0')).join('');
};

$('appForm').onsubmit = async (e) => {
  e.preventDefault();
  const f = e.target, v = { app_id: f.app_id.value.trim(), app_name: f.app_name.value.trim(), app_url: f.app_url.value.trim(),
    app_percent: Number(f.app_percent.value), app_secret: f.app_secret.value.trim() };
  if (DEMO) {
    const old = hub.apps.find(a => a.id === v.app_id);
    const next = { id: v.app_id, name: v.app_name, url: v.app_url, percent: v.app_percent, connected: !!v.app_secret || !!old?.connected };
    old ? Object.assign(old, next) : hub.apps.push({ users: 0, active_30: 0, revenue: 0, commission: 0, last_event: null, ...next });
  } else {
    const { error } = await client(APPS[0]).rpc('lh_save_app', v);
    if (error) return $('formErr').textContent = error.message;
  }
  f.hidden = true;
  loadHub();
};

$('affRows').onclick = async (e) => {
  const b = e.target.closest('[data-pay]'); if (!b) return;
  const f = hub.affiliates.find(x => x.code === b.dataset.pay);
  if (!confirm(`Have you sent ${peso(f.unpaid)} to ${f.name || f.code}?\nThis only records the payout. It does not send money.`)) return;
  if (DEMO) f.unpaid = 0;
  else {
    const { error } = await client(APPS[0]).rpc('lh_mark_paid', { aff_code: f.code, expected: f.unpaid });
    if (error) alert(error.message);
  }
  loadHub();
};

function demoHub() {
  const ago_ = (h) => new Date(Date.now() - h * 3600e3).toISOString();
  const app = (id, name, users, active_30, revenue, commission) => ({ id, name, url: '', percent: 30, users, active_30, revenue, commission, connected: users > 0, last_event: users ? ago_(2) : null });
  const u = (app, name, affiliate, paid, h) => ({ app, name, email: name.toLowerCase().replace(' ', '.') + '@example.com', ref: name, affiliate, paid, joined: ago_(h + 200), last_active: ago_(h) });
  return {
    apps: [app('walletwise', 'Walletwise', 2, 2, 598, 179.4), app('togetherly', 'Togetherly', 1, 1, 199, 59.7), app('rentora', 'Rentora', 0, 0, 0, 0), app('cafe', 'Cafe A La Calle POS', 1, 1, 999, 299.7)],
    users: [u('walletwise', 'Ana Reyes', 'MARIA10', 299, 1), u('cafe', 'Kape Juan', 'JOSH22', 999, 5), u('togetherly', 'Bea Santos', 'MARIA10', 199, 26), u('walletwise', 'Mark Lim', null, 299, 90)],
    affiliates: [
      { code: 'MARIA10', name: 'Maria Cruz', referred: 2, sales: 498, earned: 149.4, unpaid: 149.4, by_app: { walletwise: 89.7, togetherly: 59.7 } },
      { code: 'JOSH22', name: 'Josh Tan', referred: 1, sales: 999, earned: 299.7, unpaid: 0, by_app: { cafe: 299.7 } }],
    activity: [{ app: 'walletwise', type: 'payment.received', at: ago_(1), who: 'Ana Reyes', affiliate: 'MARIA10', amount: 299 },
      { app: 'cafe', type: 'subscription.paid', at: ago_(5), who: 'Kape Juan', affiliate: 'JOSH22', amount: 999 }],
  };
}
