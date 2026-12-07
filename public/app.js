// Giao diện. Không dùng innerHTML: tên người, tên file đến từ ảnh của khách nên luôn chèn dạng chữ.
const $ = (s) => document.querySelector(s);
function h(tag, props, ...kids) {
  const [name, ...cls] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className += ` ${v}`;
    else if (k === 'value' || k === 'checked' || k === 'disabled') continue;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter((x) => x !== null && x !== undefined && x !== false && x !== ''));
  for (const k of ['value', 'checked', 'disabled']) if (props && props[k] !== undefined) el[k] = props[k];
  return el;
}
const options = (list, value) => list.map(([v, t]) => h('option', { value: v, selected: v === value }, t));
const sel = (list, value, onchange, props) => h('select', { ...props, value, onchange: (e) => onchange(e.target.value) }, options(list, value));

async function api(method, url, body) {
  const raw = body instanceof Blob;
  let r;
  try {
    r = await fetch(url, { method, headers: { 'x-app': '1', ...(body ? { 'content-type': raw ? 'application/octet-stream' : 'application/json' } : {}) }, body: raw ? body : body && JSON.stringify(body) });
  } catch { throw new Error('Không kết nối được máy chủ'); }
  const json = await r.json().catch(() => ({}));
  if (r.status === 401 && url !== '/api/login' && me) { me = null; render(); }
  if (!r.ok) throw Object.assign(new Error(json.error || `Lỗi ${r.status}`), { status: r.status, data: json });
  return json;
}
function toast(msg, opt = {}) {
  const el = h('div', { class: opt.bad ? 'bad' : '' }, h('span', null, msg), opt.undo && h('button.link', { onclick: () => { el.remove(); opt.undo(); } }, 'Hoàn tác'));
  // chỉ giữ 1 thông báo hoàn tác: hoàn tác việc cũ sau khi đã làm việc mới dễ gây rối
  if (!opt.bad) $('#toast').replaceChildren(...[...$('#toast').children].filter((x) => x.className === 'bad'));
  $('#toast').append(el);
  // đưa thông báo lên trên cả cửa sổ đang mở
  try { $('#toast').hidePopover(); } catch { /* chưa mở */ }
  try { $('#toast').showPopover(); } catch { /* trình duyệt cũ */ }
  setTimeout(() => el.remove(), opt.undo || opt.bad ? 8000 : 3500);
}
// chạy việc bất đồng bộ, có lỗi thì báo
const go = async (fn) => { try { return await fn(); } catch (e) { toast(e.message, { bad: true }); return undefined; } };
function dialog(build, cls) {
  const d = h('dialog', { class: cls || '' });
  d.addEventListener('close', () => d.remove());
  d.append(...[build(() => d.close(), d)].flat());
  document.body.append(d);
  d.showModal();
  return d;
}
// nút (i) của 1 ô: ô gồm giấy gì, có cần đổi tên không
const slotInfo = (s) => dialog((close) => h('div.stack', null,
  h('h2', null, s.label, s.slot !== 'basic' && h('span.mono.soft', null, ` ${s.slot}`)),
  h('div', null, h('h3', null, 'Gồm có'), h('ul', null, s.about.has.map((t) => h('li', null, t)))),
  h('div', null, h('h3', null, 'Đổi tên'), h('p', null, s.about.rename)),
  s.about.notes.length > 0 && h('div', null, h('h3', null, 'Lưu ý'), h('ul', null, s.about.notes.map((t) => h('li', null, t)))),
  h('div', null, h('button.main', { onclick: close }, 'Đã hiểu'))));
const ask = (title, text, yes, danger) => new Promise((ok) => {
  const d = dialog((close) => h('div.stack', null, h('h2', null, title), [text].flat().map((t) => (typeof t === 'string' ? h('p', null, t) : t)),
    h('div.row', null, h('button.main', { class: danger ? 'danger' : '', onclick: () => { d.dataset.ok = 1; close(); } }, yes), h('button', { onclick: close }, 'Huỷ'))));
  d.addEventListener('close', () => ok(!!d.dataset.ok));
});
async function pool(list, n, fn) {
  const q = list.slice();
  await Promise.all(Array.from({ length: n }, async () => { while (q.length) await fn(q.shift()); }));
}
const when = (t) => new Date(t).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
const date = (d) => (/^\d{4}-\d\d-\d\d$/.test(d || '') ? d.split('-').reverse().join('/') : d || '');
// gõ ngày kiểu Việt Nam: 9/1/2023 -> 2023-01-09. Sai thì trả null
function parseDate(t) {
  if (!t.trim() || /^\d{4}$/.test(t.trim())) return t.trim();
  const m = /^\s*(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\s*$/.exec(t);
  if (!m) return null;
  const iso = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(iso) ? iso : null;
}
const plain = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[^A-Za-z0-9_-]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '');
const shorten = (n) => (n.length > 30 ? `${n.slice(0, 13)}…${n.slice(-6)}` : n);

const VISAS = [['', 'Chọn…'], ['Q2', 'Q2: thăm thân, tối đa 180 ngày'], ['Q1', 'Q1: đoàn tụ, trên 180 ngày'], ['S2', 'S2: thăm người nước ngoài ở TQ'], ['L', 'L: du lịch'], ['M', 'M: thương mại'], ['F', 'F: trao đổi, học ngắn hạn'], ['X1', 'X1: du học trên 180 ngày'], ['X2', 'X2: du học tối đa 180 ngày']];
const RELS = [['', 'Không liên quan'], ['vo_chong', 'Vợ / chồng'], ['bo', 'Bố'], ['me', 'Mẹ'], ['con', 'Con'], ['khac', 'Quan hệ khác']];

const ACCEPT = '.jpg,.jpeg,.png,.webp,.pdf,.doc,.docx,.docm,.rtf,.xls,.xlsx,.xlsm';
let me = null;      // người đang đăng nhập
let V = null;       // đợt đang mở
let step = 1;       // 1 ảnh, 2 người, 3 hồ sơ
let tab = 0;        // id hồ sơ đang xem
let draft = null;   // lựa chọn ở bước 2 chưa lưu
let editing = 0;    // file đang sửa tên
let editText = '';
let listMode = localStorage.getItem('list') === '1';
let uploading = null;
let pushing = {};   // id file -> 'run' | 'ok' | lỗi
let timer = 0;

const route = () => location.hash.replace(/^#\/?/, '').split('/');
addEventListener('hashchange', () => { $('#dropbar')?.remove(); $('#toast').replaceChildren(); V = null; draft = null; editing = 0; tab = 0; render(); });
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => e.preventDefault()); // thả trượt ra ngoài thì không mở file thay trang

// ---------- Khung ----------
async function render() {
  clearTimeout(timer);
  if (!me) return login();
  const [page, id] = route();
  let body;
  try {
    if (page === 'dot') {
      if (!V || V.id !== Number(id)) { V = await api('GET', `/api/batches/${id}`); step = V.dossiers.length ? 3 : V.images.some((i) => i.analysis) ? 2 : 1; }
      return drawBatch();
    }
    body = page === 'sai' ? await mistakesPage() : page === 'taikhoan' ? await accountPage() : await homePage();
  } catch (e) { if (!me) return undefined; body = h('div.note.err', null, e.message); }
  return frame(body);
}
function frame(...body) {
  const [page] = route();
  const link = (p, t) => h('a', { href: `#/${p}`, class: page === p || (p === '' && page === 'dot') ? 'on' : '' }, t);
  const y = scrollY; const rail = $('.rail')?.scrollTop;
  $('#app').replaceChildren(h('header.top', null, h('b', null, 'Xếp hồ sơ visa'), h('nav', null, link('', 'Đợt hồ sơ'), link('sai', 'Lịch sử sai'), link('taikhoan', me.role === 'admin' ? 'Tài khoản' : 'Mật khẩu')),
    h('span.soft', null, me.name, me.role === 'admin' ? ' (quản trị)' : ''), h('button.tiny', { onclick: () => go(async () => { await api('POST', '/api/logout'); me = null; V = null; render(); }) }, 'Đăng xuất')), h('main.stack', null, ...body));
  scrollTo(0, y); if (rail && $('.rail')) $('.rail').scrollTop = rail;
}
function login() {
  const u = h('input', { name: 'username', autocomplete: 'username', required: true, autofocus: true });
  const p = h('input', { type: 'password', name: 'password', autocomplete: 'current-password', required: true });
  $('#app').replaceChildren(h('form.card.login.stack', { onsubmit: (e) => { e.preventDefault(); go(async () => { me = await api('POST', '/api/login', { username: u.value, password: p.value }); render(); }); } },
    h('h1', null, 'Xếp hồ sơ visa'), h('label.f', null, 'Tên đăng nhập', u), h('label.f', null, 'Mật khẩu', p), h('button.main', null, 'Đăng nhập')));
  u.focus();
}

// ---------- Danh sách đợt ----------
const vnd = (v) => `${(v > 0 && v < 1 ? 1 : Math.round(v)).toLocaleString('vi-VN')} đ`;
const usd = (v) => `$${v.toLocaleString('en-US', { minimumFractionDigits: 4, maximumFractionDigits: 4 })}`;
function costBox(b) {
  const c = b.cost;
  if (!c) return h('div');
  const tip = `${c.calls} lần đọc ảnh\n${c.input.toLocaleString('vi-VN')} token vào, ${c.output.toLocaleString('vi-VN')} token ra\n${usd(c.usd)}`;
  return h('div', { title: c.calls ? tip : '' }, c.calls > c.unpriced ? [h('b', null, vnd(c.vnd)), h('div.soft.small', null, `${c.calls} lần đọc, ${vnd(c.vnd / (c.calls - c.unpriced))}/ảnh`)] : !c.calls && !c.before && h('span.soft.small', null, 'Chưa tốn phí'),
    c.unpriced > 0 && h('div.small.soft', null, `${c.unpriced} lần chưa có giá`), c.before > 0 && h('div.small.soft', null, `${c.before} ảnh đọc trước khi có tính phí`));
}
function batchCost() {
  const c = V.cost;
  if (!c || (!c.calls && !c.before)) return null;
  const paid = c.calls - c.unpriced;
  return h('div.card.row', { title: `${c.input.toLocaleString('vi-VN')} token vào, ${c.output.toLocaleString('vi-VN')} token ra` }, h('span', null, 'Phí AI đợt này: ', h('b', null, paid ? vnd(c.vnd) : 'chưa tính được')),
    paid > 0 && h('span.soft.small', null, `${usd(c.usd)}, ${c.calls} lần đọc, khoảng ${vnd(c.vnd / paid)}/ảnh`),
    c.unpriced > 0 && h('span.soft.small', null, `${c.unpriced} lần chưa có giá model, điền OPENAI_PRICE trong .env`),
    c.before > 0 && h('span.soft.small', null, `${c.before} ảnh đọc trước khi có tính phí`));
}
function costSummary(c, list) {
  if (!c) return null;
  const card = (t, x) => h('div.card', null, h('span.soft.small', null, t), h('b', null, vnd(x.vnd)), h('span.soft.small', null, `${x.calls} lần đọc ảnh, ${usd(x.usd)}`));
  const paid = list.filter((b) => b.cost?.usd > 0);
  const avg = paid.length ? paid.reduce((s, b) => s + b.cost.vnd, 0) / paid.length : 0;
  return h('section.stack', null, h('h2', null, `Phí AI đọc ảnh${me.role === 'admin' ? ' của cả công ty' : ' của tôi'}`),
    h('div.stats', null, card('Tháng này', c.month), card('Tháng trước', c.last), card('Từ trước tới nay', c.all), h('div.card', null, h('span.soft.small', null, 'Trung bình mỗi đợt'), h('b', null, vnd(avg)), h('span.soft.small', null, `${paid.length} đợt có phí`))),
    c.price ? h('p.soft.small', null, `Đang dùng ${c.model}: $${c.price[0]} / 1 triệu token vào, $${c.price[3]} / 1 triệu token ra. Tỷ giá ${vnd(c.rate)}/USD. Số này là ước tính, chưa gồm thuế; hoá đơn OpenAI mới là số cuối.`)
      : h('div.note.warn', null, `Chưa có giá của model ${c.model}. Điền OPENAI_PRICE trong .env để tính tiền.`));
}
async function homePage() {
  const [list, costs] = await Promise.all([api('GET', '/api/batches'), api('GET', '/api/costs').catch(() => null)]);
  const name = h('input', { placeholder: 'Tên đợt, ví dụ: Bé Giàu 04/12', 'aria-label': 'Tên đợt' });
  return [
    h('form.card.row', { onsubmit: (e) => { e.preventDefault(); go(async () => { const b = await api('POST', '/api/batches', { name: name.value }); location.hash = `#/dot/${b.id}`; }); } },
      h('div.grow', null, h('h2', null, 'Đợt mới'), h('p.soft.small', null, 'Một đợt là một lần khách gửi ảnh. Một đợt có thể ra nhiều hồ sơ.')), name, h('button.main', null, 'Tạo đợt')),
    costSummary(costs, list),
    !list.length && h('p.soft', null, 'Chưa có đợt nào. Tạo đợt rồi thả ảnh tải từ Zalo vào.'),
    list.map((b) => h('div.card.batch', null,
      h('div', null, h('a', { href: `#/dot/${b.id}` }, h('b', null, b.name)), h('div.soft.small', null, b.house ? `Nhà ${b.house}. ` : '', `${b.images} ảnh, sửa lúc ${when(b.updated)}`, me.role === 'admin' ? `, ${b.userName}` : '')),
      h('div.row', null, b.dossiers.map((d) => h('span.tag', { class: d.pushed ? 'cloud' : '' }, `${d.title}: ${d.files} file${d.pushed ? ', đã lên R2' : ''}`)), !b.dossiers.length && h('span.soft.small', null, 'Chưa tạo hồ sơ')),
      costBox(b),
      me.role === 'admin' && h('button.tiny.danger', { onclick: () => go(async () => {
        const up = b.dossiers.some((d) => d.pushed);
        const cb = h('input', { type: 'checkbox' });
        if (!(await ask(`Xoá đợt "${b.name}"?`, ['Ảnh và hồ sơ trong đợt này bị xoá hẳn khỏi công cụ. Lịch sử sai vẫn còn.',
          up ? h('label.row', null, cb, 'Xoá luôn các hồ sơ đã đẩy lên R2 (chỉ file công cụ đẩy)') : ''], 'Xoá đợt', true))) return;
        await api('DELETE', `/api/batches/${b.id}${up && cb.checked ? '?r2=1' : ''}`); render();
      }) }, 'Xoá'))),
  ];
}

// ---------- 1 đợt ----------
const imgOf = (id) => V.images.find((i) => i.id === id);
const pName = (id) => { const p = V.people.find((x) => x.id === id); return p ? [p.name, p.han].filter(Boolean).join(' ') || 'Chưa rõ tên' : ''; };
const typeName = (i) => V.labels[i.type] || 'Chưa nhận diện';
const save = (fn) => go(async () => { V = await fn(); drawBatch(); return V; });
// không vẽ được ảnh nhỏ thì gỡ ra, còn lại chữ PDF phía dưới
// ?v=: ảnh bị ghi đè thì đổi địa chỉ, trình duyệt không dùng bản lưu đệm cũ
const ver = (id) => { const v = V?.images?.find((i) => i.id === id)?.v; return v ? `?v=${v}` : ''; };
const thumb = (id, alt) => h('img', { src: `/api/images/${id}/thumb${ver(id)}`, loading: 'lazy', alt, draggable: 'false', onerror: (e) => e.target.remove() });
function pic(img, small) {
  return h(`button.pic${small ? '.s' : ''}`, { type: 'button', title: `Xem lớn: ${typeName(img)}`, onclick: () => viewer(img.id) },
    h('b', null, img.ext === 'pdf' ? 'PDF' : ''), thumb(img.id, typeName(img)), img.ext === 'pdf' && !small && h('span.tag', null, img.pages > 1 ? `PDF, ${img.pages} trang` : 'PDF'));
}
function drawBatch() {
  clearTimeout(timer);
  const running = V.images.filter((i) => i.status === 'running').length;
  // Hỏi lại tiến độ AI. Đang ở bước khác thì chỉ vẽ lại khi AI xong, để không mất chỗ đang gõ
  const poll = async () => {
    const id = V?.id;
    try { const v = await api('GET', `/api/batches/${id}`); if (V?.id !== id) return; V = v; } catch { /* thử lại ở lượt sau */ }
    if (!V || !me) return;
    const left = V.images.some((i) => i.status === 'running');
    if (!left && step === 1 && V.people.length) { step = 2; draft = null; }
    if (step === 1 || (!left && !editing)) drawBatch(); else timer = setTimeout(poll, 1500);
  };
  if (running) timer = setTimeout(poll, 1500);
  const st = (n, t) => h('button', { class: step === n ? 'on' : '', disabled: n === 3 && !V.dossiers.length, onclick: () => { step = n; draft = null; drawBatch(); } }, `${n}. ${t}`);
  const name = h('button.link', { title: 'Sửa tên đợt', onclick: () => {
    const i = h('input', { value: V.name });
    dialog((close) => h('form.stack', { onsubmit: (e) => { e.preventDefault(); go(async () => { await api('PATCH', `/api/batches/${V.id}`, { name: i.value }); V.name = i.value.trim(); close(); drawBatch(); }); } }, h('h2', null, 'Tên đợt'), i, h('button.main', null, 'Lưu')));
  } }, 'Sửa tên');
  const houseName = V.houses.find((x) => x.id === V.house)?.name;
  const house = V.houses.length > 0 && h('div.row.small', null, h('b', null, 'Nhà'),
    V.houseLocked ? h('span.tag.cloud', { title: 'Đợt đã đẩy lên R2 của nhà này nên không đổi được' }, houseName || 'Bucket chung')
      : sel([...(V.house ? [] : [['', 'Chọn nhà…']]), ...V.houses.map((x) => [x.id, x.name])], V.house, (v) => v && go(async () => { await api('PATCH', `/api/batches/${V.id}`, { house: v }); V.house = v; drawBatch(); toast(`Đợt này đẩy lên R2 của nhà ${V.houses.find((x) => x.id === v).name}`); }), { 'aria-label': 'Nhà của đợt này', class: V.house ? '' : 'need' }),
    !V.house && !V.houseLocked && h('span.tag.warn', null, 'Chọn nhà trước khi đẩy R2'));
  frame(h('div.row', null, h('div.grow', null, h('h1', null, V.name, ' ', name), me.role === 'admin' && h('span.soft.small', null, `Người làm: ${V.userName}`), house), h('div.steps', null, st(1, `Ảnh (${V.images.length})`), st(2, 'Người và quan hệ'), st(3, `Hồ sơ (${V.dossiers.length})`))), batchCost(),
    ...(step === 1 ? photosStep(running) : step === 2 ? peopleStep(running) : boardStep()));
}

// ---------- Bước 1: ảnh ----------
async function filesFrom(dt) {
  const out = [];
  const walk = async (en) => {
    if (en.isFile) out.push(await new Promise((ok, no) => en.file(ok, no)));
    else { const r = en.createReader(); for (;;) { const l = await new Promise((ok, no) => r.readEntries(ok, no)); if (!l.length) break; for (const x of l) await walk(x); } }
  };
  const entries = [...dt.items].map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
  for (const e of entries) await walk(e);
  return out.length ? out : [...dt.files];
}
// trả về id các ảnh đã tải (kể cả ảnh trùng, vì ảnh đó đã có sẵn trong đợt)
async function upload(files, info) {
  files = files.filter((f) => !/^(\.|thumbs\.db$|desktop\.ini$)/i.test(f.name));
  if (!files.length || uploading) return [];
  uploading = { n: 0, all: files.length };
  if (files.some((f) => /\.(docx?|docm|rtf|xls[xm]?)$/i.test(f.name))) toast('Đang chuyển Word / Excel sang PDF, mỗi file khoảng 5 đến 10 giây…');
  const id = V.id; let dup = 0; const bad = []; const ids = [];
  drawBatch();
  await pool(files, 3, async (f) => {
    try { const r = await api('POST', `/api/batches/${id}/images?name=${encodeURIComponent(f.name)}&mtime=${f.lastModified}${info ? '&info=1' : ''}`, new Blob([f])); if (r.id) ids.push(r.id); if (r.duplicate) dup++; } catch (e) { bad.push(`${f.name}: ${e.message}`); }
    uploading.n++;
    const el = $('#up'); if (el) el.textContent = `Đang tải ${uploading.n}/${uploading.all}…`;
  });
  uploading = null;
  if (dup) toast(`Bỏ qua ${dup} ảnh trùng`);
  for (const b of bad) toast(b, { bad: true });
  if (V?.id === id) await save(async () => {
    const v = await api('GET', `/api/batches/${id}`);
    return v.ready.ai && v.images.some((i) => i.status === 'new') ? api('POST', `/api/batches/${id}/analyze`) : v;
  });
  return V?.id === id ? ids : [];
}
function photosStep(running) {
  const pick = h('input', { type: 'file', multiple: true, accept: ACCEPT, hidden: true, onchange: (e) => upload([...e.target.files]) });
  const left = V.images.filter((i) => ['new', 'error'].includes(i.status)).length;
  const zone = h('div.drop', { ondragover: () => zone.classList.add('over'), ondragleave: () => zone.classList.remove('over'), ondrop: async (e) => { e.preventDefault(); zone.classList.remove('over'); upload(await filesFrom(e.dataTransfer)); } },
    h('h2', { id: 'up' }, uploading ? `Đang tải ${uploading.n}/${uploading.all}…` : 'Thả ảnh hoặc cả thư mục tải từ Zalo vào đây'), h('p.soft', null, 'JPG, PNG, WEBP, PDF, Word, Excel (tự chuyển sang PDF). File trùng tự bỏ qua.'), pick, h('button.main', { onclick: () => pick.click(), disabled: !!uploading }, 'Chọn ảnh'));
  return [zone,
    !V.ready.ai && h('div.note.warn', null, 'Chưa có OPENAI_API_KEY trong .env nên AI chưa đọc được ảnh. Bạn vẫn thêm người và xếp ảnh bằng tay ở bước 2 và 3.'),
    running > 0 && h('div.note', { role: 'status' }, `AI đang đọc, còn ${running} ảnh. Xong sẽ tự chuyển sang bước 2.`),
    h('div.row', null, V.ready.ai && left > 0 && h('button.main', { onclick: () => save(() => api('POST', `/api/batches/${V.id}/analyze`)) }, `Cho AI đọc ${left} ảnh`),
      V.images.length > 0 && !running && h('button', { onclick: () => { step = 2; drawBatch(); } }, 'Tiếp: người và quan hệ')),
    h('div.grid', null, V.images.map((i) => h('div.shot', { class: i.status === 'error' ? 'err' : '' }, pic(i), h('b.small', null, i.status === 'running' ? 'AI đang đọc…' : typeName(i)),
      h('span.soft.small', null, i.error || i.analysis?.summary || shorten(i.name)),
      !i.used && i.status !== 'running' && h('button.tiny.danger.x', { title: 'Xoá ảnh khỏi đợt', onclick: async () => { if (await ask('Xoá ảnh này khỏi đợt?', shorten(i.name), 'Xoá ảnh')) save(() => api('DELETE', `/api/images/${i.id}`)); } }, 'Xoá')))),
  ];
}

// ---------- Bước 2: người và quan hệ ----------
function peopleStep(running) {
  if (!draft) { draft = structuredClone(V.setup); draft.people = Object.fromEntries(V.people.map((p) => [p.id, { name: p.name, dob: p.dob, sex: p.sex }])); }
  const D = draft;
  for (const p of V.people) D.people[p.id] = D.people[p.id] || { name: p.name, dob: p.dob, sex: p.sex };
  const visit = ['Q1', 'Q2', 'S2'].includes(D.visa);
  const toggle = (key, id, on) => { D[key] = on ? [...new Set([...D[key], id])] : D[key].filter((x) => x !== id); };
  const re = (fn) => (v) => { fn(v); drawBatch(); };
  const check = (key, id, text, after) => h('label.c', null, h('input', { type: 'checkbox', checked: D[key].includes(id), onchange: (e) => { toggle(key, id, e.target.checked); after?.(e.target.checked); drawBatch(); } }), text);
  const card = (p) => {
    const e = D.people[p.id];
    const docs = V.images.filter((i) => i.owner === p.id);
    const isIn = D.applicants.includes(p.id);
    return h('div.card.person', { class: isIn ? 'in' : D.inviter === p.id ? 'host' : '' },
      docs.length > 0 && h('div.thumbs', null, docs.slice(0, 5).map((i) => pic(i, true))),
      h('div.row', null, h('label.f.grow', null, `Họ tên${p.han ? ` (${p.han})` : ''}`, h('input', { value: e.name, oninput: (x) => { e.name = x.target.value; } }))),
      h('div.row', null, h('label.f', null, 'Ngày sinh', h('input', { value: date(e.dob), placeholder: 'ngày/tháng/năm', size: 12, inputmode: 'numeric', onchange: (x) => { const v = parseDate(x.target.value); if (v === null) { toast('Ngày sinh cần dạng ngày/tháng/năm, ví dụ 09/01/2023', { bad: true }); x.target.value = date(e.dob); } else e.dob = v; } })),
        h('label.f', null, 'Giới tính', sel([['', '?'], ['F', 'Nữ'], ['M', 'Nam']], e.sex, (v) => { e.sex = v; }))),
      h('div.row', null, check('applicants', p.id, 'Xin visa', (on) => { if (on) { toggle('travelling', p.id, true); if (D.inviter === p.id) D.inviter = ''; } }),
        visit && h('label.c', null, h('input', { type: 'radio', name: 'inviter', checked: D.inviter === p.id, disabled: isIn, onchange: () => { D.inviter = p.id; drawBatch(); } }), 'Người mời'),
        check('travelling', p.id, 'Đi trong chuyến này'), ['M', 'F'].includes(D.visa) && isIn && check('followers', p.id, 'Người sau trong đoàn')),
      p.passports.length > 0 && h('span.soft.small', null, `Hộ chiếu: ${p.passports.join(', ')}`));
  };
  const rel = (a, o) => D.rel[a]?.[o] || '';
  const submit = () => save(async () => { const v = await api('POST', `/api/batches/${V.id}/setup`, D); draft = null; step = 3; scrollTo(0, 0); return v; });
  const minor = ['L', 'Q1', 'Q2'].includes(D.visa);
  return [
    running > 0 && h('div.note', null, `AI còn đang đọc ${running} ảnh, danh sách người có thể thay đổi.`),
    h('div.card.row', null,
      h('label.f', null, 'Loại visa', sel(VISAS, D.visa, re((v) => { D.visa = v; }))),
      h('label.f', null, 'Miền nộp', sel([['south', 'Nam (nhà TAI)'], ['north', 'Bắc (nhà HAI, PHONG)']], D.region, (v) => { D.region = v; })),
      h('label.f', null, 'Số ngày', h('input', { type: 'number', min: 0, max: 999, value: D.days || '', size: 5, oninput: (e) => { D.days = Number(e.target.value); } })),
      h('label.f', null, 'Nguồn khách (đầu tên thư mục)', h('input', { value: D.source, placeholder: 'Be giau', oninput: (e) => { D.source = e.target.value; } })),
      minor && h('label.f', null, 'Ai thanh toán cho người dưới 18', sel([['', 'Chưa chọn'], ...V.people.map((p) => [p.id, pName(p.id)])], D.payer, (v) => { D.payer = v; })),
      D.visa === 'M' && h('label.c', null, h('input', { type: 'checkbox', checked: D.owner, onchange: (e) => { D.owner = e.target.checked; } }), 'Người đi là chủ doanh nghiệp')),
    h('div.row', null, h('h2.grow', null, `Những người có trong giấy tờ (${V.people.length})`), h('button', { onclick: () => save(() => api('POST', `/api/batches/${V.id}/people`)) }, 'Thêm người')),
    !V.people.length && h('p.soft', null, 'Chưa có ai. Cho AI đọc ảnh ở bước 1, hoặc bấm "Thêm người".'),
    h('div.people', null, V.people.map(card)),
    D.applicants.length > 0 && V.people.length > 1 && h('div.card.stack', null, h('h2', null, 'Quan hệ với người xin visa'),
      D.applicants.map((a) => h('div', null, h('h3', null, pName(a)), h('div.row', null, V.people.filter((p) => p.id !== a).map((p) => h('label.f', null, `${pName(p.id)} là`,
        sel(RELS, rel(a, p.id), (v) => { (D.rel[a] = D.rel[a] || {})[p.id] = v; })))))) ),
    h('div.bar', null, h('span.soft.grow', null, V.dossiers.length ? 'Xếp lại theo lựa chọn mới. Tên bạn đã sửa tay vẫn giữ nguyên.' : 'Kiểm tra xong thì tạo hồ sơ. Tên file được đặt theo các lựa chọn này.'),
      h('button.main', { onclick: submit }, V.dossiers.length ? 'Lưu và xếp lại' : `Tạo ${D.applicants.length} hồ sơ`)),
  ];
}

// ---------- Bước 3: hồ sơ ----------
const cur = () => V.dossiers.find((d) => d.id === tab) || V.dossiers[0];
const warnCount = (d) => d.warnings.filter((w) => !w.ignored).length + d.items.filter((i) => i.issues.length).length;
async function rename(it, body, quiet) {
  const old = it.stem;
  try {
    V = await api('PATCH', `/api/items/${it.id}`, body);
    editing = 0; drawBatch();
    const now = V.dossiers.flatMap((d) => d.items).find((i) => i.id === it.id)?.stem;
    if (!quiet && now !== old) toast(`Đã đổi ${shorten(old)} thành ${shorten(now)}`, { undo: () => rename({ ...it, stem: now }, { stem: old, swap: true }, true) });
  } catch (e) {
    if (e.data?.duplicate && await ask('Tên này đã có', `${e.data.stem} đang là tên của file khác. Đổi chỗ hai tên cho nhau?`, 'Đổi chỗ')) return rename(it, { ...body, swap: true }, quiet);
    if (!e.data?.duplicate) toast(e.message, { bad: true });
  }
  return undefined;
}
async function removeItem(it) {
  const d = cur();
  if (await save(() => api('DELETE', `/api/items/${it.id}`))) toast(`Đã bỏ ${shorten(it.stem)} khỏi hồ sơ`, { undo: () => save(() => api('POST', `/api/dossiers/${d.id}/items`, { imageId: it.imageId, stem: it.stem })) });
}
// Ô ảo "Ảnh thẻ": đánh dấu ảnh là ảnh thẻ của người xin visa, hồ sơ tự xếp vào File cơ bản
const PORTRAIT = { slot: 'anh_the', label: 'Ảnh thẻ', hint: 'Ảnh thẻ của người xin visa. Ảnh chọn được đánh dấu là ảnh thẻ và tự vào File cơ bản' };
const addTo = (imageId, slot) => save(() => (slot === PORTRAIT.slot
  ? api('PATCH', `/api/images/${imageId}`, { doc_type: 'portrait_photo', person_id: cur().personId })
  : api('POST', `/api/dossiers/${cur().id}/items`, { imageId, slot })));
// Tải file từ máy rồi cho thẳng vào ô
async function uploadTo(files, slot) {
  const d = cur().id;
  for (const id of await upload(files, slot === 'info')) { if (cur()?.id !== d) return; await addTo(id, slot); }
}
// Bấm vào một ô: chọn ảnh có sẵn hoặc tải ảnh mới. 1 ảnh dùng được cho nhiều ô
function picker(s, onClose) {
  // ảnh chưa dùng lên trước; chốt thứ tự lúc mở để ảnh không nhảy chỗ khi bấm chọn
  const n = (i) => cur().items.filter((x) => x.imageId === i.id).length;
  const ids = [...V.images].sort((a, b) => n(a) - n(b)).map((i) => i.id);
  const dlg0 = dialog((close, dlg) => {
    const draw = () => {
      const d = cur();
      const top = dlg.scrollTop;
      const inSlot = (i) => d.items.find((x) => x.imageId === i.id && (s.slot === PORTRAIT.slot ? x.slot === 'basic' && i.type === 'portrait_photo' : x.slot === s.slot));
      const uses = (i) => d.items.filter((x) => x.imageId === i.id);
      const order = ids.map(imgOf).filter(Boolean);
      const file = h('input', { type: 'file', multiple: true, accept: ACCEPT, hidden: true, onchange: async (e) => { const l = [...e.target.files]; close(); await uploadTo(l, s.slot); } });
      dlg.replaceChildren(h('div.stack', null,
        h('div.row', null, h('div.grow', null, h('h2', null, `Thêm vào: ${s.label}`), h('p.soft.small', null, s.hint)), file, h('button', { onclick: () => file.click() }, 'Tải file từ máy'), h('button.main', { onclick: close }, 'Xong')),
        h('div.grid', null, order.map((i) => { const it = inSlot(i); const u = uses(i); return h('div.shot', { class: it ? 'picked' : '' }, pic(i), h('b.small', null, typeName(i), i.owner ? ` của ${pName(i.owner)}` : ''), u.length > 0 && h('span.soft.small', null, `Đang là: ${u.map((x) => shorten(x.stem)).join(', ')}`),
          h('button.pick', { class: it ? '' : 'main', onclick: async () => { if (it) await removeItem(it); else await addTo(i.id, s.slot); draw(); } }, it ? 'Bỏ ra' : 'Chọn')); }))));
      dlg.scrollTop = top;
    };
    queueMicrotask(draw);
    return [];
  }, 'wide');
  if (onClose) dlg0.addEventListener('close', onClose);
}
// Đang kéo thì hiện mọi ô trên 1 thanh, khỏi phải cuộn trang tìm ô.
// Thanh nằm phía đối diện chỗ bắt đầu kéo, để không che các ô quanh đó.
const SHORT = { basic: 'Cơ bản', tt_cha: 'Bố', tt_me: 'Mẹ', vo_chong: 'Vợ / chồng', con: 'Con', cv: 'Hộ chiếu đi cùng', duoi18_pay: 'Thanh toán', duoi18_ks: 'Khai sinh', duoi18_dc: 'Người đi cùng', duoi18_tt: 'Giấy dưới 18', thumoi: 'Thư mời', dktq: 'ĐKKD Trung Quốc', dkvn: 'ĐKKD Việt Nam', qdct: 'Cử công tác', fthumoi: 'Thư mời trường', fqddh: 'Cử đi học', xnh: 'Nhập học', xjw: 'JW201 / 202', qmoi: 'Người mời', smoi: 'Người mời', smoi_ruot: 'Chính người mời', qcm: 'Quan hệ', scm: 'Quan hệ', qthumoi: 'Thư mời', sthumoi: 'Thư mời', qchuki: 'Chữ ký', schuki: 'Chữ ký', qbaolanh: 'Chữ ký bảo lãnh', qkhac: 'Giấy khác', skhac: 'Giấy khác', lkhac: 'Giấy khác', info: 'File info' };
const hideBar = () => $('#dropbar')?.remove();
function showBar(kind, id, y) {
  hideBar();
  const it = kind === 'item' && cur().items.find((i) => i.id === id);
  const imageId = it ? it.imageId : id;
  // ô đã có ảnh này thì không cần hiện
  const slots = V.slots.filter((x) => !cur().items.some((i) => i.imageId === imageId && i.slot === x.slot));
  const chips = (move) => h('div.chips', null, slots.map((x) => dropOn(h('span.chip', { title: x.label }, x.slot !== 'basic' && h('b.mono', null, `${x.slot} `), SHORT[x.slot] || x.label), { slot: x.slot, move })));
  document.body.append(h('div', { id: 'dropbar', class: y > innerHeight / 2 ? 'top' : '' },
    h('b', null, it ? 'Thêm bản sao' : 'Thêm vào ô'), chips(false),
    it && [h('b', null, 'Chuyển hẳn'), chips(true), h('b', null, 'Bỏ ra'), h('div.chips', null, dropOn(h('span.chip.out', null, 'Bỏ khỏi hồ sơ này'), { out: true }))]));
}
document.addEventListener('dragend', hideBar);
// Kéo tới gần mép trên / dưới thì trang cuộn theo. Thanh thả và thanh dưới che mép màn hình nên mép tính từ chỗ chúng
const edge = { y: -1, at: 0, raf: 0 };
function autoScroll() {
  edge.raf = 0;
  if (edge.y < 0 || performance.now() - edge.at > 250) return; // kéo ra ngoài cửa sổ thì không còn dragover: dừng
  const bar = $('#dropbar')?.getBoundingClientRect();
  const foot = $('.bar')?.getBoundingClientRect();
  const top = bar && bar.top <= 0 ? bar.bottom : 0;
  const bottom = Math.min(innerHeight, bar && bar.top > 0 ? bar.top : innerHeight, foot?.height ? foot.top : innerHeight);
  const Z = 90;
  const v = edge.y < top + Z ? edge.y - top - Z : edge.y > bottom - Z ? edge.y - bottom + Z : 0;
  if (!v) return;
  scrollBy(0, Math.sign(v) * Math.min(30, 4 + Math.abs(v) / 4));
  edge.raf = requestAnimationFrame(autoScroll);
}
document.addEventListener('dragover', (e) => { // capture: các ô thả chặn dragover lan lên
  edge.y = e.target.closest?.('#dropbar') ? -1 : e.clientY; edge.at = performance.now();
  if (!edge.raf) edge.raf = requestAnimationFrame(autoScroll);
}, true);
for (const ev of ['dragend', 'drop']) document.addEventListener(ev, () => { edge.y = -1; }, true);
let dragging = null; // { kind, id } đang kéo: dragover không đọc được dataTransfer nên phải tự nhớ
document.addEventListener('dragend', () => { dragging = null; });
const drag =(kind, id) => ({ draggable: 'true', ondragstart: (e) => { dragging = { kind, id }; e.dataTransfer.setData('text/plain', `${kind}:${id}`); e.dataTransfer.effectAllowed = 'copyMove'; const y = e.clientY; setTimeout(() => showBar(kind, id, y)); } }); // setTimeout: sửa trang ngay trong dragstart làm Chrome huỷ kéo
// onto = { slot } | { item } | { out: true }
// Kéo sang ô khác = thêm 1 bản nữa, file cũ giữ nguyên
async function cloneTo(it, slot) {
  if (cur().items.some((i) => i.imageId === it.imageId && i.slot === slot)) { toast('Ảnh này đã có trong ô đó rồi'); return; }
  const had = new Set(cur().items.map((i) => i.id));
  if (!(await addTo(it.imageId, slot))) return;
  const made = cur().items.find((i) => !had.has(i.id));
  if (made) toast(`Đã thêm ${shorten(made.stem)}, vẫn giữ ${shorten(it.stem)}`, { undo: () => save(() => api('DELETE', `/api/items/${made.id}`)) });
}
// Kéo 1 file thả lên file khác cùng ô: chèn vào trước / sau file đó (theo nửa trái / phải của thẻ), các file khác dồn số
const sameSlot = (onto) => {
  if (!onto.item || dragging?.kind !== 'item' || onto.item.slot === 'basic') return null;
  const it = cur().items.find((i) => i.id === dragging.id);
  return it && it.id !== onto.item.id && it.slot === onto.item.slot ? it : null;
};
const sideOf = (el, e) => { const r = el.getBoundingClientRect(); return e.clientX < r.left + r.width / 2 ? 'before' : 'after'; };
function reorder(it, target, side) {
  const list = cur().items.filter((i) => i.slot === target.slot).map((i) => i.id).filter((id) => id !== it.id);
  list.splice(list.indexOf(target.id) + (side === 'after' ? 1 : 0), 0, it.id);
  const before = cur().items.filter((i) => i.slot === target.slot).map((i) => i.id);
  if (list.join() === before.join()) return;
  const d = cur();
  save(() => api('POST', `/api/dossiers/${d.id}/order`, { slot: target.slot, ids: list }))
    .then((v) => v && toast('Đã đổi thứ tự', { undo: () => save(() => api('POST', `/api/dossiers/${d.id}/order`, { slot: target.slot, ids: before })) }));
}
function dropOn(el, onto) {
  const clear = () => el.classList.remove('over', 'before', 'after');
  el.addEventListener('dragover', (e) => {
    e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = onto.out || onto.move ? 'move' : 'copy';
    if (sameSlot(onto)) { e.dataTransfer.dropEffect = 'move'; const s = sideOf(el, e); el.classList.toggle('before', s === 'before'); el.classList.toggle('after', s === 'after'); } else el.classList.add('over');
  });
  el.addEventListener('dragleave', (e) => { if (!el.contains(e.relatedTarget)) clear(); });
  el.addEventListener('drop', (e) => {
    e.preventDefault(); e.stopPropagation(); clear(); hideBar();
    const moving = sameSlot(onto);
    if (moving) { reorder(moving, onto.item, sideOf(el, e)); return; }
    if (e.dataTransfer.files.length) { if (!onto.out) filesFrom(e.dataTransfer).then((l) => uploadTo(l, onto.slot || onto.item.slot)); return; }
    const [kind, id] = e.dataTransfer.getData('text/plain').split(':');
    const it = kind === 'item' && cur().items.find((i) => i.id === Number(id));
    const slot = onto.slot || onto.item?.slot;
    if (onto.out) { if (it) removeItem(it); } else if (kind === 'image') addTo(Number(id), slot);
    else if (it && slot === PORTRAIT.slot) addTo(it.imageId, slot);
    else if (it && it.slot !== slot) { if (onto.move) rename(it, { slot }); else cloneTo(it, slot); }
  });
  return el;
}
const CLOUD = { synced: ['cloud', 'Đã lên R2'], changed: ['warn', 'Chưa đồng bộ'] };
function cloudTag(it) {
  const p = pushing[it.id];
  if (p === 'run') return h('span.tag', null, 'Đang đẩy…');
  if (p && p !== 'ok') return h('span.tag.err', { title: p }, 'Lỗi đẩy');
  const c = CLOUD[p === 'ok' ? 'synced' : it.cloud];
  return c && h(`span.tag.${c[0]}`, null, c[1]);
}
function nameBox(it) {
  if (editing !== it.id) {
    const start = () => { editing = it.id; editText = it.stem; drawBatch(); const i = $('#edit'); i?.focus(); i?.select(); };
    return h('div.name', null, h('span.mono', { title: `${it.stem}.${it.ext}\nBấm để sửa tên`, onclick: start }, it.slot === 'basic' ? shorten(it.stem) : it.stem, h('span.soft', null, `.${it.ext}`)), h('button.tiny', { 'aria-label': `Sửa tên ${it.stem}`, onclick: start }, '✎'));
  }
  const tip = h('span.small.soft');
  const show = () => { const p = plain(editText); tip.textContent = p !== editText ? `Sẽ lưu là ${p || '(trống)'}.${it.ext}` : ''; };
  const stop = () => { editing = 0; drawBatch(); };
  const d = cur();
  show();
  return h('form.edit', { onsubmit: (e) => { e.preventDefault(); if (plain(editText) === it.stem) stop(); else rename(it, { stem: editText }); } },
    h('input', { id: 'edit', value: editText, 'aria-label': 'Tên file, không có đuôi', spellcheck: 'false', oninput: (e) => { editText = e.target.value; show(); }, onkeydown: (e) => { if (e.key === 'Escape') stop(); } }), tip,
    sel([['', 'Hoặc chuyển hẳn sang ô…'], ...V.slots.filter((s) => s.slot !== it.slot).map((s) => [s.slot, `${s.slot === 'basic' ? 'cơ bản' : s.slot}: ${s.label}`])], '', (v) => v && rename(it, { slot: v }), { 'aria-label': 'Chuyển sang ô khác' }),
    h('div.row', null, h('button.main.tiny', null, 'Lưu'), h('button.tiny', { type: 'button', onclick: stop }, 'Huỷ'), it.suggested && it.suggested !== it.stem && h('button.tiny', { type: 'button', title: `Về ${it.suggested}`, onclick: () => rename(it, { reset: true }) }, 'Về gợi ý')),
    d.pushed > 0 && h('span.small.soft', null, 'Đã đẩy R2: sửa xong nhớ bấm cập nhật R2.'));
}
function itemCard(it, same) {
  const img = imgOf(it.imageId);
  const bad = it.issues[0];
  return dropOn(h('div.shot', { class: bad ? (it.issues.some((x) => x.level === 'err') ? 'err' : 'warn') : '', ...(editing === it.id ? {} : drag('item', it.id)) }, pic(img),
    h('b.small', null, typeName(img)), nameBox(it),
    h('div.row', null, cloudTag(it), it.locked && h('span.tag', { title: it.suggested ? `Gợi ý ban đầu: ${it.suggested}` : 'Bạn tự thêm' }, 'Sửa tay'), same.length > 1 && h('span.tag', { title: same.map((x) => x.stem).join('\n') }, `Ảnh dùng ${same.length} tên`)),
    it.issues.map((x) => h('span.small', null, x.msg, x.fix && h('button.link', { onclick: () => rename(it, { stem: x.fix }) }, `Đổi thành ${x.fix}`))),
    h('span.soft.small', null, it.reason), h('button.tiny.x', { title: 'Bỏ khỏi hồ sơ này', 'aria-label': `Bỏ ${it.stem} khỏi hồ sơ`, onclick: () => removeItem(it) }, '✕')), { item: it });
}
function boardStep() {
  const d = cur();
  if (!d) return [h('p', null, 'Chưa có hồ sơ. Quay lại bước 2.')];
  tab = d.id;
  const bySlot = (s) => d.items.filter((i) => i.slot === s);
  const same = (it) => d.items.filter((i) => i.imageId === it.imageId);
  const person = V.people.find((p) => p.id === d.personId);
  const age = person?.dob ? Math.floor((Date.now() - new Date(person.dob)) / 31557600000) : 99;
  const must = (s) => s.required === 'yes' || (s.required === 'if_minor' && age < 18);
  const known = V.slots.filter((s) => bySlot(s.slot).length || must(s));
  // tên của loại visa khác vẫn phải hiện ra để người dùng sửa
  const odd = d.items.filter((i) => !V.slots.some((s) => s.slot === i.slot));
  const open = d.warnings.filter((w) => !w.ignored);
  const off = d.warnings.filter((w) => w.ignored);
  const unused = V.images.filter((i) => !d.items.some((x) => x.imageId === i.id));
  const ignore = (w, on) => save(() => api('PATCH', `/api/dossiers/${d.id}`, on ? { ignore: w.id } : { unignore: w.id }));
  const changes = changesOf(d);
  const chip = (s) => dropOn(h('button.chip', { title: s.hint, onclick: () => picker(s) }, '+ ', s === PORTRAIT ? h('b', null, s.label) : [h('b.mono', null, s.slot), ` ${s.label}`]), { slot: s.slot });
  const rail = dropOn(h('div.card.rail.stack', null, h('h2', null, `Ảnh ngoài hồ sơ này (${unused.length})`), h('p.soft.small', null, 'Kéo ảnh vào ô bên phải. Kéo file từ ô này sang ô khác để thêm bản sao, kéo trong cùng ô để đổi thứ tự. Kéo file ra đây để bỏ.'),
    unused.map((i) => h('div.shot', { ...drag('image', i.id), class: i.why ? 'warn' : '' }, pic(i), h('b.small', null, typeName(i)), h('span.soft.small', null, i.why || `Đang dùng ở hồ sơ khác${i.owner ? `. Của ${pName(i.owner)}` : ''}`),
      // ảnh đang nằm ở hồ sơ khác thì không xoá được, phải bỏ khỏi hồ sơ đó trước
      !i.used && h('button.tiny.x.show', { title: 'Xoá ảnh khỏi đợt', 'aria-label': `Xoá ảnh ${i.name} khỏi đợt`, onclick: async () => { if (await ask('Xoá ảnh này khỏi đợt?', shorten(i.name), 'Xoá ảnh', true)) save(() => api('DELETE', `/api/images/${i.id}`)); } }, '✕')))), { out: true });
  const table = () => h('div.card.scroll', null, h('table', null, h('thead', null, h('tr', null, ['', 'Tên gốc', 'Tên mới', 'Loại giấy', 'Trạng thái', ''].map((t) => h('th', null, t)))),
    h('tbody', null, [...V.slots.flatMap((s) => bySlot(s.slot)), ...odd].map((it) => { const i = imgOf(it.imageId); return h('tr', null, h('td', null, pic(i, true)), h('td.mono', { title: i.name }, shorten(i.name)), h('td', null, nameBox(it)), h('td', null, typeName(i), h('div.soft.small', null, it.reason)), h('td', null, cloudTag(it), it.issues.map((x) => h('div.small', null, x.msg))), h('td', null, h('button.tiny', { onclick: () => removeItem(it) }, 'Bỏ'))); }))));
  const section = (s) => { const list = bySlot(s.slot); return dropOn(h('section.slot', { class: !list.length ? 'need' : list.length === 1 ? 'one' : '' }, h('div.row', null, h('h3', null, s.label), s.about && h('button.tiny.info', { onclick: () => slotInfo(s), title: 'Ô này gồm giấy gì, có cần đổi tên không', 'aria-label': `Giải thích ô ${s.label}` }, 'i'), s.slot !== 'basic' && h('span.mono.soft', null, s.slot), h('span.tag', { class: s.limit && list.length > s.limit ? 'warn' : '' }, s.limit ? `${list.length}/${s.limit}` : String(list.length)), h('button.tiny', { onclick: () => picker(s), 'aria-label': `Thêm ảnh vào ${s.label}` }, '+ Thêm')), list.length ? h('div.grid', null, list.map((it) => itemCard(it, same(it)))) : h('p.soft', null, `Còn thiếu. Bấm "Thêm" hoặc kéo ảnh vào đây: ${s.hint}`)), { slot: s.slot }); };
  return [
    h('div.row', null, h('div.tabs.grow', null, V.dossiers.map((x) => h('button', { class: x.id === d.id ? 'on' : '', onclick: () => { tab = x.id; editing = 0; drawBatch(); } }, `${x.title} · ${x.items.length} file `, warnCount(x) > 0 && h('span.tag.warn', null, `${warnCount(x)} cần xem`)))),
      h('button', { onclick: () => { listMode = !listMode; localStorage.setItem('list', listMode ? '1' : '0'); drawBatch(); } }, listMode ? 'Xem dạng lưới' : 'Xem dạng danh sách')),
    h('div.row', null, h('span.soft', null, 'Thư mục'), h('b.mono', null, d.folder), h('button.tiny', { onclick: () => {
      const i = h('input', { value: d.folder, size: 44 });
      dialog((close) => h('form.stack', { onsubmit: (e) => { e.preventDefault(); save(async () => { const v = await api('PATCH', `/api/dossiers/${d.id}`, { folder: i.value }); close(); return v; }); } }, h('h2', null, 'Tên thư mục'), i, h('p.soft.small', null, 'Dấu tiếng Việt và dấu cách tự được bỏ.'), h('button.main', null, 'Lưu')));
    } }, 'Sửa'), h('button.tiny', { title: d.path, onclick: () => go(async () => { await navigator.clipboard.writeText(d.path); toast('Đã chép đường dẫn R2'); }) }, 'Chép đường dẫn R2'),
    open.some((w) => /nhảy cóc/.test(w.msg)) && h('button.tiny', { onclick: () => save(() => api('POST', `/api/dossiers/${d.id}/renumber`)) }, 'Đánh số lại')),
    d.warnings.length > 0 && h('div.warns', null, open.map((w) => h('div.note', { class: w.level === 'err' ? 'err' : 'warn' }, h('span.grow', null, w.msg), w.imageId > 0 && h('button.tiny', { onclick: () => viewer(w.imageId) }, 'Xem ảnh'),
      w.id === 'thieu:anh' && h('button.tiny', { onclick: () => picker(PORTRAIT) }, 'Chọn ảnh thẻ'),
      w.id === 'thieu:kyxin' && h('button.tiny', { onclick: () => go(async () => { await navigator.clipboard.writeText(ASK_SIGN); toast('Đã chép tin nhắn tiếng Việt và tiếng Trung, dán vào Zalo'); }) }, 'Chép tin nhắn xin chữ ký'), h('button.tiny', { onclick: () => ignore(w, true) }, 'Bỏ qua'))),
      off.length > 0 && h('details', null, h('summary.soft.small', null, `Đã bỏ qua ${off.length} cảnh báo`), off.map((w) => h('div.row.off.small', null, w.msg, h('button.link', { onclick: () => ignore(w, false) }, 'Hiện lại'))))),
    h('div.board', null, rail, h('div.stack', null, listMode ? table() : h('div.slots', null, known.map(section),
      odd.length > 0 && h('section.slot', null, h('h3', null, 'Tên không thuộc loại visa này'), h('div.grid', null, odd.map((it) => itemCard(it, same(it)))))),
    h('div', null, h('p.soft.small', null, 'Ô khác: bấm để chọn ảnh, hoặc kéo ảnh vào'), h('div.chips', null, [PORTRAIT, ...V.slots.filter((s) => !known.includes(s) || listMode)].map(chip))))),
    h('div.bar', null, h('span.grow', null, `${d.items.length} file. `, warnCount(d) ? h('b', null, `${warnCount(d)} chỗ cần xem`) : 'Không còn cảnh báo'), h('a.btn', { href: `/api/dossiers/${d.id}/zip` }, 'Tải ZIP'),
      d.pushed > 0 && h('button', { onclick: () => r2Panel(d.id) }, 'Quản lý trên R2'),
      h('button.main', { disabled: Object.values(pushing).includes('run') || (d.pushed > 0 && !changes), onclick: () => pushDialog(d) }, !d.pushed ? 'Đẩy hồ sơ này lên R2' : changes ? `Cập nhật R2 (${changes} thay đổi)` : 'Đã đồng bộ R2')),
  ];
}

// ---------- Đẩy R2 ----------
async function pushDialog(d) {
  const plan = await go(() => api('GET', `/api/dossiers/${d.id}/push-plan`));
  if (!plan) return;
  if (plan.blockers.length) { toast(`Chưa đẩy được. ${plan.blockers.join('. ')}`, { bad: true }); return; }
  const part = (t, l, c) => l.length > 0 && h('div', null, h('b', { class: c || '' }, `${t} (${l.length})`), h('div.mono', null, l.map(shorten).join(', ')));
  const open = d.warnings.filter((w) => !w.ignored).length;
  const yes = await ask(`Đẩy hồ sơ ${d.title} lên R2`, [plan.house && h('b', null, `Nhà ${plan.house}`), h('div.mono', null, `${plan.bucket}/${plan.path}`), open > 0 && h('div.note.warn', null, `Hồ sơ còn ${open} cảnh báo chưa xem.`),
    part('Thêm', plan.add), part('Ghi đè', plan.overwrite), part('Xoá tên cũ', plan.remove),
    plan.foreign.length > 0 && h('div.note.warn', null, `Thư mục này đang có ${plan.foreign.length} file không do hồ sơ này đẩy: ${plan.foreign.map(shorten).join(', ')}. Công cụ không xoá các file đó, nhưng hệ thống khai visa có thể đọc nhầm.`),
    !plan.push.length && !plan.remove.length && 'R2 đã giống hồ sơ này, không có gì để đẩy.'].filter(Boolean), 'Đẩy lên R2');
  if (yes) await runPush(d, plan);
}
// Đẩy theo kế hoạch: file mới lên hết rồi mới xoá tên cũ. Trả về true khi R2 đã giống hồ sơ
async function runPush(d, plan) {
  pushing = Object.fromEntries(plan.push.map((i) => [i, 'run']));
  drawBatch();
  const batch = V.id;
  await pool(plan.push, 3, async (i) => { try { await api('POST', `/api/items/${i}/push`); pushing[i] = 'ok'; } catch (e) { pushing[i] = e.message; } if (V?.id === batch && step === 3 && !editing) drawBatch(); });
  const bad = Object.values(pushing).filter((x) => x !== 'ok');
  let ok = false;
  if (bad.length) {
    toast(`${bad.length} file chưa lên: ${bad[0]}. Bấm nút R2 lần nữa để đẩy tiếp các file lỗi`, { bad: true });
    pushing = Object.fromEntries(Object.entries(pushing).filter(([, x]) => x !== 'ok'));
    const v = await go(() => api('GET', `/api/batches/${batch}`)); if (v && V?.id === batch) V = v;
  } else {
    const v = await go(() => api('POST', `/api/dossiers/${d.id}/push-finish`));
    pushing = {};
    if (v) { if (V?.id === batch) V = v; ok = true; toast(`${d.items.length}/${d.items.length} file đã ở trên R2`); }
  }
  if (V?.id === batch) drawBatch();
  return ok;
}
// Cập nhật R2 ngay, không hỏi lại (dùng sau khi sửa trong bảng R2)
async function syncR2(d) {
  const plan = await go(() => api('GET', `/api/dossiers/${d.id}/push-plan`));
  if (!plan) return false;
  if (plan.blockers.length) { toast(`Chưa cập nhật được R2. ${plan.blockers.join('. ')}`, { bad: true }); return false; }
  return runPush(d, plan);
}
const changesOf = (d) => d.items.filter((i) => i.cloud !== 'synced').length + d.stale;
const kb = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

// ---------- Quản lý hồ sơ trên R2: xem, thêm, đổi tên, xoá từng file, xoá cả hồ sơ ----------
const R2_STATE = { synced: ['cloud', 'Giống hồ sơ'], changed: ['warn', 'Hồ sơ có bản mới hơn'], old: ['warn', 'Tên cũ, hồ sơ không còn'], foreign: ['err', 'Không do công cụ đẩy'] };
function r2Panel(dossierId) {
  dialog((close, dlg) => {
    let data = null;
    const d = () => V.dossiers.find((x) => x.id === dossierId);
    const load = async () => { data = await go(() => api('GET', `/api/dossiers/${dossierId}/r2`)); draw(); };
    // làm 1 việc rồi tải lại bảng
    const act = async (fn) => { dlg.classList.add('busy'); try { await fn(); } finally { dlg.classList.remove('busy'); } await load(); };
    const fileUrl = (name) => `/api/dossiers/${dossierId}/r2/file?name=${encodeURIComponent(name)}`;
    const thumbOf = (f) => (f.imageId && imgOf(f.imageId) ? pic(imgOf(f.imageId), true) : h('a.pic.s', { href: fileUrl(f.name), target: '_blank', rel: 'noopener', title: 'Mở file trên R2' }, h('b', null, f.name.split('.').pop().toUpperCase())));
    const waiting = () => { const n = changesOf(d()); return n ? ` Hồ sơ đang có ${n} thay đổi khác chưa lên R2, sẽ lên cùng.` : ''; };

    const rename = (f) => {
      const it = d().items.find((i) => i.id === f.itemId);
      if (!it) return;
      const inp = h('input.mono', { value: it.stem, size: 36, spellcheck: 'false', 'aria-label': 'Tên mới, không có đuôi' });
      dialog((c2) => h('form.stack', { onsubmit: (e) => { e.preventDefault(); c2(); act(async () => {
        const stem = inp.value.trim();
        if (!stem || stem === it.stem) return;
        const v = await go(() => api('PATCH', `/api/items/${it.id}`, { stem }));
        if (!v) return;
        V = v; drawBatch();
        await syncR2(d());
      }); } }, h('h2', null, `Đổi tên ${f.name}`), h('label.f', null, 'Tên mới', h('div.row', null, inp, h('span.mono.soft', null, `.${it.ext}`))),
      h('p.soft.small', null, `Đổi trong hồ sơ rồi cập nhật R2 ngay: đẩy file tên mới, xoá tên cũ.${waiting()}`), h('div.row', null, h('button.main', null, 'Đổi tên'), h('button', { type: 'button', onclick: c2 }, 'Huỷ'))));
      setTimeout(() => { inp.focus(); inp.select(); });
    };
    const remove = async (f) => {
      const text = f.itemId ? [`Xoá ${f.name} trên R2 và bỏ file này khỏi hồ sơ.`, 'Ảnh gốc vẫn còn trong đợt, thêm lại được.']
        : f.state === 'foreign' ? [`${f.name} không do công cụ đẩy lên (có thể ai đó tự tải lên).`, 'Xoá hẳn trên R2, không lấy lại được.'] : [`Xoá tên cũ ${f.name} trên R2.`];
      if (!(await ask(`Xoá ${f.name}?`, text, 'Xoá trên R2', true))) return;
      act(async () => { const v = await go(() => api('DELETE', `${fileUrl(f.name)}`)); if (v) { V = v; drawBatch(); toast(`Đã xoá ${f.name} trên R2`); } });
    };
    const wipe = () => {
      const all = h('input', { type: 'checkbox' });
      const foreign = data.files.filter((f) => f.state === 'foreign').length;
      dialog((c2) => h('div.stack', null, h('h2', null, `Xoá cả hồ sơ ${d().title} trên R2?`),
        h('p', null, `Xoá ${data.files.length - foreign} file công cụ đã đẩy trong ${data.bucket}/${data.path}.`),
        h('p', null, 'Hồ sơ trong công cụ vẫn giữ nguyên, sau này bấm "Đẩy hồ sơ này lên R2" để đẩy lại.'),
        foreign > 0 && h('label.row', null, all, `Xoá luôn ${foreign} file không do công cụ đẩy`),
        h('div.row', null, h('button.main.danger', { onclick: () => { c2(); act(async () => { const v = await go(() => api('DELETE', `/api/dossiers/${dossierId}/r2${all.checked ? '?all=1' : ''}`)); if (v) { V = v; drawBatch(); toast('Đã xoá hồ sơ trên R2'); } }); } }, 'Xoá trên R2'), h('button', { onclick: c2 }, 'Huỷ'))));
    };
    const add = () => {
      const pickSlot = sel([['', 'Chọn ô…'], ...V.slots.map((s) => [s.slot, `${s.slot === 'basic' ? 'cơ bản' : s.slot}: ${s.label}`])], '', (v) => {
        if (!v) return;
        close();
        tab = dossierId; drawBatch();
        // chọn xong ảnh thì đẩy luôn rồi mở lại bảng R2
        picker(V.slots.find((s) => s.slot === v), async () => { if (changesOf(d())) await syncR2(d()); r2Panel(dossierId); });
      }, { 'aria-label': 'Thêm vào ô' });
      dialog((c2) => h('div.stack', null, h('h2', null, 'Thêm file vào hồ sơ trên R2'), h('p.soft.small', null, 'Chọn ô, rồi chọn ảnh có sẵn hoặc tải file từ máy. Bấm "Xong" là file được đẩy lên R2.'), pickSlot, h('div', null, h('button', { onclick: c2 }, 'Huỷ'))));
    };

    const draw = () => {
      const x = d();
      if (!x) return close();
      const n = changesOf(x);
      const row = (f) => h('tr', null, h('td', null, thumbOf(f)), h('td.mono', null, f.name), h('td.small', null, f.size ? kb(f.size) : ''), h('td.small.soft', null, f.modified ? when(f.modified) : ''),
        h('td', null, h(`span.tag.${R2_STATE[f.state][0]}`, null, R2_STATE[f.state][1])),
        h('td', null, h('div.row', null, h('a.btn.tiny', { href: fileUrl(f.name), target: '_blank', rel: 'noopener' }, 'Xem'),
          f.itemId > 0 && h('button.tiny', { onclick: () => rename(f) }, 'Đổi tên'),
          h('button.tiny.danger', { onclick: () => remove(f) }, 'Xoá'))));
      dlg.replaceChildren(h('div.stack', null,
        h('div.row', null, h('div.grow', null, h('h2', null, `Hồ sơ ${x.title} trên R2`), h('div.mono.soft.small', null, data ? `${data.house ? `Nhà ${data.house} · ` : ''}${data.bucket}/${data.path}` : 'Đang đọc R2…')),
          h('button', { onclick: load }, 'Tải lại'), h('button', { onclick: add }, '+ Thêm file'), data?.files.length > 0 && h('button.danger', { onclick: wipe }, 'Xoá cả hồ sơ trên R2'), h('button.main', { onclick: close }, 'Đóng')),
        n > 0 && h('div.note.warn.row', null, h('span.grow', null, `Hồ sơ có ${n} thay đổi chưa lên R2.`), h('button.tiny.main', { onclick: () => act(() => syncR2(x)) }, 'Cập nhật R2 ngay')),
        data && h('div.scroll', null, h('table', null, h('thead', null, h('tr', null, ['', 'Tên trên R2', 'Dung lượng', 'Đẩy lúc', 'Trạng thái', ''].map((t) => h('th', null, t)))),
          h('tbody', null, data.files.map(row),
            data.missing.map((m) => h('tr', null, h('td', null, imgOf(m.imageId) && pic(imgOf(m.imageId), true)), h('td.mono', null, m.name), h('td'), h('td'), h('td', null, h('span.tag.warn', null, 'Chưa lên R2')), h('td'))),
            !data.files.length && !data.missing.length && h('tr', null, h('td', { colspan: 6 }, h('p.soft', null, 'Thư mục trên R2 đang trống.'))))))));
    };
    queueMicrotask(() => { draw(); load(); });
    return [];
  }, 'wide');
}

// ---------- Cắt ảnh ----------
// Kéo trên ảnh để vẽ khung mới. Nút "Khung" tạo sẵn 1 khung: kéo bên trong để dời, kéo 8 nút ở cạnh / góc để đổi cỡ
// Xoay: nút 90° và thanh chỉnh góc lẻ. Ảnh xoay góc lẻ thì nở ra thành hình chữ nhật bao ngoài, khung cắt tính theo hình bao đó (máy chủ xoay y hệt)
const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
function cropper(img, after) {
  let box = null; let drag = null; // drag = { mode: 'new' | 'move' | 'nw'…, p: điểm bắt đầu, b: khung lúc bắt đầu, r: khung ảnh trên màn hình }
  let quarter = 0; let fine = 0; let frameId = 0; let last = null;
  const angle = () => quarter * 90 + fine;
  dialog((close, dlg) => {
    const mark = h('div.mark', null, HANDLES.map((k) => h(`i.hd.${k}`, { 'data-h': k })));
    const shade = h('div.shade');
    const pic2 = h('img', { src: `/api/images/${img.id}/file${ver(img.id)}`, alt: 'Ảnh cần cắt', draggable: 'false' });
    const c = (v) => Math.max(0, Math.min(1, v));
    const at = (e, r) => [c((e.clientX - r.left) / r.width), c((e.clientY - r.top) / r.height)];
    const show = () => {
      if (!box) { mark.style.display = 'none'; shade.style.clipPath = 'none'; return; }
      const [l, t, r, b] = [box.x, box.y, box.x + box.w, box.y + box.h].map((v) => `${(v * 100).toFixed(3)}%`);
      Object.assign(mark.style, { display: 'block', left: l, top: t, width: `${box.w * 100}%`, height: `${box.h * 100}%` });
      shade.style.clipPath = `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${l} ${t}, ${r} ${t}, ${r} ${b}, ${l} ${b}, ${l} ${t})`;
    };
    const frame = () => { box = { x: 0.03, y: 0.03, w: 0.94, h: 0.94 }; show(); }; // phủ gần hết ảnh, kéo cạnh vào cho vừa
    const area = h('div.crop', {
      onpointerdown: (e) => {
        if (e.button > 0) return;
        e.preventDefault(); area.setPointerCapture(e.pointerId);
        const r = area.getBoundingClientRect();
        const mode = e.target.dataset?.h || (e.target === mark ? 'move' : 'new');
        drag = { mode, p: at(e, r), b: box && { ...box }, r };
        area.classList.add('dragging');
      },
      onpointermove: (e) => {
        if (!drag) return;
        last = e;
        // vẽ theo nhịp màn hình, không vẽ mỗi lần chuột nhích
        frameId ||= requestAnimationFrame(() => {
          frameId = 0;
          if (!drag || !last) return;
          const [x, y] = at(last, drag.r); const { mode, p, b } = drag;
          if (mode === 'new') box = { x: Math.min(x, p[0]), y: Math.min(y, p[1]), w: Math.abs(x - p[0]), h: Math.abs(y - p[1]) };
          else if (mode === 'move') box = { ...b, x: Math.max(0, Math.min(1 - b.w, b.x + x - p[0])), y: Math.max(0, Math.min(1 - b.h, b.y + y - p[1])) };
          else {
            let [l, t, r, d] = [b.x, b.y, b.x + b.w, b.y + b.h];
            if (mode.includes('w')) l = x; if (mode.includes('e')) r = x; if (mode.includes('n')) t = y; if (mode.includes('s')) d = y;
            box = { x: Math.min(l, r), y: Math.min(t, d), w: Math.abs(r - l), h: Math.abs(d - t) };
          }
          show();
        });
      },
      onpointerup: () => {
        // bấm nhầm 1 cái ngoài khung thì giữ khung cũ, không thành khung tí hon
        if (drag?.mode === 'new' && drag.b && (!box || box.w < 0.01 || box.h < 0.01)) { box = drag.b; show(); }
        drag = null; area.classList.remove('dragging');
      },
      onpointercancel: () => { drag = null; area.classList.remove('dragging'); },
    }, pic2, shade, mark);
    const scroller = h('div.cropscroll', null, area);
    // đặt cỡ khung bao và xoay ảnh bằng CSS: nhẹ, kéo thanh góc vẫn mượt
    const layout = () => {
      const w = pic2.naturalWidth; const hh = pic2.naturalHeight;
      if (!w || !hh) return;
      const rad = (angle() * Math.PI) / 180; const cos = Math.abs(Math.cos(rad)); const sin = Math.abs(Math.sin(rad));
      const W = w * cos + hh * sin; const H = w * sin + hh * cos;
      const maxW = Math.max(200, scroller.clientWidth - 4); const maxH = Math.max(200, window.innerHeight * 0.92 - 170);
      const s = Math.min(1, maxW / W, maxH / H);
      Object.assign(area.style, { width: `${W * s}px`, height: `${H * s}px` });
      Object.assign(pic2.style, { width: `${w * s}px`, height: `${hh * s}px`, left: `${((W - w) * s) / 2}px`, top: `${((H - hh) * s) / 2}px`, transform: `rotate(${angle()}deg)` });
    };
    pic2.onload = layout;
    const onResize = () => dlg.isConnected ? layout() : window.removeEventListener('resize', onResize);
    window.addEventListener('resize', onResize);
    const deg = h('span.mono.small', { style: 'min-width:4.5em;text-align:right' });
    const slider = h('input', { type: 'range', min: -45, max: 45, step: 0.5, value: 0, 'aria-label': 'Chỉnh góc lẻ', title: 'Chỉnh thẳng ảnh chụp nghiêng',
      oninput: (e) => { fine = Number(e.target.value); turned(); } });
    const turned = () => { deg.textContent = `${((angle() % 360) + 360) % 360}°`; slider.value = fine; layout(); };
    const turn = (n) => { quarter = (quarter + n + 4) % 4; turned(); };
    const straight = () => { fine = 0; turned(); };
    turned();
    frame(); // mở ra là có sẵn khung
    const send = (kind, whole) => go(async () => {
      const b = whole ? { x: 0, y: 0, w: 1, h: 1 } : box;
      if (!b || b.w < 0.005 || b.h < 0.005) throw new Error('Kéo chuột để khoanh vùng cần cắt trước');
      V = await api('POST', `/api/images/${img.id}/crop`, { ...b, kind, angle: angle() });
      if (kind === 'other' && V.ready.ai) V = await api('POST', `/api/batches/${V.id}/analyze`);
      close(); drawBatch(); after();
      if (kind === 'replace') toast(whole ? 'Đã xoay ảnh' : 'Đã ghi đè ảnh bằng phần đã cắt', { undo: () => restoreCrop(img.id, after) });
      else toast(kind === 'signature' ? 'Đã cắt chữ ký' : 'Đã cắt thành ảnh mới, nằm ở cột "Ảnh ngoài hồ sơ"');
    });
    dlg.onkeydown = (e) => {
      if (e.target.tagName === 'INPUT' || !box) return;
      const k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!k) return;
      e.preventDefault();
      const st = e.shiftKey ? 0.02 : 0.002;
      box = { ...box, x: Math.max(0, Math.min(1 - box.w, box.x + k[0] * st)), y: Math.max(0, Math.min(1 - box.h, box.y + k[1] * st)) }; show();
    };
    return [h('div.stack.croptop', null,
      h('div.row', null, h('span.grow', null, 'Kéo chuột trên ảnh để khoanh vùng, hoặc bấm "Khung" rồi kéo cạnh, góc cho vừa. Phím mũi tên để nhích khung'), h('button', { onclick: frame, title: 'Tạo khung 4 cạnh, kéo để dời và đổi cỡ' }, '⬚ Khung'), h('button', { onclick: () => send('signature') }, 'Đây là chữ ký người mời'), h('button.orange', { onclick: () => send('other') }, 'Cắt thành ảnh mới'), h('button.main', { onclick: () => send('replace'), title: 'Thay ảnh này bằng phần trong khung' }, 'Ghi đè ảnh này'),
        imgOf(img.id)?.cropped > 0 && h('button', { onclick: () => { close(); restoreCrop(img.id, after); }, title: 'Bỏ lần ghi đè gần nhất' }, '↶ Ảnh trước khi cắt'),
        h('button.red', { onclick: close }, 'Huỷ')),
      h('div.row', null, h('b.small', null, 'Xoay'), h('button', { onclick: () => turn(-1), title: 'Xoay trái 90°' }, '⟲ 90°'), h('button', { onclick: () => turn(1), title: 'Xoay phải 90°' }, '⟳ 90°'),
        slider, deg, h('button', { onclick: straight, title: 'Bỏ góc lẻ' }, '0°'), h('span.grow'),
        h('button', { onclick: () => (angle() % 360 ? send('replace', true) : toast('Ảnh chưa xoay')), title: 'Lưu ảnh đã xoay, giữ nguyên cả ảnh, không cắt' }, 'Chỉ xoay, lưu cả ảnh'))), scroller];
  }, 'wide');
}
// Xoay nhanh 90° cả ảnh, ghi đè (lấy lại được bằng "Ảnh trước khi cắt")
const rotateImg = (id, deg, after) => go(async () => {
  V = await api('POST', `/api/images/${id}/crop`, { x: 0, y: 0, w: 1, h: 1, kind: 'replace', angle: deg });
  drawBatch(); after?.();
  toast('Đã xoay ảnh', { undo: () => restoreCrop(id, after) });
});
// Bỏ lần ghi đè gần nhất, trả lại ảnh trước khi cắt
const restoreCrop = (id, after) => go(async () => { V = await api('POST', `/api/images/${id}/restore`); drawBatch(); after?.(); toast('Đã lấy lại ảnh trước khi cắt'); });
const ASK_SIGN = 'Anh/chị nhờ người mời tự ký tên trên giấy trắng bằng bút mực đậm, chụp thẳng và rõ rồi gửi lại giúp em.\n请邀请人本人用深色笔在白纸上签名，正面拍清楚后发给我们。谢谢！';

// Mọi trang PDF xếp dọc, cuộn tới đâu tải tới đó
function pdfView(id, stage) {
  const box = h('div.pages', null, h('p.wait', null, 'Đang mở PDF…'));
  api('GET', `/api/images/${id}/pages`).then(({ pages }) => {
    box.replaceChildren(...Array.from({ length: pages }, (_, n) => h('figure', null, h('img', { src: `/api/images/${id}/page/${n + 1}`, loading: n ? 'lazy' : 'eager', alt: `Trang ${n + 1}`, onclick: () => stage().classList.toggle('zoom') }), h('figcaption', null, `Trang ${n + 1}/${pages}`))));
  }).catch((e) => box.replaceChildren(h('p.wait', null, `${e.message}. Bấm "Mở PDF gốc" để xem.`)));
  return box;
}

// ---------- Xem ảnh lớn ----------
function viewer(id) {
  const order = step === 3 && cur() ? [...new Set([...cur().items.map((i) => i.imageId), ...V.images.map((i) => i.id)])] : V.images.map((i) => i.id);
  dialog((close, d) => {
    const draw = () => {
      const img = imgOf(id);
      if (!img) { close(); return; }
      const a = img.analysis;
      const move = (n) => { id = order[(order.indexOf(id) + n + order.length) % order.length]; draw(); };
      d.onkeydown = (e) => { if (/INPUT|SELECT/.test(e.target.tagName)) return; if (e.key === 'ArrowRight') move(1); if (e.key === 'ArrowLeft') move(-1); };
      const change = (body) => go(async () => { V = await api('PATCH', `/api/images/${id}`, body); drawBatch(); draw(); toast(V.dossiers.length ? 'Đã lưu và xếp lại hồ sơ' : 'Đã lưu'); });
      const stage = h('div.stage', null, img.ext === 'pdf' ? pdfView(id, () => stage) : h('img', { src: `/api/images/${id}/file${ver(id)}`, alt: typeName(img), onclick: () => stage.classList.toggle('zoom') }));
      const uses = V.dossiers.flatMap((x) => x.items.filter((i) => i.imageId === id).map((i) => `${x.title}: ${i.stem}`));
      const line = (t, v) => v && [h('dt', null, t), h('dd', null, v)];
      const dos = step === 3 && cur();
      d.replaceChildren(h('div.view', null, stage, h('aside.stack', null,
        h('div.row', null, h('button', { onclick: () => move(-1), 'aria-label': 'Ảnh trước' }, '←'), h('span.grow.small.soft', null, `${order.indexOf(id) + 1}/${order.length}`), h('button', { onclick: () => move(1), 'aria-label': 'Ảnh sau' }, '→'), h('button', { onclick: close }, 'Đóng')),
        h('div', null, h('h2', null, typeName(img)), h('p.soft.small', null, a?.summary || ''), h('p.mono.soft', null, img.name)),
        img.ext === 'pdf' && h('a.btn', { href: `/api/images/${id}/file`, target: '_blank', rel: 'noopener' }, 'Mở PDF gốc'),
        img.ext !== 'pdf' && h('div.row', null, h('button', { onclick: () => cropper(img, () => d.isConnected && draw()) }, 'Cắt / xoay ảnh'),
          h('button', { onclick: () => rotateImg(id, -90, () => d.isConnected && draw()), title: 'Xoay trái 90°', 'aria-label': 'Xoay trái 90°' }, '⟲'),
          h('button', { onclick: () => rotateImg(id, 90, () => d.isConnected && draw()), title: 'Xoay phải 90°', 'aria-label': 'Xoay phải 90°' }, '⟳'),
          img.cropped > 0 && h('button', { onclick: () => restoreCrop(id, () => d.isConnected && draw()), title: 'Bỏ lần ghi đè gần nhất' }, '↶ Ảnh trước khi cắt')),
        h('label.f', null, 'Loại giấy', sel([...(img.type ? [] : [['', 'Chưa nhận diện']]), ...Object.entries(V.labels)], img.type, (v) => v && change({ doc_type: v }))),
        h('label.f', null, 'Của ai', sel([['', 'Tự nhận / không của riêng ai'], ...V.people.map((p) => [p.id, pName(p.id)])], img.owner, (v) => change({ person_id: v }))),
        uses.length > 0 && h('div.small', null, h('b', null, 'Đang dùng làm'), uses.map((u) => h('div.mono', null, shorten(u.split(': ')[0]), ': ', shorten(u.split(': ')[1])))),
        img.why && V.dossiers.length > 0 && h('div.note.warn.small', null, img.why),
        dos && h('label.f', null, `Thêm vào hồ sơ ${dos.title}`, sel([['', 'Chọn ô…'], ...V.slots.map((s) => [s.slot, `${s.slot === 'basic' ? 'cơ bản' : s.slot}: ${s.label}`])], '', (v) => v && addTo(id, v).then((ok) => ok && draw()))),
        a && h('div.stack', null, h('h3', null, 'AI đọc được ', h('span.tag', { class: a.confidence === 'low' ? 'warn' : 'ok' }, { high: 'chắc chắn', medium: 'khá chắc', low: 'không chắc' }[a.confidence])),
          a.people.map((p) => h('dl', null, line('Vai trò', { holder: 'Chủ giấy', spouse: 'Vợ / chồng', child: 'Con', father: 'Bố', mother: 'Mẹ', inviter: 'Người mời', invitee: 'Người được mời', guardian: 'Người cam kết', other: 'Khác' }[p.role]), line('Tên', [p.name_latin, p.name_han].filter(Boolean).join(' ')), line('Ngày sinh', date(p.dob)), line('Hộ chiếu', p.passport_number), line('Số căn cước', p.id_number), line('Địa chỉ', p.address))),
          h('dl', null, line('Nơi cấp', a.issuing_authority), line('Hết hạn', date(a.expiry_date)), line('Visa xin', a.visa_type && `${a.visa_type}, ${a.stay_days} ngày`))))));
    };
    queueMicrotask(draw);
    return [];
  }, 'box');
}

// ---------- Lịch sử sai ----------
const filter = { status: 'open', cause: '' };
async function mistakesPage() {
  const { list, causes, kinds } = await api('GET', '/api/mistakes');
  const real = list.filter((m) => m.cause !== 'choice');
  const count = (f) => Object.entries(real.reduce((o, m) => { const k = f(m); if (k) o[k] = (o[k] || 0) + 1; return o; }, {})).sort((a, b) => b[1] - a[1]);
  const base = (s) => (/^\d{13}_/.test(s) ? 'cơ bản' : s.replace(/_?\d+(_goc)?$/, ''));
  const top = count((m) => (m.kind === 'name' && m.cause !== 'order' ? `${base(m.wrong)} → ${base(m.fixed)}` : m.kind === 'doc' ? `${m.wrong} → ${m.fixed}` : '')).slice(0, 6);
  const shown = list.filter((m) => (!filter.status || m.status === filter.status) && (!filter.cause || m.cause === filter.cause));
  const patch = (m, b) => go(async () => { await api('PATCH', `/api/mistakes/${m.id}`, b); Object.assign(m, b); });
  return [
    h('div.row', null, h('div.grow', null, h('h1', null, 'Lịch sử sai'), h('p.soft', null, 'Khi đẩy hồ sơ lên R2, công cụ so bản cuối với gợi ý ban đầu rồi ghi lại chỗ sai và nguyên nhân, để sửa quy tắc hoặc cách AI đọc. Các bước sửa giữa chừng không ghi.')), h('a.btn', { href: '/api/mistakes.csv' }, 'Xuất Excel (CSV)')),
    real.length > 0 && h('div.stats', null, count((m) => m.cause).map(([c, n]) => h('div.card', null, h('b', null, n), causes[c]))),
    top.length > 0 && h('div.card.stack', null, h('h2', null, 'Hay sai nhất'), h('div.row', null, top.map(([t, n]) => h('span.tag.warn', null, `${t}: ${n} lần`)))),
    h('div.row', null, h('label.f', null, 'Trạng thái', sel([['open', 'Chưa xử lý'], ['done', 'Đã xử lý'], ['', 'Tất cả']], filter.status, (v) => { filter.status = v; render(); })), h('label.f', null, 'Nguyên nhân', sel([['', 'Tất cả'], ...Object.entries(causes)], filter.cause, (v) => { filter.cause = v; render(); }))),
    !shown.length ? h('p.soft', null, 'Không có dòng nào.') : h('div.card.scroll', null, h('table', null, h('thead', null, h('tr', null, ['Ảnh', 'Hồ sơ', 'Gợi ý sai → đã sửa', 'Phân tích', 'Nguyên nhân và ghi chú', ''].map((t) => h('th', null, t)))),
      h('tbody', null, shown.map((m) => h('tr', null,
        h('td', null, m.img ? h('a.pic.s', { href: `/api/images/${m.img}/file`, target: '_blank', rel: 'noopener' }, m.ext === 'pdf' ? 'PDF' : '', thumb(m.img, 'Ảnh gốc')) : h('span.soft.small', null, m.image_id ? 'Đã xoá' : '')),
        h('td.small', null, h('a', { href: `#/dot/${m.batch_id}` }, m.context.batch), h('div.soft', null, `${m.context.visa} ${m.context.region === 'north' ? 'Bắc' : 'Nam'}, ${when(m.updated)}`), me.role === 'admin' && h('div.soft', null, m.user_name)),
        h('td', null, h('span.tag', null, kinds[m.kind]), h('div.mono', null, shorten(m.wrong), ' → ', h('b', null, shorten(m.fixed)))), h('td.small', null, m.analysis),
        h('td', null, h('div.stack', null, sel(Object.entries(causes), m.cause, (v) => patch(m, { cause: v }), { 'aria-label': 'Nguyên nhân' }), h('textarea', { rows: 2, value: m.note, placeholder: 'Ghi chú để sửa sau', 'aria-label': 'Ghi chú', onchange: (e) => patch(m, { note: e.target.value }) }))),
        h('td', null, h('button.tiny', { onclick: async () => { await patch(m, { status: m.status === 'done' ? 'open' : 'done' }); render(); } }, m.status === 'done' ? 'Mở lại' : 'Đã xử lý'))))))),
  ];
}

// ---------- Tài khoản ----------
async function accountPage() {
  const pass = (n, ac) => h('input', { type: 'password', name: n, required: true, minlength: 8, autocomplete: ac });
  const form = (title, fields, button, send) => h('form.card.stack', { onsubmit: (e) => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); go(async () => { await send(f); toast('Đã lưu'); render(); }); } }, h('h2', null, title), h('div.row', null, fields.map(([t, el]) => h('label.f', null, t, el))), h('div', null, h('button.main', null, button)));
  const mine = form('Đổi mật khẩu của tôi', [['Mật khẩu hiện tại', pass('old', 'current-password')], ['Mật khẩu mới, ít nhất 8 ký tự', pass('password', 'new-password')]], 'Đổi mật khẩu', (f) => api('POST', '/api/me/password', f));
  if (me.role !== 'admin') return mine;
  const users = await api('GET', '/api/users');
  const roles = [['staff', 'Nhân viên: chỉ thấy hồ sơ của mình'], ['admin', 'Quản trị: thấy tất cả']];
  const patch = (u, b) => go(async () => { try { await api('PATCH', `/api/users/${u.id}`, b); toast('Đã lưu'); } finally { render(); } });
  const edit = (u) => {
    const un = h('input', { value: u.username, required: true, autocomplete: 'off' }); const nm = h('input', { value: u.name });
    const rl = h('select', null, options(roles, u.role));
    dialog((close) => h('form.stack', { onsubmit: (e) => { e.preventDefault(); close(); patch(u, { username: un.value, name: nm.value, role: rl.value }); } },
      h('h2', null, `Sửa tài khoản ${u.username}`), h('label.f', null, 'Tên đăng nhập', un), h('label.f', null, 'Họ tên', nm), h('label.f', null, 'Quyền', rl), h('button.main', null, 'Lưu')));
  };
  const remove = (u) => {
    const to = h('select', null, options(users.filter((x) => x.id !== u.id && x.active).map((x) => [x.id, `${x.name} (${x.username})`]), me.id));
    dialog((close) => h('form.stack', { onsubmit: (e) => { e.preventDefault(); close(); go(async () => { try { await api('DELETE', `/api/users/${u.id}?to=${to.value}`); toast(`Đã xoá ${u.username}`); } finally { render(); } }); } },
      h('h2', null, `Xoá tài khoản ${u.username}?`), h('p', null, `${u.batches} đợt, lịch sử sai và phí AI của người này chuyển sang:`), to,
      h('p.soft.small', null, 'Người này bị đăng xuất ngay và không đăng nhập lại được. Muốn tạm ngừng thì dùng "Khoá".'), h('button.main.danger', null, 'Xoá tài khoản')));
  };
  return [
    h('div.card.scroll', null, h('h2', null, 'Tài khoản'), h('table', null, h('thead', null, h('tr', null, ['Tên đăng nhập', 'Họ tên', 'Quyền', 'Số đợt', 'Trạng thái', ''].map((t) => h('th', null, t)))), h('tbody', null, users.map((u) => h('tr', null, h('td', null, u.username, u.id === me.id ? ' (bạn)' : ''), h('td', null, u.name), h('td', null, sel(roles, u.role, (v) => patch(u, { role: v }), { 'aria-label': `Quyền của ${u.username}` })), h('td', null, u.batches), h('td', null, h(`span.tag.${u.active ? 'ok' : 'err'}`, null, u.active ? 'Đang dùng' : 'Đã khoá')),
      h('td', null, h('div.row', null, h('button.tiny', { onclick: () => { const p = pass('p', 'new-password'); dialog((close) => h('form.stack', { onsubmit: (e) => { e.preventDefault(); close(); patch(u, { password: p.value }); } }, h('h2', null, `Mật khẩu mới cho ${u.username}`), p, h('p.soft.small', null, 'Người này sẽ bị đăng xuất ở mọi máy.'), h('button.main', null, 'Đặt mật khẩu'))); } }, 'Đặt lại mật khẩu'), h('button.tiny', { onclick: () => patch(u, { active: !u.active }) }, u.active ? 'Khoá' : 'Mở khoá'), h('button.tiny', { onclick: () => edit(u) }, 'Sửa'), u.id !== me.id && h('button.tiny.danger', { onclick: () => remove(u) }, 'Xoá')))))))),
    form('Thêm tài khoản', [['Tên đăng nhập', h('input', { name: 'username', required: true, autocomplete: 'off' })], ['Họ tên', h('input', { name: 'name' })], ['Mật khẩu, ít nhất 8 ký tự', pass('password', 'new-password')], ['Quyền', h('select', { name: 'role' }, options(roles, 'staff'))]], 'Thêm', (f) => api('POST', '/api/users', f)),
    mine,
  ];
}

try { me = await api('GET', '/api/me'); } catch { me = null; }
render();
