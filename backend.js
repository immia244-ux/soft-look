// 화면 꾸미기: 첫 화면과 메뉴에 보여 줄 이름, 마지막 대사, 사진만 읽는다. 채팅과 캐릭터는 바꾸지 않는다.
const COVER = "cover.json", MAX = 3000000;
export function snippet(raw) {
  const t = String(raw || "").replace(/<think[\s\S]*?<\/think\w*>/gi, "").replace(/```[\s\S]*?(```|$)/g, "").replace(/<(style|script|details|group-chat|peek-view)\b[\s\S]*?<\/\1>/gi, "").replace(/<[^>\n]*>/g, "").replace(/!\[[^\]]*\]\([^)]*\)|\[\[[^\]\n]*\]\]|📱\[[^\]\n]*\]/g, "").replace(/[*_`#>]/g, "").trim();
  if (!t) return "";
  // 마지막 대사가 있으면 그것을, 없으면 마지막 줄을 보여 준다
  const said = [...t.matchAll(/["“]([^"“”\n]{2,200})["”]/g)].map((m) => m[1].trim()).filter(Boolean), line = said.length ? `"${said[said.length - 1]}"` : t.split("\n").map((x) => x.trim()).filter(Boolean).pop() || "";
  return line.length > 90 ? `${line.slice(0, 88).trimEnd()}…` : line;
}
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
async function rooms(userId) {
  const { data } = await spindle.chats.list({ limit: 30, userId }), out = [];
  for (const c of (data || []).filter((x) => x && !x.metadata?.temporary && !x.metadata?.is_temporary).sort((a, b) => (b.updated_at || 0) - (a.updated_at || 0)).slice(0, 7)) {
    const p = await soft(() => person(c.character_id, userId), null), last = await soft(async () => (await spindle.chat.getMessages(c.id, { tail: 3, light: true })).filter((m) => m.role !== "system").pop(), null);
    out.push({ id: c.id, name: (isGroup(c) ? c.name : p?.name) || c.name || "이름 없는 방", room: c.name || "", avatar: p?.avatar || "", art: p?.art || "", line: snippet(last?.content), at: (c.updated_at || 0) * 1000 });
  }
  return out;
}
async function handle(m, userId) {
  const send = (x) => spindle.sendToFrontend(x, userId);
  if (m.type === "sl_home") return send({ type: "sl_home", cover: await soft(() => cover(userId), { kind: "cake", pos: 50 }), rooms: await rooms(userId) });
  if (m.type === "sl_chat") {
    const c = m.chatId ? await soft(() => spindle.chats.get(String(m.chatId), userId), null) : null, p = c ? await soft(() => person(c.character_id, userId), null) : null;
    const me = await soft(() => spindle.personas.getActive(userId), null), a = await soft(() => spindle.presets.getActive(m.chatId ? String(m.chatId) : undefined, userId), null), preset = a?.preset_id ? await soft(() => spindle.presets.get(a.preset_id, userId), null) : null;
    return send({ type: "sl_chat", chatId: m.chatId || "", name: c ? (isGroup(c) ? c.name : p?.name) || c.name || "" : "", avatar: p?.avatar || "", me: me?.name || "", preset: preset?.name || "" });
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
