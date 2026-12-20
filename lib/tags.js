import { q } from "./db";
import { randomId, seal, unseal } from "./crypto";
import { email, phone, str, url } from "./validate";
import { body } from "./api";

// Tags: one permanent short link (/t/<code>) per physical NFC tag, NFC card or printed QR.
// What the link does is decided here and can be changed any time without rewriting the tag.
export const TAG_KINDS = ["nfc_tag", "nfc_card", "qr"];
export const TAG_ACTIONS = ["card", "link", "upi", "contact", "hook"];
export const MAX_TAGS = 500;

const parse = (v) => {
  if (v && typeof v === "object") return v;
  try {
    return v ? JSON.parse(v) : {};
  } catch {
    return {};
  }
};

/** Hostnames an automation tag may call. Nothing else is ever fetched from the server. */
export const hookHosts = () =>
  String(process.env.TAG_HOOK_HOSTS || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

function hookUrl(v) {
  const s = str(v, 400);
  if (!s) return null;
  try {
    const u = new URL(s);
    if (u.protocol !== "https:" || u.username || u.password) return null;
    if (!hookHosts().includes(u.hostname.toLowerCase())) return null;
    return u.toString();
  } catch {
    return null;
  }
}

/** Whitelist validation. Returns { tag, errors }; `tag.target.slug` (card action) is resolved to a card id by the caller. */
export function cleanTag(input = {}) {
  const errors = {};
  const t = input.target && typeof input.target === "object" ? input.target : {};
  const out = {
    name: str(input.name, 80),
    kind: TAG_KINDS.includes(input.kind) ? input.kind : "nfc_tag",
    action: TAG_ACTIONS.includes(input.action) ? input.action : "",
    status: input.status === "off" ? "off" : "on",
    target: {},
  };
  if (!out.name) errors.name = "Give this tag a name";
  if (!out.action) errors.action = "Choose what the tag does";

  if (out.action === "card") {
    const slug = str(t.slug, 40).toLowerCase().replace(/^\/+/, "");
    if (!/^[a-z0-9-]{3,40}$/.test(slug)) errors.slug = "Enter the card's link name";
    else out.target = { slug };
  }
  if (out.action === "link") {
    const u = url(t.url);
    if (!u) errors.url = "Enter a valid web address";
    else out.target = { url: u };
  }
  if (out.action === "upi") {
    const pa = str(t.pa, 100);
    const am = str(t.am, 12);
    if (!/^[A-Za-z0-9._-]{2,80}@[A-Za-z0-9.-]{2,40}$/.test(pa)) errors.pa = "Enter a UPI ID like name@bank";
    if (am && !(/^\d{1,6}$|^\d{1,6}\.\d{1,2}$/.test(am) && Number(am) > 0)) errors.am = "Enter an amount like 499 or 499.50, or leave it empty";
    if (!str(t.pn, 60)) errors.pn = "Add the name shown to the payer";
    out.target = { pa, pn: str(t.pn, 60), am: am ? String(Number(am)) : "", tn: str(t.tn, 60) };
  }
  if (out.action === "contact") {
    const c = { name: str(t.name, 80), title: str(t.title, 80), company: str(t.company, 80), phone: phone(t.phone), email: email(t.email), website: url(t.website) };
    if (!c.name) errors.cname = "Add a name";
    if (c.phone === null) errors.phone = "Enter a 10-digit mobile number or +country number";
    if (c.email === null) errors.email = "Enter a valid email";
    if (c.website === null) errors.website = "Enter a valid web address";
    if (!c.phone && !c.email && c.phone !== null && c.email !== null) errors.phone = "Add a phone number or an email";
    out.target = c;
  }
  if (out.action === "hook") {
    const u = hookUrl(t.url);
    if (!hookHosts().length) errors.url = "Automation tags are off. Set TAG_HOOK_HOSTS on the server first";
    else if (!u) errors.url = `Use an https link on ${hookHosts().join(" or ")}`;
    else out.target = { url: u, label: str(t.label, 60) };
  }
  return { tag: out, errors };
}

// The webhook link works like a password, so it is encrypted at rest.
const pack = (action, target) => JSON.stringify(action === "hook" ? { ...target, url: seal(target.url) } : target);
const unpack = (action, raw) => {
  const t = parse(raw);
  return action === "hook" && t.url ? { ...t, url: unseal(t.url) } : t;
};

function fromRow(r) {
  if (!r) return null;
  return {
    id: r.id,
    userId: r.user_id,
    code: r.code,
    name: r.name,
    kind: r.kind,
    action: r.action,
    target: unpack(r.action, r.target),
    status: r.status,
    taps: Number(r.taps || 0),
    taps30: Number(r.taps30 || 0),
    lastTapAt: r.last_tap_at,
    cardSlug: r.card_slug || "",
    createdAt: r.created_at,
  };
}

/* ---------- owner-scoped (every query filters on user_id) ---------- */

export async function listMyTags(userId) {
  const rows = await q(
    `SELECT t.*, c.slug AS card_slug,
       (SELECT COUNT(*) FROM tag_events e WHERE e.tag_id = t.id AND e.created_at >= UTC_TIMESTAMP() - INTERVAL 30 DAY) AS taps30
     FROM tags t LEFT JOIN cards c ON t.action = 'card' AND c.id = JSON_EXTRACT(t.target, '$.cardId')
     WHERE t.user_id = ? ORDER BY t.id DESC LIMIT ?`,
    [userId, MAX_TAGS]
  );
  return rows.map(fromRow);
}

export async function countMyTags(userId) {
  const r = await q("SELECT COUNT(*) AS n FROM tags WHERE user_id = ?", [userId]);
  return Number(r[0].n);
}

export async function getMyTag(userId, id) {
  const r = await q("SELECT * FROM tags WHERE id = ? AND user_id = ?", [id, userId]);
  return fromRow(r[0]);
}

export async function createTag(userId, t) {
  for (let i = 0; i < 5; i++) {
    try {
      const r = await q("INSERT INTO tags (user_id, code, name, kind, action, target, status) VALUES (?,?,?,?,?,?,?)", [
        userId,
        randomId(8),
        t.name,
        t.kind,
        t.action,
        pack(t.action, t.target),
        t.status,
      ]);
      return r.insertId;
    } catch (e) {
      if (e.code !== "ER_DUP_ENTRY") throw e;
    }
  }
  throw new Error("could not allocate tag code");
}

export const updateMyTag = (userId, id, t) =>
  q("UPDATE tags SET name = ?, kind = ?, action = ?, target = ?, status = ? WHERE id = ? AND user_id = ?", [t.name, t.kind, t.action, pack(t.action, t.target), t.status, id, userId]);

export const deleteMyTag = (userId, id) => q("DELETE FROM tags WHERE id = ? AND user_id = ?", [id, userId]);

/** Card a tag may point at. Staff can use any card that is not blocked. */
export async function cardForTag(slug) {
  const r = await q("SELECT id, slug FROM cards WHERE slug = ? AND status <> 'blocked'", [slug]);
  return r[0] || null;
}

/** Reads + validates a tag request body and resolves a card link name to its id. Shared by create and update. */
export async function readTag(req) {
  const { tag, errors } = cleanTag(await body(req, 8 * 1024));
  if (tag.action === "card" && !errors.slug) {
    const c = await cardForTag(tag.target.slug);
    if (!c) errors.slug = "No card with that link name";
    else tag.target = { cardId: c.id };
  }
  return { tag, errors };
}

/* ---------- public ---------- */

export async function getTagByCode(code) {
  const r = await q(
    `SELECT t.*, c.slug AS card_slug FROM tags t JOIN users u ON u.id = t.user_id
     LEFT JOIN cards c ON t.action = 'card' AND c.id = JSON_EXTRACT(t.target, '$.cardId')
     WHERE t.code = ? AND t.status = 'on' AND u.status = 'active'`,
    [code]
  );
  return fromRow(r[0]);
}

export async function recordTap(tagId, visitor) {
  await q("INSERT INTO tag_events (tag_id, visitor) VALUES (?,?)", [tagId, visitor]);
  await q("UPDATE tags SET taps = taps + 1, last_tap_at = UTC_TIMESTAMP() WHERE id = ?", [tagId]);
}

/** upi://pay link for a UPI tag. Opens the payer's UPI app with the details filled in. */
export function upiLink(t) {
  const p = new URLSearchParams({ pa: t.pa, pn: t.pn, cu: "INR" });
  if (t.am) p.set("am", t.am);
  if (t.tn) p.set("tn", t.tn);
  return `upi://pay?${p.toString().replace(/\+/g, "%20")}`;
}

/** Calls the tag's webhook. Host is re-checked against the allowlist and redirects are never followed. */
export async function fireHook(tag) {
  let u;
  try {
    u = new URL(tag.target.url);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" || !hookHosts().includes(u.hostname.toLowerCase())) return false;
  try {
    const r = await fetch(u, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(6000),
      headers: { "content-type": "application/json", "user-agent": "rawone-cards-tag" },
      body: JSON.stringify({ tag: tag.name, code: tag.code, kind: tag.kind, at: new Date().toISOString() }),
    });
    return r.status >= 200 && r.status < 300;
  } catch (e) {
    console.error("tag hook", e.name);
    return false;
  }
}
