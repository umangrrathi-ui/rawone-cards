import { baseUrl, json } from "../../../../lib/api";
import { handle } from "../../../../lib/handler";
import { need } from "../../../../lib/auth";
import { audit } from "../../../../lib/users";
import { countMyTags, createTag, hookHosts, listMyTags, MAX_TAGS, readTag } from "../../../../lib/tags";

// Admin only: your own NFC tags, NFC cards and QR codes.
export const GET = handle(async () => {
  const { user, res } = await need({ admin: true });
  if (res) return res;
  return json({ tags: await listMyTags(user.id), base: baseUrl(), hookHosts: hookHosts() });
});

export const POST = handle(async (req) => {
  const { user, res } = await need({ admin: true });
  if (res) return res;
  const { tag, errors } = await readTag(req);
  if (Object.keys(errors).length) return json({ error: "Check the highlighted fields", errors }, 400);
  if ((await countMyTags(user.id)) >= MAX_TAGS) return json({ error: `You can keep up to ${MAX_TAGS} tags` }, 400);
  const id = await createTag(user.id, tag);
  await audit(user.id, "tag_create", `tag:${id}`, { action: tag.action, kind: tag.kind });
  return json({ ok: true, id }, 201);
});
