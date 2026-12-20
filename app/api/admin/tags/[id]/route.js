import { json, toId } from "../../../../../lib/api";
import { handle } from "../../../../../lib/handler";
import { need } from "../../../../../lib/auth";
import { audit } from "../../../../../lib/users";
import { deleteMyTag, getMyTag, readTag, updateMyTag } from "../../../../../lib/tags";

async function mine(ctx) {
  const { user, res } = await need({ admin: true });
  if (res) return { res };
  const id = toId((await ctx.params).id);
  const tag = id ? await getMyTag(user.id, id) : null;
  if (!tag) return { res: json({ error: "Not found" }, 404) };
  return { user, tag };
}

export const PUT = handle(async (req, ctx) => {
  const { user, tag: old, res } = await mine(ctx);
  if (res) return res;
  const { tag, errors } = await readTag(req);
  if (Object.keys(errors).length) return json({ error: "Check the highlighted fields", errors }, 400);
  await updateMyTag(user.id, old.id, tag);
  await audit(user.id, "tag_update", `tag:${old.id}`, { action: tag.action, status: tag.status });
  return json({ ok: true });
});

export const DELETE = handle(async (req, ctx) => {
  const { user, tag, res } = await mine(ctx);
  if (res) return res;
  await deleteMyTag(user.id, tag.id);
  await audit(user.id, "tag_delete", `tag:${tag.id}`, { name: tag.name });
  return json({ ok: true });
});
