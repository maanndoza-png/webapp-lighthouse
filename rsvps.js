/* RSVPs view: who signed up for the meetup. Data comes from supabase/functions/lh-rsvps in the Booking App project.
   Uses $, esc, ago, tz, client, APPS and DEMO from index.html, and day from hub.js. */
const RSVP_API = 'https://wqngwiagcoehytfbexil.supabase.co/functions/v1/lh-rsvps';
const RSVP_EVENTS = { 'eastwood-2027-01-09': 'Eastwood City Founders Meetup · Sat, Jan 9, 10:00 AM' };
const RSVP_PAGE = 'https://eastwood-meetup.maann-booking.pages.dev/eastwood';
const RSVP_CAP = 15;
let rsvps = null, rsvpError = '';

async function loadRsvps() {
  rsvpError = '';
  if (DEMO) { rsvps = demoRsvps(); return renderRsvps(); }
  try {
    const { data } = await client(APPS[0]).auth.getSession();
    if (!data.session) throw new Error('Sign in to MindVault to see the RSVPs.');
    const res = await fetch(RSVP_API, { headers: { Authorization: 'Bearer ' + data.session.access_token } });
    const out = await res.json();
    if (!res.ok) throw new Error(out.error);
    rsvps = out.rsvps;
  } catch (e) { rsvps = null; rsvpError = e.message || 'Could not load the RSVPs.'; }
  renderRsvps();
}
function clearRsvps() { rsvps = null; rsvpError = ''; renderRsvps(); }

const rsvpMatches = () => {
  const q = $('rsvpQ').value.trim().toLowerCase();
  return (rsvps || []).filter(r => `${r.full_name} ${r.email} ${r.mobile} ${r.business || ''} ${r.ref}`.toLowerCase().includes(q));
};

function renderRsvps() {
  const list = rsvpMatches();
  $('rsvpCount').textContent = rsvps ? `(${list.length})` : '';
  $('rsvpTab').textContent = rsvps?.length ? `RSVPs (${rsvps.length})` : 'RSVPs';
  $('rsvpErr').textContent = rsvpError; $('rsvpErr').hidden = !rsvpError;
  const row = r => `<div class="row">
    <div class="grow"><b>${esc(r.full_name)}</b>
      <div><a href="mailto:${esc(encodeURIComponent(r.email).replace('%40', '@'))}">${esc(r.email)}</a></div>
      <small>${esc(r.mobile)}${r.business ? ' · ' + esc(r.business) : ''}</small>
      ${RSVP_EVENTS[r.event] && Object.keys(RSVP_EVENTS).length === 1 ? '' : `<small>${esc(RSVP_EVENTS[r.event] || r.event)}</small>`}</div>
    <div class="end">${ago(r.created_at)}<small>${esc(r.ref)}</small></div>
  </div>`;
  const searching = !!$('rsvpQ').value.trim();
  const group = (name, status, cap, empty) => {
    const rows = list.filter(r => (r.status || 'confirmed') === status);
    return `<div class="tablebar rsvpgroup"><h3>${name} <span class="muted">(${rows.length}${cap})</span></h3>
      ${rows.length ? `<button class="ghost" data-copy="${status}">Copy emails</button>` : ''}</div>` +
      (rows.map(row).join('') || `<div class="empty">${searching ? 'No match here.' : empty}</div>`);
  };
  // Waitlist is oldest first, so the next person in line is on top.
  list.sort((a, b) => a.status === 'waitlist' && b.status === 'waitlist' ? a.created_at.localeCompare(b.created_at) : 0);
  $('rsvpRows').innerHTML = !rsvps ? (rsvpError ? '' : '<div class="empty">Loading…</div>')
    : group('Confirmed', 'confirmed', searching ? '' : ' of ' + RSVP_CAP, 'No RSVPs yet. They show up here as soon as someone signs up.')
      + group('Waitlist', 'waitlist', '', `Nobody is waiting. People can join once all ${RSVP_CAP} seats are taken.`);
}

$('rsvpHint').textContent = Object.values(RSVP_EVENTS).join(', ');
$('rsvpQ').oninput = renderRsvps;
$('rsvpPage').href = RSVP_PAGE;
$('rsvpPage').textContent = RSVP_PAGE.replace('https://', '') + ' ↗';
$('copyPage').onclick = async () => {
  const b = $('copyPage');
  try { await navigator.clipboard.writeText(RSVP_PAGE); b.textContent = 'Copied'; }
  catch { b.textContent = 'Could not copy'; }
  setTimeout(() => b.textContent = 'Copy link', 1500);
};
$('rsvpRows').onclick = async e => {
  const b = e.target.closest('[data-copy]');
  if (!b) return;
  try { await navigator.clipboard.writeText(rsvpMatches().filter(r => (r.status || 'confirmed') === b.dataset.copy).map(r => r.email).join(', ')); b.textContent = 'Copied'; }
  catch { b.textContent = 'Could not copy'; }
  setTimeout(() => b.textContent = 'Copy emails', 1500);
};

function demoRsvps() {
  return [['Ana Reyes', 'Reyes Bakery', 0.3], ['Jun Cruz', null, 4], ['Bea Santos', 'Santos Realty', 27]].map(([full_name, business, h], i) => ({
    created_at: new Date(Date.now() - h * 3600e3).toISOString(), event: 'eastwood-2027-01-09', ref: 'EW-DEMO0' + i, full_name, business, status: i ? 'confirmed' : 'waitlist',
    email: full_name.toLowerCase().replace(' ', '.') + '@example.com', mobile: '0917 000 000' + i }));
}
