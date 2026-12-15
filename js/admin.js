// The admin tools, in the FifTeam Android app for the people the owner made admins (/admin in the FifTeam server):
// ban someone, take a post or a comment down. Nothing here is trusted by the server: it checks the admin list again for
// every single one, and the owner sees each in #admin-log.
import { openSheet, closeSheet, toast, confirmDialog } from "./ui.js";
import { hubAdmin } from "./hub.js";
import { checkBans } from "./ban.js";
export { adminMode } from "./android.js";

const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

/** Ban someone (their phone id, and the name on screen): why (the owner sees it), and whether their posts go too. Then
 * asked three times, so nobody is ever banned by accident: "Are you sure?", "Are you positive?", and the ban confirmed.
 * (Each step's button wakes a moment after it shows, so a quick double tap can't go through two steps at once.) */
export function adminBan(who, name, done) {
  if (!who) { toast("Can't ban them yet: they need to open FifTeam Media once more."); return; }
  openSheet((panel) => {
    let reason = "", purgeAll = false;
    const step = (title, text, yes, cls, next) => {
      panel.replaceChildren(h("h3", "", title), h("p", "muted", text));
      const err = h("p", "set-err"), go = h("button", "btn block " + cls, yes), no = h("button", "btn block adm-cancel", "Cancel");
      go.disabled = true; setTimeout(() => { go.disabled = false; }, 700);
      no.onclick = () => closeSheet();
      go.onclick = () => next(go, err);
      panel.append(err, go, no);
    };
    // 1. why, and their posts
    panel.append(h("h3", "", `Ban ${name}?`));
    panel.append(h("p", "muted", "They can't open FifTeam Media until the owner lifts the ban. The owner sees this in the admin log."));
    const why = h("input", "input"); why.placeholder = "Why (the owner sees this)"; why.maxLength = 200; why.setAttribute("aria-label", "Why");
    const row = h("label", "adm-purge"), purge = h("input"); purge.type = "checkbox";
    row.append(purge, h("span", "", "Also remove all their posts and comments"));
    const first = h("button", "btn danger block", `Ban ${name}`);
    first.onclick = () => {
      reason = why.value.trim(); purgeAll = purge.checked;
      // 2. are you sure
      step("Are you sure?", `You're about to ban ${name} from FifTeam Media${purgeAll ? ", and remove all their posts and comments" : ""}.`, "Yes, I'm sure", "danger", () => {
        // 3. are you positive
        step("Are you positive?", `${name} won't be able to use the app at all. Only the owner can undo this.`, "Yes, I'm positive", "danger", () => {
          // 4. the ban itself
          step(`Confirm: ban ${name}`, reason ? `Reason: ${reason}` : "No reason given.", "Confirm ban", "danger", async (go, err) => {
            go.disabled = true; go.textContent = "Banning…"; err.textContent = "";
            try {
              await hubAdmin("ban", { who, name, reason, purge: purgeAll });
              closeSheet(); toast(`Banned ${name}`, 2200);
              checkBans().catch(() => {});
              if (done) done();
            } catch (e) { err.textContent = e.message; go.disabled = false; go.textContent = "Confirm ban"; }
          });
        });
      });
    };
    panel.append(why, row, first);
  });
}

/** Take a post down for everyone (asked first). */
export async function adminDeletePost(id, name) {
  if (!(await confirmDialog(`Take down ${name}'s post?`, { text: "It's removed for everyone.", ok: "Take down", danger: true }))) return false;
  try { await hubAdmin("delete-post", { id }); toast("Post taken down", 1800); return true; }
  catch (e) { toast(e.message, 3000); return false; }
}

/** Take a comment (and the replies to it) down for everyone (asked first). */
export async function adminDeleteComment(postId, commentId, name) {
  if (!(await confirmDialog(`Take down ${name}'s comment?`, { text: "It's removed for everyone, with any replies to it.", ok: "Take down", danger: true }))) return false;
  try { await hubAdmin("delete-comment", { id: `${postId}:${commentId}` }); toast("Comment taken down", 1800); return true; }
  catch (e) { toast(e.message, 3000); return false; }
}

// ---------------------------------------------------------------------------------------------------- the Overview
// For admins, in Settings: every account, newest first, as the owner's /accounts in the FifTeam server shows them
// (email, username, device, app version, joined, online or last seen, email confirmed, banned), as a feed to scroll.
const ago = (t) => {
  if (!t) return "";
  const s = Math.max(0, (Date.now() - t) / 1000);
  return s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : s < 30 * 86400 ? `${Math.floor(s / 86400)} d ago` : new Date(t).toLocaleDateString();
};
export function openOverview() {
  openSheet((panel) => {
    panel.classList.add("adm-ov");
    const head = h("div", "adm-ov-head"), sum = h("p", "muted adm-ov-sum", "Loading the accounts…"), again = h("button", "btn small", "Refresh");
    head.append(h("h3", "", "Overview"), again);
    const feed = h("div", "adm-ov-feed");
    panel.append(head, sum, feed);
    const load = async () => {
      again.disabled = true; sum.textContent = "Loading the accounts…";
      try {
        const r = await hubAdmin("overview");
        const list = Array.isArray(r.accounts) ? r.accounts : [];
        sum.textContent = `${r.total || list.length} account${(r.total || list.length) === 1 ? "" : "s"} · ${r.online || 0} online now${(r.total || 0) > list.length ? ` · the newest ${list.length} shown` : ""}`;
        feed.replaceChildren(...list.map(card));
        if (!list.length) feed.append(h("p", "muted", "No accounts yet."));
      } catch (e) { sum.textContent = e.message; }
      again.disabled = false;
    };
    const card = (a) => {
      const c = h("div", "adm-card" + (a.banned ? " banned" : ""));
      const top = h("div", "adm-card-top");
      top.append(h("b", "", a.name || "(no username yet)"));
      const tags = h("span", "adm-card-tags");
      if (a.online) tags.append(h("span", "adm-tag on", "Online"));
      if (!a.confirmed) tags.append(h("span", "adm-tag", "Email not confirmed"));
      if (a.banned) tags.append(h("span", "adm-tag bad", "Banned"));
      top.append(tags);
      c.append(top, h("div", "adm-card-mail", a.email));
      const bits = [a.device || (a.phone ? "device not seen yet" : "hasn't signed in on a phone yet"), a.v ? `v${a.v}` : "", a.joined ? `joined ${ago(a.joined)}` : "", a.online ? "" : a.seen ? `seen ${ago(a.seen)}` : "not seen yet"].filter(Boolean);
      c.append(h("div", "muted adm-card-info", bits.join(" · ")));
      if (a.phone) {
        const foot = h("div", "adm-card-foot");
        foot.append(h("code", "", a.phone));
        if (!a.banned) { const b = h("button", "btn small danger", "Ban"); b.onclick = () => adminBan(a.phone, a.name || a.email, () => setTimeout(load, 800)); foot.append(b); }
        c.append(foot);
      }
      return c;
    };
    again.onclick = load;
    load();
  });
}
