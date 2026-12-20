import { q } from "./db";
import { randomId } from "./crypto";
import { email, phone, str, url } from "./validate";
import { body } from "./api";

// Tags: one permanent short link (/t/<code>) per physical NFC tag, NFC card or printed QR.
// What the link does is decided here and can be changed any time without rewriting the tag.
export const TAG_KINDS = ["nfc_tag", "nfc_card", "qr"];
export const TAG_ACTIONS = ["link", "contact"];
export const MAX_TAGS = 500;

const parse = (v) => {
  if (v && typeof v === "object") return v;
  try {
    return v ? JSON.parse(v) : {};
  } catch {
    return {};
  }
};

/** Whitelist validation. Returns { tag, errors }. */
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

  if (out.action === "link") {
    const u = url(t.url);
    if (!u) errors.url = "Enter a valid web address";
    else out.target = { url: u };
  }
  if (out.action === "contact") {
    const c = { name: str(t.name, 80), title: str(t.title, 80), company: str(t.company, 80), phone: phone(t.phone), email: email(t.email), website: url(t.website) };
    if (!c.name) errors.cname = "Add a name";
    if (c.phone === null) errors.phone = "Enter a 10-digit mobile number or +country number";
    if (c.email === null) errors.email = "Enter a valid email";
    if (c.website === null) errors.website = "Enter a valid web address";
    if (c.phone === "" && c.email === "") errors.phone = "Add a phone number or an email";
    out.target = c;
  }
  return { tag: out, errors };
}

/** Reads + validates a tag request body. Shared by create and update. */
export async function readTag(req) {
  return cleanTag(await body(req, 8 * 1024));
}

function fromRow(r) {
  if (!r) return null;
  return {
    id: r.id,
    userId: r.user_id,
    code: r.code,
    name: r.name,
    kind: r.kind,
    action: r.action,
    target: parse(r.target),
    status: r.status,
    taps: Number(r.taps || 0),
    taps30: Number(r.taps30 || 0),
    lastTapAt: r.last_tap_at,
    createdAt: r.created_at,
  };
}

/* ---------- owner-scoped (every query filters on user_id) ---------- */

export async function listMyTags(userId) {
  const rows = await q(
    `SELECT t.*,
       (SELECT COUNT(*) FROM tag_events e WHERE e.tag_id = t.id AND e.created_at >= UTC_TIMESTAMP() - INTERVAL 30 DAY) AS taps30
     FROM tags t WHERE t.user_id = ? ORDER BY t.id DESC LIMIT ?`,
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
        JSON.stringify(t.target),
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
  q("UPDATE tags SET name = ?, kind = ?, action = ?, target = ?, status = ? WHERE id = ? AND user_id = ?", [t.name, t.kind, t.action, JSON.stringify(t.target), t.status, id, userId]);

export const deleteMyTag = (userId, id) => q("DELETE FROM tags WHERE id = ? AND user_id = ?", [id, userId]);

/* ---------- public ---------- */

export async function getTagByCode(code) {
  const r = await q("SELECT t.* FROM tags t JOIN users u ON u.id = t.user_id WHERE t.code = ? AND t.status = 'on' AND u.status = 'active'", [code]);
  return fromRow(r[0]);
}

export async function recordTap(tagId, visitor) {
  await q("INSERT INTO tag_events (tag_id, visitor) VALUES (?,?)", [tagId, visitor]);
  await q("UPDATE tags SET taps = taps + 1, last_tap_at = UTC_TIMESTAMP() WHERE id = ?", [tagId]);
}
