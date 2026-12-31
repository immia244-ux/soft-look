// 화면 꾸미기: 화면에 보여 줄 이름, 마지막 대사, 사진만 읽는다. 대화 내용과 캐릭터는 바꾸지 않는다.
// 바꾸는 것은 셋뿐: ‘이름 바꾸기’를 눌러 저장한 방의 이름, 한 번 더 물어본 뒤 ‘삭제’를 누른 방,
// 그리고 ‘내 맘대로 시작’을 고른 새 방의 첫인사. 첫인사 말고 다른 글이 하나라도 있는 방은 건드리지 않는다.
// 보관함은 어떤 대화가 어느 묶음에 있는지만 이 확장의 저장소(boxes.json)에 적는다.
const COVER = "cover.json", BOXES = "boxes.json", MAX = 3000000, PIC = 400000, PAGE = 200, MOST = 1000;
export function snippet(raw, bare = false) {
  const t = String(raw || "").replace(/<think[\s\S]*?<\/think\w*>/gi, "").replace(bare ? /```\w*|<(style|script)\b[\s\S]*?<\/\1>/gi : /$^/, "").replace(/<think[\s\S]*?<\/think\w*>/gi, "").replace(/```[\s\S]*?(```|$)/g, "").replace(bare ? /$^/ : /<(style|script|details|group-chat|peek-view)\b[\s\S]*?<\/\1>/gi, "").replace(/<[^>\n]*>/g, "").replace(/!\[[^\]]*\]\([^)]*\)|\[\[[^\]\n]*\]\]|📱\[[^\]\n]*\]/g, "").replace(/[*_`#>]/g, "").trim();
  if (!t) return "";
  // 마지막 대사가 있으면 그것을, 없으면 마지막 줄을 보여 준다
  const said = [...t.matchAll(/["“]([^"“”\n]{2,200})["”]/g)].map((m) => m[1].trim()).filter(Boolean), line = said.length ? `"${said[said.length - 1]}"` : t.split("\n").map((x) => x.trim()).filter(Boolean).pop() || "";
  return line.length > 90 ? `${line.slice(0, 88).trimEnd()}…` : line;
}
// 마지막 답이 비었거나 상태창뿐이면 그 앞의 말을 보여 준다
export const lastLine = (list) => { const m = [...(list || [])].reverse().filter((x) => x && x.role !== "system"); for (const bare of [false, true]) for (const x of m) { const v = snippet(x.content, bare); if (v) return v; } return ""; };
// 새 방을 만들면 루미버스가 날짜와 시간을 이름으로 붙인다. 그런 이름인지 본다
export const dated = (n) => /^\d{4}\. ?\d{1,2}\. ?\d{1,2}\.? (오전|오후) ?\d{1,2}:\d\d(:\d\d)?$/.test(String(n).trim()) || /^[A-Z][a-z]{2,8}\.? \d{1,2}, \d{4}(,| at) \d{1,2}:\d\d(:\d\d)?\s?(AM|PM)$/.test(String(n).trim());
const who = new Map();
async function person(id, userId) {
  if (!id) return null; const key = `${userId}:${id}`, old = who.get(key); if (old && Date.now() - old.at < 60000) return old.v;
  const c = await spindle.characters.get(id, userId), v = c ? { name: c.name || "", avatar: c.avatar_url || `/api/v1/characters/${encodeURIComponent(id)}/avatar`, art: `/api/v1/characters/${encodeURIComponent(id)}/avatar` } : null; who.set(key, { at: Date.now(), v }); return v;
}
const soft = async (fn, or) => { try { return await fn(); } catch (e) { console.warn("[화면 꾸미기]", e?.message || e); return or; } };
const isGroup = (c) => c?.metadata?.group === true || c?.metadata?.group === 1;
async function cover(userId) {
  if (!(await spindle.userStorage.exists(COVER, userId))) return { kind: "cake", pos: 50 };
  const v = JSON.parse(await spindle.userStorage.read(COVER, userId)); return { kind: ["cake", "art", "mine"].includes(v?.kind) ? v.kind : "cake", pos: Math.max(0, Math.min(100, Number(v?.pos ?? 50) || 0)), ...(v?.data ? { data: v.data } : {}) };
}
// ===== 대화와 캐릭터 목록 =====
async function every(get) { const out = []; for (let offset = 0; offset < MOST; offset += PAGE) { const r = await get(offset), d = r?.data || []; out.push(...d); if (d.length < PAGE || out.length >= (r?.total ?? 0)) break; } return out; }
const cast = new Map(), lines = new Map();
async function people(userId) {
  const old = cast.get(userId); if (old && Date.now() - old.at < 15000) return old.v;
  const v = (await every((offset) => spindle.characters.list({ limit: PAGE, offset, userId }))).map((c) => ({ id: c.id, name: c.name || "이름 없음", avatar: `/api/v1/characters/${encodeURIComponent(c.id)}/avatar?size=sm`, art: `/api/v1/characters/${encodeURIComponent(c.id)}/avatar?size=lg`, at: (c.updated_at || c.created_at || 0) * 1000 }));
  cast.set(userId, { at: Date.now(), v }); return v;
}
async function line(id, at, userId) {
  const key = `${userId}:${id}`, old = lines.get(key); if (old && old.at === at) return old.v;
  const last = await soft(async () => await spindle.chat.getMessages(id, { tail: 6, light: true }), null), v = lastLine(last);
  if (last) lines.set(key, { at, v }); if (lines.size > 4000) lines.delete(lines.keys().next().value); return v;
}
async function everything(userId) {
  const list = (await every((offset) => spindle.chats.list({ limit: PAGE, offset, userId }))).filter((c) => c && !c.metadata?.temporary && !c.metadata?.is_temporary && !c.metadata?.hidden_from_recent).sort((x, y) => (y.updated_at || 0) - (x.updated_at || 0));
  const chars = await soft(() => people(userId), []), by = new Map(chars.map((c) => [c.id, c])), rooms = [];
  for (const c of list) {
    const p = by.get(c.character_id), who = p?.name || "", at = c.updated_at || 0, had = lines.get(`${userId}:${c.id}`);
    rooms.push({ id: c.id, cid: p ? c.character_id : "", name: (dated(c.name) ? who : c.name) || c.name || who || "이름 없는 방", own: c.name || "", who: isGroup(c) ? c.name || who : who || c.name || "이름 없는 방", group: isGroup(c), avatar: p?.avatar || "", art: p?.art || "", at: at * 1000, line: had && had.at === at ? had.v : null });
  }
  if (rooms[0] && rooms[0].line === null) rooms[0].line = await line(rooms[0].id, rooms[0].at / 1000, userId);
  const tally = new Map(); for (const r of rooms) if (r.cid && !r.group) { const t = tally.get(r.cid) || { n: 0, at: 0 }; t.n++; t.at = Math.max(t.at, r.at); tally.set(r.cid, t); }
  return { rooms, chars: chars.map((c) => ({ ...c, count: tally.get(c.id)?.n || 0, at: Math.max(c.at, tally.get(c.id)?.at || 0) })).sort((x, y) => y.at - x.at) };
}

// ===== 내보내기 =====
// 고른 만큼만 읽어서 화면으로 돌려준다. 어디로 보낼지는 사용자가 휴대폰의 공유 창에서 고른다
const thought = (t) => String(t || "").replace(/<think[\s\S]*?<\/think\w*>/gi, "").replace(/data:[a-z]+\/[\w.+-]+;base64,[A-Za-z0-9+/=]+/g, "사진").trim();
export const story = (raw) => { const t = thought(raw).replace(/```[\s\S]*?(```|$)/g, "").replace(/<(style|script|details|group-chat|peek-view)\b[\s\S]*?<\/\1>/gi, "").replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/?[a-z][^>\n]*>/gi, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim(); return t; };
export function pack(list, n, bare) {
  const all = (list || []).filter((m) => m && m.role !== "system" && !m.hidden), out = [];
  for (const m of n ? all.slice(-n) : all) { const t = bare ? story(m.content) : thought(m.content); if (t) out.push({ i: Number.isFinite(m.index_in_chat) ? m.index_in_chat + 1 : 0, who: m.name || (m.role === "user" ? "나" : "캐릭터"), text: t }); }
  return out;
}

// ===== 보관함 =====
const text = (v, n) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
export function icon(v) {
  if (v?.k === "mine" && typeof v.v === "string" && v.v.length <= PIC && /^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$/.test(v.v)) return { k: "mine", v: v.v };
  if (v?.k === "art" && typeof v.v === "string" && /^[\w-]{1,64}$/.test(v.v)) return { k: "art", v: v.v };
  return { k: "px", v: text(v?.k === "px" ? v.v : "", 10) || "체리" };
}
export function change(list, m, make = () => crypto.randomUUID()) {
  const boxes = list.map((b) => ({ ...b, chats: [...b.chats] })), ids = Array.isArray(m.chats) ? [...new Set(m.chats.filter((x) => typeof x === "string" && x.length <= 64))].slice(0, 5000) : [], at = boxes.findIndex((b) => b.id === m.id), need = () => { if (at < 0) throw new Error("보관함을 찾지 못했어요. 화면을 다시 열어 주세요."); return boxes[at]; };
  const leave = () => { const s = new Set(ids); for (const b of boxes) b.chats = b.chats.filter((x) => !s.has(x)); };
  if (m.op === "save") {
    const name = text(m.name, 30); if (!name) throw new Error("보관함 이름을 적어 주세요.");
    if (m.id) { const b = need(); b.name = name; b.icon = icon(m.icon); return { boxes, id: b.id }; }
    if (boxes.length >= 100) throw new Error("보관함은 100개까지 만들 수 있어요."); const id = make(); leave(); boxes.push({ id, name, icon: icon(m.icon), chats: ids }); return { boxes, id };
  }
  if (m.op === "del") { need(); boxes.splice(at, 1); return { boxes }; }
  if (m.op === "first") { const b = need(); boxes.splice(at, 1); boxes.unshift(b); return { boxes, id: b.id }; }
  if (m.op === "set") { const b = need(); leave(); b.chats = ids; return { boxes, id: b.id }; }
  if (m.op === "move") { if (m.id) { const b = need(); leave(); b.chats = [...ids, ...b.chats]; return { boxes, id: b.id }; } leave(); return { boxes }; }
  throw new Error("알 수 없는 요청이에요.");
}
async function boxes(userId) {
  if (!(await spindle.userStorage.exists(BOXES, userId))) return [];
  const v = JSON.parse(await spindle.userStorage.read(BOXES, userId)); if (!Array.isArray(v?.list)) throw new Error("보관함 파일을 읽지 못했어요.");
  return v.list.filter((b) => b && typeof b.id === "string").map((b) => ({ id: b.id, name: text(b.name, 30) || "보관함", icon: icon(b.icon), chats: Array.isArray(b.chats) ? b.chats.filter((x) => typeof x === "string") : [] }));
}
const turns = new Map();
const inTurn = (userId, fn) => { const p = (turns.get(userId) || Promise.resolve()).catch(() => {}).then(fn); turns.set(userId, p); return p; };
// 아직 첫인사뿐인 방이면 그 첫인사를, 비어 있으면 null을, 이야기가 시작된 방이면 undefined를 준다
async function opening(chatId) { const l = await spindle.chat.getMessages(chatId, { tail: 3, light: true }); return !l?.length ? null : l.length === 1 && l[0].role === "assistant" ? l[0] : undefined; }
async function handle(m, userId) {
  const send = (x) => spindle.sendToFrontend(x, userId);
  if (m.type === "sl_home") return send({ type: "sl_home", cover: await soft(() => cover(userId), { kind: "cake", pos: 50 }), boxes: await soft(() => boxes(userId), null), ...(await everything(userId)) });
  if (m.type === "sl_lines") { const out = {}; for (const x of (Array.isArray(m.want) ? m.want : []).slice(0, 24)) if (typeof x?.id === "string") out[x.id] = await line(x.id, Number(x.at) / 1000 || 0, userId); return send({ type: "sl_lines", lines: out }); }
  if (m.type === "sl_name") {
    const id = String(m.chatId || ""), name = text(m.name, 80); if (!name) throw new Error("방 이름을 적어 주세요."); if (!(await spindle.chats.get(id, userId))) throw new Error("이 방을 찾지 못했어요.");
    await spindle.chats.update(id, { name }, userId); return send({ type: "sl_name", id, name });
  }
  if (m.type === "sl_free") return inTurn(userId, async () => {
    const id = String(m.chatId || ""), text = String(m.text || "").replace(/\r/g, "").trim().slice(0, 20000); if (!(await spindle.chats.get(id, userId))) throw new Error("이 방을 찾지 못했어요.");
    const first = await opening(id); if (first === undefined) throw new Error("이미 이야기가 시작된 방이에요. 새 대화를 열어 주세요.");
    if (m.how === "write") { if (!text) throw new Error("첫 장면을 적어 주세요."); if (first) await spindle.chat.updateMessage(id, first.id, { content: text }); else await spindle.chat.appendMessage(id, { role: "assistant", content: text }); }
    else if (first) await spindle.chat.deleteMessage(id, first.id);
    return send({ type: "sl_free", chatId: id, how: m.how });
  });
  if (m.type === "sl_out") {
    const id = String(m.chatId || ""), n = [10, 30].includes(m.n) ? m.n : 0, c = await spindle.chats.get(id, userId); if (!c) throw new Error("이 방을 찾지 못했어요.");
    const p = await soft(() => person(c.character_id, userId), null), list = await spindle.chat.getMessages(id, n ? { tail: Math.min(1000, n + 20), light: true, includeExtra: false } : { light: true, includeExtra: false });
    return send({ type: "sl_out", chatId: id, n, bare: m.bare === true, name: isGroup(c) ? c.name || "" : p?.name || "", room: dated(c.name) ? "" : c.name || "", items: pack(list, n, m.bare === true) });
  }
  if (m.type === "sl_del") return inTurn(userId, async () => {
    const ids = Array.isArray(m.chats) ? [...new Set(m.chats.filter((x) => typeof x === "string" && x && x.length <= 64))].slice(0, MOST) : [], gone = []; if (!ids.length) throw new Error("지울 방을 골라 주세요.");
    // 이미 없는 방은 지운 것으로 친다. 하나가 안 지워져도 나머지는 이어서 지운다
    for (const id of ids) { let ok = false; try { ok = (await spindle.chats.delete(id, userId)) || !(await spindle.chats.get(id, userId)); } catch (e) { if (!gone.length && /permission/i.test(String(e?.message || e))) throw e; console.warn("[화면 꾸미기] 방을 지우지 못함", e?.message || e); } if (ok) { gone.push(id); lines.delete(`${userId}:${id}`); } }
    const s = new Set(gone), was = await soft(() => boxes(userId), null); let list = was; if (was?.some((b) => b.chats.some((x) => s.has(x)))) { list = was.map((b) => ({ ...b, chats: b.chats.filter((x) => !s.has(x)) })); await soft(() => spindle.userStorage.setJson(BOXES, { v: 1, list }, { userId }), null); }
    return send({ type: "sl_gone", ids: gone, left: ids.length - gone.length, boxes: list });
  });
  if (m.type === "sl_box") return inTurn(userId, async () => { const r = change(await boxes(userId), m); await spindle.userStorage.setJson(BOXES, { v: 1, list: r.boxes }, { userId }); return send({ type: "sl_boxes", op: m.op, made: m.op === "save" && !m.id ? r.id : "", boxes: r.boxes }); });
  if (m.type === "sl_chat") {
    const c = m.chatId ? await soft(() => spindle.chats.get(String(m.chatId), userId), null) : null, p = c ? await soft(() => person(c.character_id, userId), null) : null;
    const me = await soft(() => spindle.personas.getActive(userId), null), a = await soft(() => spindle.presets.getActive(m.chatId ? String(m.chatId) : undefined, userId), null), preset = a?.preset_id ? await soft(() => spindle.presets.get(a.preset_id, userId), null) : null;
    return send({ type: "sl_chat", chatId: m.chatId || "", name: c ? (isGroup(c) ? c.name : p?.name) || c.name || "" : "", room: c ? (dated(c.name) ? p?.name : c.name) || c.name || p?.name || "" : "", own: c?.name || "", fresh: c ? (await soft(() => opening(c.id), undefined)) !== undefined : false, avatar: p?.avatar || "", me: me?.name || "", preset: preset?.name || "" });
  }
  if (m.type === "sl_cover") {
    const now = await soft(() => cover(userId), { kind: "cake", pos: 50 }), next = { kind: ["cake", "art", "mine"].includes(m.kind) ? m.kind : now.kind, pos: Number.isFinite(m.pos) ? Math.max(0, Math.min(100, m.pos)) : now.pos, data: now.data };
    if (m.data !== undefined) { if (typeof m.data !== "string" || !/^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$/.test(m.data) || m.data.length > MAX) throw new Error("이 사진은 쓸 수 없어요. 다른 사진을 골라 주세요."); next.data = m.data; next.kind = "mine"; next.pos = 50; }
    if (next.kind === "mine" && !next.data) next.kind = "cake";
    await spindle.userStorage.setJson(COVER, next, { userId }); return send({ type: "sl_cover", cover: next });
  }
}
spindle.onFrontendMessage((m, userId) => {
  if (!m || typeof m !== "object" || !String(m.type).startsWith("sl_")) return;
  handle(m, userId).catch((e) => { console.warn("[화면 꾸미기]", e); const t = String(e?.message || e); spindle.sendToFrontend({ type: "sl_error", from: m.type, message: /permission/i.test(t) ? "권한이 꺼져 있어요." : t.slice(0, 160) }, userId); });
});
