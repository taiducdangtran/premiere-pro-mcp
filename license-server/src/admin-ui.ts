// Self-contained admin panel (single HTML string) served at GET /admin.
// No auth to load the page; every API call sends the ADMIN_TOKEN the user pastes
// (kept in sessionStorage). Same-origin fetch → no CORS. See src/index.ts.

export const ADMIN_HTML = `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>PremierePro-MCP — License Admin</title>
<style>
  :root { --bg:#f6f7fb; --card:#fff; --line:#e6e8ef; --ink:#1c2030; --muted:#6b7280; --accent:#6d5efc; }
  * { box-sizing:border-box; }
  body { margin:0; font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif; background:var(--bg); color:var(--ink); }
  .wrap { max-width:960px; margin:0 auto; padding:28px 20px 60px; }
  h1 { font-size:20px; margin:0 0 4px; }
  .sub { color:var(--muted); margin:0 0 22px; font-size:13px; }
  .card { background:var(--card); border:1px solid var(--line); border-radius:12px; padding:18px; margin-bottom:18px; }
  label { display:block; font-size:12px; color:var(--muted); margin:0 0 4px; }
  input, select { width:100%; padding:9px 11px; border:1px solid var(--line); border-radius:8px; font:inherit; background:#fff; }
  .row { display:flex; gap:12px; flex-wrap:wrap; align-items:flex-end; }
  .row > div { flex:1; min-width:120px; }
  button { background:var(--accent); color:#fff; border:0; border-radius:8px; padding:9px 16px; font:inherit; font-weight:600; cursor:pointer; }
  button.ghost { background:#fff; color:var(--ink); border:1px solid var(--line); font-weight:500; padding:6px 12px; }
  button.danger { background:#fff; color:#d33; border:1px solid #f3c5c5; font-weight:500; padding:5px 11px; }
  button:active { transform:translateY(1px); }
  table { width:100%; border-collapse:collapse; font-size:14px; }
  th, td { text-align:left; padding:9px 8px; border-bottom:1px solid var(--line); }
  th { font-size:12px; color:var(--muted); font-weight:600; }
  td.key { font-family:ui-monospace,SFMono-Regular,Menlo,monospace; font-size:12.5px; }
  .b { display:inline-block; padding:2px 9px; border-radius:999px; font-size:12px; font-weight:600; }
  .green { background:#e7f6ec; color:#137a3a; } .red { background:#fdecec; color:#c62828; } .gray { background:#eef0f4; color:#6b7280; }
  .status { font-size:13px; color:var(--muted); min-height:18px; }
  .status.err { color:#c62828; }
  .newkey { margin-top:12px; padding:12px; background:#f2f0ff; border:1px solid #ddd7ff; border-radius:8px; display:none; }
  .newkey code { font-family:ui-monospace,Menlo,monospace; font-size:14px; font-weight:600; }
  .tokenbar { display:flex; gap:10px; align-items:flex-end; }
  .tokenbar > div { flex:1; }
  .muted { color:var(--muted); font-size:12px; }
</style>
</head>
<body>
<div class="wrap">
  <h1>PremierePro-MCP — License Admin</h1>
  <p class="sub">Quản lý license key. Token chỉ lưu trong tab này (sessionStorage).</p>

  <div class="card">
    <div class="tokenbar">
      <div>
        <label>ADMIN_TOKEN</label>
        <input id="token" type="password" placeholder="ppmcp_…" autocomplete="off">
      </div>
      <button id="loadBtn">Tải danh sách</button>
    </div>
    <p class="status" id="status"></p>
  </div>

  <div class="card">
    <form id="issueForm" class="row">
      <div><label>Email khách</label><input id="email" type="email" placeholder="khach@x.com" required></div>
      <div><label>Plan</label><input id="plan" value="pro"></div>
      <div><label>Số ngày (trống = vĩnh viễn)</label><input id="days" type="number" min="1" placeholder="365"></div>
      <div style="flex:0 0 auto"><button type="submit">Cấp key</button></div>
    </form>
    <div class="newkey" id="newkey"></div>
  </div>

  <div class="card">
    <table>
      <thead><tr><th>Key</th><th>Email</th><th>Plan</th><th>Hết hạn</th><th>Trạng thái</th><th></th></tr></thead>
      <tbody id="rows"><tr><td colspan="6" class="muted">Nhập token rồi bấm “Tải danh sách”.</td></tr></tbody>
    </table>
  </div>
</div>

<script>
  const $ = s => document.querySelector(s);
  let TOKEN = sessionStorage.getItem('ppmcp_admin') || '';
  if (TOKEN) $('#token').value = TOKEN;

  function setStatus(msg, err){ const e=$('#status'); e.textContent=msg||''; e.className='status'+(err?' err':''); }
  async function api(path, opts){
    opts = opts||{};
    return fetch(path, Object.assign({}, opts, { headers: Object.assign({'authorization':'Bearer '+TOKEN,'content-type':'application/json'}, opts.headers||{}) }));
  }
  function fmtDate(s){ if(!s) return '∞'; try { return new Date(s).toISOString().slice(0,10); } catch(e){ return s; } }
  function badge(k){
    if (k.revoked) return '<span class="b red">revoked</span>';
    if (k.expiresAt && new Date(k.expiresAt) < new Date()) return '<span class="b gray">expired</span>';
    return '<span class="b green">active</span>';
  }
  function esc(s){ return String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])); }

  async function load(){
    TOKEN = $('#token').value.trim();
    if(!TOKEN){ setStatus('Nhập ADMIN_TOKEN', true); return; }
    sessionStorage.setItem('ppmcp_admin', TOKEN);
    setStatus('Đang tải…');
    const r = await api('/admin/list');
    if(r.status===401){ setStatus('Sai ADMIN_TOKEN', true); return; }
    const d = await r.json();
    const keys = (d.keys||[]).sort((a,b)=> (b.issuedAt||'').localeCompare(a.issuedAt||''));
    $('#rows').innerHTML = keys.length ? keys.map(k =>
      '<tr><td class="key">'+esc(k.key)+'</td><td>'+esc(k.email)+'</td><td>'+esc(k.plan)+'</td><td>'+fmtDate(k.expiresAt)+'</td><td>'+badge(k)+'</td>'+
      '<td>'+(k.revoked?'':'<button class="danger" data-revoke="'+esc(k.key)+'">Thu hồi</button>')+'</td></tr>'
    ).join('') : '<tr><td colspan="6" class="muted">Chưa có key nào.</td></tr>';
    setStatus(d.count+' key');
  }

  async function issue(e){
    e.preventDefault();
    TOKEN = $('#token').value.trim();
    if(!TOKEN){ setStatus('Nhập ADMIN_TOKEN trước', true); return; }
    const body = { email: $('#email').value.trim(), plan: $('#plan').value.trim()||'pro' };
    const days = parseInt($('#days').value,10); if(days>0) body.days = days;
    const r = await api('/admin/issue',{ method:'POST', body: JSON.stringify(body) });
    const d = await r.json();
    if(d.key){
      const box=$('#newkey'); box.style.display='block';
      box.innerHTML = 'Key mới cho <b>'+esc(d.email)+'</b>: <code>'+esc(d.key)+'</code> '+
        '<button class="ghost" id="copyBtn">Copy</button>';
      $('#copyBtn').onclick = ()=>{ navigator.clipboard.writeText(d.key); $('#copyBtn').textContent='Đã copy'; };
      $('#email').value=''; $('#days').value='';
      load();
    } else setStatus(d.error||'Lỗi cấp key', true);
  }

  async function revoke(key){
    if(!confirm('Thu hồi '+key+' ?')) return;
    await api('/admin/revoke',{ method:'POST', body: JSON.stringify({key}) });
    load();
  }

  $('#loadBtn').onclick = load;
  $('#issueForm').addEventListener('submit', issue);
  $('#rows').addEventListener('click', e => { const b=e.target.closest('[data-revoke]'); if(b) revoke(b.getAttribute('data-revoke')); });
  if (TOKEN) load();
</script>
</body>
</html>`;
