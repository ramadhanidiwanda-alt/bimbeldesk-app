// Fills the page. Text always goes in through textContent, never as HTML, so a name cannot become code.
const el = (tag, text, className) => { const n = document.createElement(tag); if (text !== undefined) n.textContent = text; if (className) n.className = className; return n; };
const row = (title, note, side, sideClass) => {
  const li = el('li'), left = el('div');
  left.append(el('strong', title), el('span', note));
  li.append(left);
  if (side) li.append(el('span', side, `side ${sideClass ?? ''}`));
  return li;
};
const rupiah = n => `Rp${n.toLocaleString('id-ID')}`;
const day = iso => new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const ATTENDANCE = { present: 'Present', excused: 'Excused', excused_late: 'Late notice', sick: 'Sick', absent: 'Absent' };
const HELP = {
  unreachable: 'BimbelDesk did not answer. Check BIMBELDESK_URL and your connection.', plan_required: 'The institution has no Pro plan at the moment.',
  key_revoked: 'The key was revoked. Make a new one.', key_expired: 'The key has expired. Make a new one.', invalid_key: 'The key is not right. Copy it again.', rate_limited: 'Too many requests. Wait a minute.',
};

const PARTS = {
  sessions: { empty: 'No sessions today.', draw: s => row(`${s.time}  ${s.title}`, `${s.tutor}, ${s.minutes} minutes, ${s.students} ${s.students === 1 ? 'student' : 'students'}`,
    s.cancelled ? 'Cancelled' : s.recorded === s.students ? 'Recorded' : `${s.recorded} of ${s.students} recorded`, s.cancelled ? 'quiet' : s.recorded === s.students ? 'good' : 'wait') },
  invoices: { empty: 'Everything is paid.', sum: d => rupiah(d.reduce((n, i) => n + i.balance, 0)), sort: (a, b) => a.due.localeCompare(b.due),
    draw: i => row(i.student, `${i.what}, due ${day(i.due)}${i.daysOverdue > 0 ? `, ${i.daysOverdue} days late` : ''}`, rupiah(i.balance), i.daysOverdue > 0 ? 'late' : '') },
  attendance: { empty: 'Nothing recorded yet.', draw: a => row(a.student, `${a.session}, ${day(a.date)}`, ATTENDANCE[a.status] ?? 'Other', a.status === 'present' ? 'good' : a.status === 'absent' ? 'late' : 'wait') },
  students: { empty: 'No active students yet.', sum: (d, more) => `${d.length}${more ? '+' : ''}`, sort: (a, b) => a.name.localeCompare(b.name), draw: s => row(s.name, [s.grade, s.guardian].filter(Boolean).join(', ')) },
};

async function load(name) {
  const part = PARTS[name], box = document.getElementById(name);
  try {
    const res = await fetch(`/data/${name}`), body = await res.json();
    if (!res.ok) throw new Error(body.error === 'missing_scope' ? `The key may not read this. It needs ${body.scope}.` : HELP[body.error] ?? `Could not load this (${body.error}).`);
    const list = el('ul');
    list.append(...(part.sort ? body.data.sort(part.sort) : body.data).map(part.draw));
    box.replaceChildren(...(part.sum && body.data.length ? [el('p', part.sum(body.data, body.more), 'total')] : []), body.data.length ? list : el('p', part.empty, 'empty'),
      ...(body.more ? [el('p', `Only the newest ${body.data.length} are shown and counted.`, 'empty')] : []));
    return true;
  } catch (e) {
    box.replaceChildren(el('p', e instanceof TypeError ? 'The dashboard server is not running.' : e.message, 'problem'));
    return false;
  }
}

const button = document.getElementById('refresh'), status = document.getElementById('status');
async function refresh() {
  button.disabled = true;
  document.getElementById('date').textContent = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const ok = await Promise.all(Object.keys(PARTS).map(load));
  status.textContent = `${ok.every(Boolean) ? 'Updated' : 'Partly updated'} at ${new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
  button.disabled = false;
}
button.addEventListener('click', refresh);
setInterval(refresh, 5 * 60_000);
refresh();
