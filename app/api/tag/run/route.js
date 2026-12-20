import { body, isBot, json, tooMany } from "../../../../lib/api";
import { handle } from "../../../../lib/handler";
import { hit } from "../../../../lib/limiter";
import { fireHook, getTagByCode } from "../../../../lib/tags";

// Fires an automation tag's webhook. Called by the /tag/<code> page after a real tap.
export const POST = handle(async (req) => {
  if (isBot(req)) return json({ error: "Not allowed" }, 403);
  const b = await body(req, 1024);
  const code = String(b.code || "");
  if (!/^[a-z0-9]{8}$/.test(code)) return json({ error: "Not found" }, 404);
  const tag = await getTagByCode(code);
  if (!tag || tag.action !== "hook") return json({ error: "Not found" }, 404);
  // one run every 3 seconds per tag, so a double tap or a refresh can't fire it twice
  if (!(await hit(`tag:hook:${tag.id}`, 1, 3))) return tooMany();
  if (!(await fireHook(tag))) return json({ error: "The automation didn't answer" }, 502);
  return json({ ok: true });
});
