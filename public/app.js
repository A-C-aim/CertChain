// Small helper to select elements by their IDs.
const $ = (id) => document.getElementById(id);
// Keep the demo PIN in memory only; it is cleared when the issuer signs out.
let pin = '';
// All API calls use this helper. Issuer requests include the PIN in a custom header.
const api = async (url, options = {}) => {
  const res = await fetch(url, {
    ...options,
    headers: { ...(options.headers || {}), ...(pin ? { 'x-issuer-pin': pin } : {}) },
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
};
// Display results using textContent rather than interpreting user data as HTML.
function message(id, title, body, type = '', fields = [], actions = []) {
  const root = $(id);
  root.replaceChildren();
  const card = document.createElement('div');
  card.className = 'message ' + type;
  const h = document.createElement('h3');
  h.textContent = title;
  card.append(h);
  if (body) {
    const p = document.createElement('p');
    p.textContent = body;
    card.append(p);
  }
  for (const [label, value] of fields) {
    const p = document.createElement('p');
    p.textContent = label;
    const code = document.createElement('code');
    code.textContent = value;
    p.append(code);
    card.append(p);
  }
  for (const [label, fn] of actions) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'small';
    b.textContent = label;
    b.onclick = fn;
    card.append(b);
  }
  root.append(card);
}
// Switch between the public verifier and issuer dashboard without reloading.
function show(view) {
  $('verify-view').hidden = view !== 'verify';
  $('issue-view').hidden = view !== 'issue';
  document
    .querySelectorAll('.nav')
    .forEach((b) => b.classList.toggle('active', b.dataset.view === view));
}
document.querySelectorAll('.nav').forEach((b) => (b.onclick = () => show(b.dataset.view)));
// QR links prefill the certificate ID to make record lookup easier.
const qrId = new URLSearchParams(location.search).get('verify');
if (qrId) $('verify-id').value = qrId;
// Display the current local Ethereum registry and block number.
async function network() {
  try {
    const n = await api('/api/network');
    $('chain-status').textContent =
      'Connected • Chain ID ' + n.chainId + ' • Block ' + n.block;
    $('network-address').textContent = n.contract;
  } catch {
    $('chain-status').textContent = 'Registry unavailable';
  }
}
network();
// Full verification uploads a PDF; lookup only retrieves its blockchain record.
async function verify(full) {
  const id = $('verify-id').value.trim();
  if (!id) {
    message('verify-message', 'Enter a certificate ID', '', 'error');
    return;
  }
  try {
    let r;
    if (full) {
      if (!$('verify-pdf').files[0])
        throw new Error('Select a PDF to verify its integrity.');
      const data = new FormData();
      data.append('id', id);
      data.append('pdf', $('verify-pdf').files[0]);
      r = await api('/api/verify', { method: 'POST', body: data });
    } else r = await api('/api/certificate/' + encodeURIComponent(id));
    const fields = [
      ['Registered SHA-256', r.hash],
      ['Registry address', r.contract],
      ['Issuer wallet', r.issuer],
      ['Registered at', r.issuedAt],
    ];
    if (full) fields.splice(1, 0, ['Uploaded PDF SHA-256', r.uploadedHash]);
    // Explain the result clearly: revoked, lookup only, matching PDF, or mismatch.
    if (r.revoked)
      message(
        'verify-message',
        'Certificate revoked',
        'The issuing authority has revoked this record.',
        'error',
        fields,
      );
    else if (!full)
      message(
        'verify-message',
        'Blockchain record found',
        'Active record. Upload the original PDF to verify it.',
        'warning',
        fields,
      );
    else if (r.match)
      message(
        'verify-message',
        '✓ Authentic PDF',
        'The file exactly matches the active blockchain record. This does not independently validate the underlying achievement.',
        '',
        fields,
      );
    else
      message(
        'verify-message',
        'PDF does not match',
        'The uploaded file differs from the blockchain-registered original.',
        'error',
        fields,
      );
  } catch (e) {
    message('verify-message', 'Verification unsuccessful', e.message, 'error');
  }
}
$('verify-form').onsubmit = (e) => {
  e.preventDefault();
  verify(true);
};
$('lookup').onclick = () => verify(false);
if (qrId) verify(false);
// Unlock the dashboard only after a successful authenticated API request.
$('login-form').onsubmit = async (e) => {
  e.preventDefault();
  pin = $('pin').value.trim();
  try {
    await refresh();
    $('login-panel').hidden = true;
    $('dashboard').hidden = false;
    $('pin').value = '';
  } catch (err) {
    pin = '';
    message('login-message', 'Access denied', err.message, 'error');
  }
};
// Clear the session and remove issuer records from the page.
$('logout').onclick = () => {
  pin = '';
  $('dashboard').hidden = true;
  $('login-panel').hidden = false;
  $('records').replaceChildren();
  $('issue-message').replaceChildren();
  $('login-message').replaceChildren();
};
// Download the original registered PDF without exposing a public file URL.
async function download(id) {
  try {
    const res = await fetch('/api/issuer/pdf/' + id, { headers: { 'x-issuer-pin': pin } });
    if (!res.ok) throw new Error('Could not download PDF');
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = 'CertiChain-' + id + '.pdf';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (err) {
    message('issue-message', 'Download failed', err.message, 'error');
  }
}
// Reuse the verification page for a selected certificate.
function preview(id) {
  $('verify-id').value = id;
  show('verify');
  verify(false);
}
// Ask for confirmation before making the irreversible revocation transaction.
async function revoke(id) {
  if (!confirm('Revoke this certificate permanently?')) return;
  try {
    await api('/api/issuer/revoke/' + id, { method: 'POST' });
    await refresh();
    await network();
    message(
      'issue-message',
      'Certificate revoked',
      'The blockchain registry has been updated.',
    );
  } catch (e) {
    message('issue-message', 'Revocation failed', e.message, 'error');
  }
}
function cell(row, content) {
  const td = document.createElement('td');
  if (typeof content === 'string') td.textContent = content;
  else td.append(content);
  row.append(td);
  return td;
}
function action(label, fn, extra = '') {
  const b = document.createElement('button');
  b.className = 'small ' + extra;
  b.textContent = label;
  b.onclick = fn;
  return b;
}
// Update dashboard totals and rebuild the certificate table using current chain status.
async function refresh() {
  const rows = await api('/api/issuer/records');
  $('count-all').textContent = rows.length;
  $('count-active').textContent = rows.filter((r) => !r.revoked).length;
  $('count-revoked').textContent = rows.filter((r) => r.revoked).length;
  const tbody = $('records');
  tbody.replaceChildren();
  if (!rows.length) {
    const tr = document.createElement('tr');
    const td = cell(tr, 'No certificates issued yet.');
    td.colSpan = 4;
    tbody.append(tr);
  }
  for (const r of rows) {
    const tr = document.createElement('tr');
    const name = document.createElement('div');
    name.textContent = r.name;
    const sub = document.createElement('small');
    sub.textContent = r.title;
    name.append(sub);
    cell(tr, name);
    const code = document.createElement('code');
    code.textContent = r.id;
    cell(tr, code);
    const badge = document.createElement('span');
    badge.className = 'pill' + (r.revoked ? ' revoked' : '');
    badge.textContent = r.revoked ? 'Revoked' : 'Active';
    cell(tr, badge);
    const buttons = document.createElement('div');
    buttons.append(
      action('PDF', () => download(r.id)),
      action('Look up', () => preview(r.id)),
    );
    if (!r.revoked) buttons.append(action('Revoke', () => revoke(r.id), 'danger'));
    cell(tr, buttons);
    tbody.append(tr);
  }
}
// Send the standardized fields to the backend, then display the transaction and download actions.
$('issue-form').onsubmit = async (e) => {
  e.preventDefault();
  const button = e.target.querySelector('button[type=submit],button');
  button.disabled = true;
  button.textContent = 'Registering…';
  try {
    const r = await api('/api/issuer/issue', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(Object.fromEntries(new FormData(e.target))),
    });
    message(
      'issue-message',
      '✓ Certificate registered',
      'Download the standardized PDF and share it with the student.',
      '',
      [
        ['Certificate ID', r.id],
        ['SHA-256', r.hash],
        ['Transaction hash', r.tx],
        ['Block', r.block],
      ],
      [
        ['Download PDF', () => download(r.id)],
        ['Look up certificate', () => preview(r.id)],
      ],
    );
    e.target.reset();
    await refresh();
    await network();
  } catch (err) {
    message('issue-message', 'Issuance failed', err.message, 'error');
  } finally {
    button.disabled = false;
    button.textContent = 'Generate & register certificate';
  }
};
