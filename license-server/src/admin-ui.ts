// Self-contained admin CMS (single HTML string) served at GET / (and /admin).
// No auth to load the page; you log in with ADMIN_USER/ADMIN_PASS and every API
// call sends the returned session token (kept in sessionStorage) as Bearer.
// Same-origin fetch → no CORS. See src/index.ts.
// 3 tabs: Dashboard / Licenses / Customers. Vanilla JS, zero deps.

export const ADMIN_HTML = `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>MCP License Admin — Premiere + After Effects</title>
<style>
  :root{ --ink:#1b1f24; --muted:#6b7280; --line:#e5e7eb; --bg:#f5f6f8; --card:#fff;
         --accent:#5b5bd6; --green:#0a7d33; --red:#d33; --gray:#9aa0a6; --amber:#b45309; }
  *{ box-sizing:border-box; }
  body{ margin:0; background:var(--bg); color:var(--ink);
        font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif; }
  .wrap{ max-width:1080px; margin:0 auto; padding:24px 20px 60px; }
  h1{ font-size:20px; margin:0 0 2px; }
  .sub{ color:var(--muted); font-size:12px; margin:0 0 16px; }
  .card{ background:var(--card); border:1px solid var(--line); border-radius:12px; padding:16px 18px; margin:0 0 16px; }
  label{ display:block; font-size:12px; color:var(--muted); margin:0 0 4px; }
  input,select{ font:inherit; padding:8px 10px; border:1px solid var(--line); border-radius:8px; background:#fff; color:var(--ink); }
  input:focus,select:focus{ outline:2px solid var(--accent); outline-offset:-1px; }
  button{ background:var(--accent); color:#fff; border:0; border-radius:8px; padding:9px 16px; font:inherit; font-weight:600; cursor:pointer; }
  button.ghost{ background:#fff; color:var(--ink); border:1px solid var(--line); font-weight:500; padding:6px 12px; }
  button.danger{ background:#fff; color:var(--red); border:1px solid #f3c5c5; font-weight:500; padding:5px 11px; }
  button:active{ transform:translateY(1px); }
  .row{ display:flex; gap:12px; flex-wrap:wrap; align-items:flex-end; }
  .tabs{ display:flex; gap:4px; margin:0 0 16px; border-bottom:1px solid var(--line); }
  .tabs button{ background:none; color:var(--muted); border:0; border-bottom:2px solid transparent; border-radius:0; padding:8px 14px; font-weight:600; }
  .tabs button.active{ color:var(--accent); border-bottom-color:var(--accent); }
  table{ width:100%; border-collapse:collapse; font-size:13px; }
  th{ text-align:left; color:var(--muted); font-weight:600; padding:8px 8px; border-bottom:1px solid var(--line); }
  td{ padding:8px 8px; border-bottom:1px solid var(--line); vertical-align:middle; }
  tr:last-child td{ border-bottom:0; }
  .mono{ font-family:ui-monospace,SFMono-Regular,Menlo,monospace; font-size:12px; }
  .badge{ display:inline-block; padding:1px 8px; border-radius:999px; font-size:11px; font-weight:600; white-space:nowrap; }
  .b-prem{ background:#eef0ff; color:#4040c0; }
  .b-ae{ background:#e7f3ff; color:#1a6fb0; }
  .b-all{ background:#f0e7ff; color:#7a3fb0; }
  .s-active{ color:var(--green); } .s-expired{ color:var(--gray); } .s-revoked{ color:var(--red); }
  .stat{ display:grid; grid-template-columns:repeat(auto-fit,minmax(150px,1fr)); gap:12px; }
  .stat .box{ border:1px solid var(--line); border-radius:10px; padding:12px 14px; background:#fff; }
  .stat .box h3{ margin:0 0 6px; font-size:12px; color:var(--muted); font-weight:600; }
  .stat .n{ font-size:22px; font-weight:700; }
  .stat .meta{ font-size:11px; color:var(--muted); margin-top:4px; }
  .status{ font-size:12px; color:var(--muted); margin-left:8px; }
  .status.err{ color:var(--red); }
  .keybox{ background:#f0fff4; border:1px solid #b7e2c4; border-radius:8px; padding:10px 12px; margin-top:10px; display:none; }
  .keybox .mono{ font-size:14px; font-weight:700; }
  .hidden{ display:none; }
  .muted{ color:var(--muted); }
  .right{ text-align:right; }
  button.mini{ padding:3px 8px; font-size:11px; font-weight:500; }
  .modal{ position:fixed; inset:0; background:rgba(0,0,0,.45); display:flex; align-items:center; justify-content:center; z-index:50; padding:16px; }
  .modal.hidden{ display:none; }
  .modal-card{ background:var(--card); border-radius:12px; padding:20px 22px; width:min(480px,94vw); max-height:92vh; overflow:auto; box-shadow:0 12px 48px rgba(0,0,0,.25); }
  .modal-card h3{ margin:0 0 10px; font-size:16px; }
  .modal-card label{ margin-top:8px; }
  td.note{ max-width:200px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; color:var(--muted); }
  /* Balanced licenses table: short columns never wrap; identity columns ellipsis. */
  #licTable th{ white-space:nowrap; }
  #licTable td.mono{ white-space:nowrap; }
  #licTable td.exp{ white-space:nowrap; }
  #licTable .s-active,#licTable .s-expired,#licTable .s-revoked{ white-space:nowrap; }
  td.email{ max-width:220px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  table button{ white-space:nowrap; }
</style>
</head>
<body>
<div class="wrap">
  <h1>MCP License Admin</h1>
  <p class="sub">Quản lý license cho <b>Premiere Pro MCP</b> + <b>After Effects MCP</b>. Đăng nhập bằng tài khoản; phiên chỉ lưu trong tab này.</p>
  <p class="status" id="gstatus" style="min-height:18px"></p>

  <!-- LOGIN (account) -->
  <div class="card" id="loginCard">
    <div class="row">
      <div style="flex:1 1 200px"><label>Tài khoản</label><input id="user" autocomplete="username" placeholder="admin" style="width:100%"></div>
      <div style="flex:1 1 200px"><label>Mật khẩu</label><input id="pass" type="password" autocomplete="current-password" placeholder="••••••" style="width:100%"></div>
      <div><button id="loginBtn">Đăng nhập</button></div>
    </div>
  </div>

  <!-- SESSION BAR (after login) -->
  <div class="card hidden" id="sessCard">
    <div class="row" style="justify-content:space-between; align-items:center">
      <div>Đã đăng nhập: <b id="who"></b></div>
      <div><button id="logoutBtn" class="ghost">Đăng xuất</button></div>
    </div>
  </div>

  <div class="tabs hidden" id="tabs">
    <button data-tab="dash" class="active">Dashboard</button>
    <button data-tab="lic">Licenses</button>
    <button data-tab="cust">Customers</button>
  </div>

  <!-- DASHBOARD -->
  <div id="tab-dash" class="hidden">
    <div class="card">
      <div class="row" style="justify-content:space-between">
        <b>Tổng quan</b>
        <button id="dashReload" class="ghost">Làm mới</button>
      </div>
      <div class="stat" id="statCards" style="margin-top:12px"><span class="muted">Nhập token rồi bấm "Làm mới".</span></div>
    </div>
  </div>

  <!-- LICENSES -->
  <div id="tab-lic" class="hidden">
    <div class="card">
      <b>Cấp key mới</b>
      <div class="row" style="margin-top:10px">
        <div><label>Email khách</label><input id="iEmail" type="email" placeholder="khach@x.com"></div>
        <div><label>Sản phẩm</label>
          <select id="iProduct">
            <option value="premiere">Premiere Pro</option>
            <option value="ae">After Effects</option>
            <option value="all">Cả hai (all)</option>
          </select>
        </div>
        <div><label>Plan</label><input id="iPlan" value="pro" style="width:90px"></div>
        <div><label>Số ngày (trống=∞)</label><input id="iDays" type="number" min="1" placeholder="365" style="width:120px"></div>
        <div style="flex:1 1 140px"><label>Ghi chú (tuỳ chọn)</label><input id="iNote" placeholder="vd: bản dùng thử" style="width:100%"></div>
        <div><button id="issueBtn">Cấp key</button></div>
      </div>
      <div class="keybox" id="keybox"></div>
    </div>

    <div class="card">
      <div class="row" style="justify-content:space-between">
        <div class="row">
          <div><label>Sản phẩm</label>
            <select id="fProduct"><option value="">Tất cả</option><option value="premiere">Premiere</option><option value="ae">After Effects</option><option value="all">Cả hai</option></select>
          </div>
          <div><label>Trạng thái</label>
            <select id="fStatus"><option value="">Tất cả</option><option value="active">Hoạt động</option><option value="expired">Hết hạn</option><option value="revoked">Đã thu hồi</option></select>
          </div>
          <div><label>Tìm email</label><input id="fQ" placeholder="khach@..."></div>
          <div><button id="listBtn" class="ghost">Tải danh sách</button></div>
        </div>
        <div class="muted" id="licCount"></div>
      </div>
      <div style="overflow:auto; margin-top:12px">
        <table id="licTable">
          <thead><tr><th>Key</th><th>SP</th><th>Email</th><th>Ghi chú</th><th>Plan</th><th>Hết hạn</th><th class="right">Máy</th><th>Trạng thái</th><th></th></tr></thead>
          <tbody><tr><td colspan="9" class="muted">Nhập token rồi bấm "Tải danh sách".</td></tr></tbody>
        </table>
      </div>
    </div>
  </div>

  <!-- CUSTOMERS -->
  <div id="tab-cust" class="hidden">
    <div class="card">
      <div class="row">
        <div style="flex:1 1 260px"><label>Tìm khách (email)</label><input id="cQ" placeholder="khach@..." style="width:100%"></div>
        <div><button id="custBtn" class="ghost">Tải</button></div>
        <div class="muted" id="custCount"></div>
      </div>
      <div style="overflow:auto; margin-top:12px">
        <table id="custTable">
          <thead><tr><th>Email</th><th class="right">Key</th><th class="right">Hoạt động</th><th class="right">Thu hồi</th><th>Sản phẩm</th><th></th></tr></thead>
          <tbody><tr><td colspan="6" class="muted">Nhập token rồi bấm "Tải".</td></tr></tbody>
        </table>
      </div>
    </div>
  </div>
  <!-- EDIT MODAL (sửa toàn bộ thông tin key) -->
  <div id="editModal" class="modal hidden">
    <div class="modal-card">
      <h3>Sửa license</h3>
      <div class="mono muted" id="eKey" style="margin-bottom:10px; font-size:12px"></div>
      <label>Email khách</label>
      <input id="eEmail" type="email" placeholder="khach@x.com" style="width:100%">
      <div class="row" style="margin-top:8px">
        <div style="flex:1 1 180px"><label>Sản phẩm</label>
          <select id="eProduct" style="width:100%">
            <option value="premiere">Premiere Pro</option>
            <option value="ae">After Effects</option>
            <option value="all">Cả hai (all)</option>
          </select>
        </div>
        <div><label>Plan</label><input id="ePlan" style="width:110px"></div>
      </div>
      <label style="margin-top:8px">Hết hạn</label>
      <div class="row" style="align-items:center; gap:6px">
        <input id="eExp" type="date" style="width:auto">
        <button class="ghost mini" data-eqadd="30">+30n</button>
        <button class="ghost mini" data-eqadd="90">+90n</button>
        <button class="ghost mini" data-eqadd="365">+1 năm</button>
        <button class="ghost mini" id="eInf">∞ vĩnh viễn</button>
      </div>
      <div class="muted" id="eExpHint" style="font-size:11px; margin-top:4px"></div>
      <label style="margin-top:8px">Ghi chú</label>
      <input id="eNote" placeholder="vd: tên khách / mục đích" style="width:100%">
      <div class="row" style="justify-content:flex-end; margin-top:16px; gap:8px">
        <button class="ghost" id="eCancel">Huỷ</button>
        <button id="eSave">Lưu thay đổi</button>
      </div>
    </div>
  </div>
</div>

<script>
const $ = (s)=>document.querySelector(s);
const PRODUCT_LABEL = { premiere:'Premiere', ae:'After Effects', all:'Cả hai' };
const PRODUCT_CLASS = { premiere:'b-prem', ae:'b-ae', all:'b-all' };
let TOKEN = sessionStorage.getItem('admses') || '';

function setStatus(msg, err){ const el=$('#gstatus'); el.textContent=msg||''; el.className='status'+(err?' err':''); }
function esc(s){ return String(s==null?'':s).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function fmtDate(iso){ if(!iso) return '∞'; try{ return new Date(iso).toISOString().slice(0,10); }catch{ return esc(iso); } }
function badge(p){ return '<span class="badge '+(PRODUCT_CLASS[p]||'b-all')+'">'+(PRODUCT_LABEL[p]||esc(p))+'</span>'; }
function statusOf(l){
  if(l.revoked) return ['revoked','Đã thu hồi'];
  if(l.expires_at && new Date(l.expires_at).getTime() < Date.now()) return ['expired','Hết hạn'];
  return ['active','Hoạt động'];
}

async function api(path, opts){
  opts = opts || {};
  if(!TOKEN){ showLogin(); throw new Error('no session'); }
  opts.headers = Object.assign({ 'authorization':'Bearer '+TOKEN, 'content-type':'application/json' }, opts.headers||{});
  const r = await fetch(path, opts);
  if(r.status===401){ logout('Phiên hết hạn, đăng nhập lại.'); throw new Error('401'); }
  const data = await r.json().catch(()=>({}));
  if(!r.ok){ setStatus(data.error||('HTTP '+r.status), true); throw new Error(data.error||r.status); }
  return data;
}

// ---- tabs ----
document.querySelectorAll('.tabs button').forEach(b=>{
  b.onclick = ()=>{
    document.querySelectorAll('.tabs button').forEach(x=>x.classList.remove('active'));
    b.classList.add('active');
    for(const t of ['dash','lic','cust']) $('#tab-'+t).classList.toggle('hidden', t!==b.dataset.tab);
    if(b.dataset.tab==='dash') loadDash();
    if(b.dataset.tab==='lic') loadList();
    if(b.dataset.tab==='cust') loadCust();
  };
});

// ---- account login / session ----
function showLogin(){
  $('#loginCard').classList.remove('hidden');
  $('#sessCard').classList.add('hidden');
  $('#tabs').classList.add('hidden');
  for(const t of ['dash','lic','cust']) $('#tab-'+t).classList.add('hidden');
}
function showApp(){
  $('#loginCard').classList.add('hidden');
  $('#sessCard').classList.remove('hidden');
  $('#who').textContent = sessionStorage.getItem('admuser')||'';
  $('#tabs').classList.remove('hidden');
  document.querySelectorAll('.tabs button').forEach(x=>x.classList.remove('active'));
  document.querySelector('.tabs button[data-tab="dash"]').classList.add('active');
  for(const t of ['dash','lic','cust']) $('#tab-'+t).classList.toggle('hidden', t!=='dash');
}
function logout(msg){
  TOKEN=''; sessionStorage.removeItem('admses'); sessionStorage.removeItem('admuser');
  showLogin(); setStatus(msg||'Đã đăng xuất.');
}
async function login(){
  const user=$('#user').value.trim(), pass=$('#pass').value;
  if(!user||!pass){ setStatus('Nhập tài khoản và mật khẩu', true); return; }
  try{
    const r = await fetch('/admin/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({user,pass})});
    const d = await r.json().catch(()=>({}));
    if(!r.ok){ setStatus(d.error||('HTTP '+r.status), true); return; }
    TOKEN=d.token; sessionStorage.setItem('admses',TOKEN); sessionStorage.setItem('admuser', d.user||user);
    $('#pass').value=''; setStatus(''); showApp(); loadDash();
  }catch(e){ setStatus('Lỗi kết nối', true); }
}
$('#loginBtn').onclick = login;
$('#user').addEventListener('keydown', e=>{ if(e.key==='Enter') login(); });
$('#pass').addEventListener('keydown', e=>{ if(e.key==='Enter') login(); });
$('#logoutBtn').onclick = ()=> logout();

// ---- dashboard ----
async function loadDash(){
  try{
    const s = await api('/admin/stats');
    setStatus('');
    const order = ['premiere','ae','all'];
    let html = '';
    for(const p of order){
      const v = s.byProduct[p] || {active:0,expired:0,revoked:0,total:0};
      html += '<div class="box"><h3>'+badge(p)+'</h3>'+
        '<div class="n">'+v.active+' <span class="muted" style="font-size:12px;font-weight:500">đang hoạt động</span></div>'+
        '<div class="meta">Hết hạn '+v.expired+' · Thu hồi '+v.revoked+' · Tổng '+v.total+'</div></div>';
    }
    html += '<div class="box"><h3>Sắp hết hạn (7 ngày)</h3><div class="n" style="color:var(--amber)">'+s.expiringSoon+'</div></div>';
    html += '<div class="box"><h3>Thiết bị đã kích hoạt</h3><div class="n">'+s.devices+'</div><div class="meta">Tổng license '+s.totalLicenses+'</div></div>';
    $('#statCards').innerHTML = html;
  }catch(e){}
}
$('#dashReload').onclick = loadDash;

// ---- licenses ----
async function loadList(){
  try{
    const p = encodeURIComponent($('#fProduct').value);
    const st = encodeURIComponent($('#fStatus').value);
    const q = encodeURIComponent($('#fQ').value.trim());
    const d = await api('/admin/list?product='+p+'&status='+st+'&q='+q);
    setStatus('');
    LAST_KEYS = d.keys || [];
    $('#licCount').textContent = d.count+' key';
    const tb = $('#licTable').querySelector('tbody');
    if(!d.keys.length){ tb.innerHTML='<tr><td colspan="9" class="muted">Không có key nào.</td></tr>'; return; }
    tb.innerHTML = d.keys.map(l=>{
      const [cls,label] = statusOf(l);
      const act = l.revoked
        ? '<button class="ghost" data-unrevoke="'+esc(l.key)+'">Khôi phục</button>'
        : '<button class="danger" data-revoke="'+esc(l.key)+'">Thu hồi</button>';
      return '<tr>'+
        '<td class="mono">'+esc(l.key)+'</td>'+
        '<td>'+badge(l.product)+'</td>'+
        '<td class="email" title="'+esc(l.email)+'">'+esc(l.email)+'</td>'+
        '<td class="note" title="'+esc(l.note||'')+'">'+esc(l.note||'')+'</td>'+
        '<td>'+esc(l.plan)+'</td>'+
        '<td class="exp">'+fmtDate(l.expires_at)+'</td>'+
        '<td class="right">'+(l.devices||0)+'</td>'+
        '<td class="s-'+cls+'">'+label+'</td>'+
        '<td class="right" style="white-space:nowrap"><button class="ghost mini" data-edit="'+esc(l.key)+'">Sửa</button> '+act+'</td></tr>';
    }).join('');
  }catch(e){}
}
$('#listBtn').onclick = loadList;
$('#fQ').addEventListener('keydown', e=>{ if(e.key==='Enter') loadList(); });

// ---- full edit modal (email / product / plan / note / expiry) ----
let LAST_KEYS = [];      // last loaded rows, so the modal can prefill from the key
let EDIT_INF = false;    // current expiry choice in the modal is "∞ perpetual"
function expHint(){ $('#eExpHint').textContent = EDIT_INF ? 'Vĩnh viễn (∞) — không hết hạn' : ''; }
function openEdit(key){
  const l = LAST_KEYS.find(x=>x.key===key);
  if(!l){ setStatus('Không tìm thấy key, tải lại danh sách.', true); return; }
  $('#eKey').textContent = l.key;
  $('#eEmail').value = l.email||'';
  $('#eProduct').value = l.product||'all';
  $('#ePlan').value = l.plan||'';
  $('#eNote').value = l.note||'';
  EDIT_INF = !l.expires_at;
  $('#eExp').value = l.expires_at ? new Date(l.expires_at).toISOString().slice(0,10) : '';
  expHint();
  $('#editModal').classList.remove('hidden');
  $('#eEmail').focus();
}
function closeEdit(){ $('#editModal').classList.add('hidden'); }
$('#eInf').onclick = ()=>{ EDIT_INF=true; $('#eExp').value=''; expHint(); };
$('#eExp').addEventListener('input', ()=>{ EDIT_INF=false; expHint(); });
document.querySelectorAll('[data-eqadd]').forEach(b=>{
  b.onclick = ()=>{
    EDIT_INF=false;
    const cur = $('#eExp').value ? new Date($('#eExp').value+'T00:00:00Z').getTime() : 0;
    const base = cur && cur > Date.now() ? cur : Date.now();
    $('#eExp').value = new Date(base + parseInt(b.dataset.eqadd,10)*86400000).toISOString().slice(0,10);
    expHint();
  };
});
$('#eCancel').onclick = closeEdit;
$('#editModal').addEventListener('click', (e)=>{ if(e.target.id==='editModal') closeEdit(); });
document.addEventListener('keydown', (e)=>{ if(e.key==='Escape' && !$('#editModal').classList.contains('hidden')) closeEdit(); });
$('#eSave').onclick = async ()=>{
  const email = $('#eEmail').value.trim();
  if(!email){ setStatus('Email không được để trống', true); return; }
  const body = {
    key: $('#eKey').textContent,
    email,
    product: $('#eProduct').value,
    plan: $('#ePlan').value.trim()||'standard',
    note: $('#eNote').value.trim(),
    // End-of-day UTC so the key stays valid through the whole chosen date.
    expiresAt: EDIT_INF ? null : ($('#eExp').value ? $('#eExp').value+'T23:59:59.999Z' : null)
  };
  try{
    await api('/admin/update',{method:'POST',body:JSON.stringify(body)});
    setStatus('Đã lưu thay đổi cho '+body.key+'.');
    closeEdit(); loadList();
  }catch(e){}
};

$('#licTable').addEventListener('click', async (e)=>{
  const t = e.target;
  const edit = t.getAttribute('data-edit');
  if(edit){ openEdit(edit); return; }
  const rev = t.getAttribute('data-revoke');
  if(rev){ if(!confirm('Thu hồi key này?')) return; await api('/admin/revoke',{method:'POST',body:JSON.stringify({key:rev})}); loadList(); return; }
  const unrev = t.getAttribute('data-unrevoke');
  if(unrev){ await api('/admin/unrevoke',{method:'POST',body:JSON.stringify({key:unrev})}); loadList(); return; }
});

$('#issueBtn').onclick = async ()=>{
  const email = $('#iEmail').value.trim();
  if(!email){ setStatus('Nhập email khách', true); return; }
  const body = { email, product:$('#iProduct').value, plan:$('#iPlan').value.trim()||'standard' };
  const days = parseInt($('#iDays').value,10); if(days>0) body.days=days;
  const note = $('#iNote').value.trim(); if(note) body.note=note;
  try{
    const lic = await api('/admin/issue',{method:'POST',body:JSON.stringify(body)});
    setStatus('Đã cấp key.');
    const kb = $('#keybox'); kb.style.display='block';
    kb.innerHTML = 'Key cho <b>'+esc(lic.email)+'</b> ('+badge(lic.product)+'): <span class="mono">'+esc(lic.key)+'</span> '+
      '<button class="ghost" id="copyKey">Copy</button>';
    $('#copyKey').onclick=()=>{ navigator.clipboard.writeText(lic.key); $('#copyKey').textContent='Đã copy'; };
    $('#iEmail').value=''; $('#iNote').value='';
    loadList();
  }catch(e){}
};

// ---- customers ----
async function loadCust(){
  try{
    const q = encodeURIComponent($('#cQ').value.trim());
    const d = await api('/admin/customers?q='+q);
    setStatus('');
    $('#custCount').textContent = d.count+' khách';
    const tb = $('#custTable').querySelector('tbody');
    if(!d.customers.length){ tb.innerHTML='<tr><td colspan="6" class="muted">Không có khách nào.</td></tr>'; return; }
    tb.innerHTML = d.customers.map(c=>{
      const prods = String(c.products||'').split(',').filter(Boolean).map(badge).join(' ');
      return '<tr><td>'+esc(c.email)+'</td><td class="right">'+c.licenses+'</td>'+
        '<td class="right s-active">'+c.active+'</td><td class="right s-revoked">'+(c.revoked||0)+'</td>'+
        '<td>'+prods+'</td>'+
        '<td class="right"><button class="ghost" data-keys="'+esc(c.email)+'">Xem key</button></td></tr>';
    }).join('');
  }catch(e){}
}
$('#custBtn').onclick = loadCust;
$('#cQ').addEventListener('keydown', e=>{ if(e.key==='Enter') loadCust(); });
$('#custTable').addEventListener('click',(e)=>{
  const email = e.target.getAttribute('data-keys');
  if(email){ $('#fQ').value=email; $('#fProduct').value=''; $('#fStatus').value='';
    document.querySelector('.tabs button[data-tab="lic"]').click(); }
});

// initial
if(TOKEN){ showApp(); loadDash(); } else { showLogin(); }
</script>
</body>
</html>`;
