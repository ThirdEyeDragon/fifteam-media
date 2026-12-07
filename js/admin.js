// The admin tools, in the FifTeam Android app for the people the owner made admins (/admin in the FifTeam server):
// ban someone, take a post or a comment down. Nothing here is trusted by the server: it checks the admin list again for
// every single one, and the owner sees each in #admin-log.
import { openSheet, closeSheet, toast } from "./ui.js";
import { hubAdmin } from "./hub.js";
import { checkBans } from "./ban.js";
export { adminMode } from "./android.js";

const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

/** Ban someone (their phone id, and the name on screen): why (the owner sees it), and whether their posts go too. */
export function adminBan(who, name, done) {
  if (!who) { toast("Can't ban them yet: they need to open FifTeam Media once more."); return; }
  openSheet((panel) => {
    panel.append(h("h3", "", `Ban ${name}?`));
    panel.append(h("p", "muted", "They can't open FifTeam Media until the owner lifts the ban. The owner sees this in the admin log."));
    const why = h("input", "input"); why.placeholder = "Why (the owner sees this)"; why.maxLength = 200; why.setAttribute("aria-label", "Why");
    const row = h("label", "adm-purge"), purge = h("input"); purge.type = "checkbox";
    row.append(purge, h("span", "", "Also remove all their posts and comments"));
    const err = h("p", "set-err"), go = h("button", "btn danger block", `Ban ${name}`);
    go.onclick = async () => {
      go.disabled = true; go.textContent = "Banning…"; err.textContent = "";
      try {
        await hubAdmin("ban", { who, name, reason: why.value.trim(), purge: purge.checked });
        closeSheet(); toast(`Banned ${name}`, 2200);
        checkBans().catch(() => {});
        if (done) done();
      } catch (e) { err.textContent = e.message; go.disabled = false; go.textContent = `Ban ${name}`; }
    };
    panel.append(why, row, err, go);
  });
}

/** Take a post down for everyone (asked first). */
export async function adminDeletePost(id, name) {
  if (!confirm(`Take down ${name}'s post for everyone?`)) return false;
  try { await hubAdmin("delete-post", { id }); toast("Post taken down", 1800); return true; }
  catch (e) { toast(e.message, 3000); return false; }
}

/** Take a comment (and the replies to it) down for everyone (asked first). */
export async function adminDeleteComment(postId, commentId, name) {
  if (!confirm(`Take down ${name}'s comment for everyone?`)) return false;
  try { await hubAdmin("delete-comment", { id: `${postId}:${commentId}` }); toast("Comment taken down", 1800); return true; }
  catch (e) { toast(e.message, 3000); return false; }
}
