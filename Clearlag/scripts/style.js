// Chat look (same file in every pack, only NAME and TAGS differ).
// Chat: every chat message this pack sends goes through tagged(): `player.sendMessage(tagged(text))`. It gives
// "[!] text" with gray brackets, a yellow "!", white text, §p highlights; red stays
// red. A message that already starts with the "[!]" mark is left as it is.
// Chat is NOT patched on Player.prototype: on BDS the packs share that patch (each pack wraps the one before it), so a
// patched pack tagged other packs' messages with its own name. Each pack now adds only its own tag.
// Titles are bold gold, subtitles white (patched, the same in every pack, so sharing it does no harm). Action bars are
// not touched.
import * as mc from "@minecraft/server";

const { ScreenDisplay } = mc;

const NAME = "Clearlag";
const MARK = "§7[§e!§7]";
const PREFIX = `${MARK}§r `; // "[!] text": no pack name since 2026-12-09 (NAME is kept for reference)
const TAGS = ["Lag", "AntiLag", "Clearlag"]; // old "[Tag]" lead-ins that the prefix replaces
const CODE = /§[0-9a-fg-v]/g;
const TAG_RE = TAGS.length
  ? new RegExp("^((?:§[0-9a-v])*)\\[(?:§[klmnor0-9a-v])*(?:" + TAGS.map((t) => [...t].map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("(?:§[0-9a-v])*")).join("|") + ")(?:§[0-9a-v])*\\](?:§r)?:?")
  : null;

export function tagged(msg) {
  if (typeof msg !== "string") {
    // RawMessage / array: put the prefix in front, leave the content alone
    if (msg && typeof msg === "object") {
      const first = Array.isArray(msg) ? msg[0] : msg.rawtext?.[0];
      if (first && typeof first.text === "string" && first.text.startsWith(MARK)) return msg;
      return { rawtext: [{ text: PREFIX + "§f" }, ...(Array.isArray(msg) ? msg : [msg])] };
    }
    return msg;
  }
  if (!msg || msg.startsWith(MARK)) return msg;
  if (msg.length > 700 || msg.split("\n").length > 6) return msg;
  if (TAG_RE) msg = msg.replace(TAG_RE, (m, lead) => (/§[c4]/.test(lead) ? "§c" : "")).replace(/^((?:§[0-9a-vklmnor])*)\s+/, "$1");
  const lead = msg.match(/^(?:§[klmnor])*(§[0-9a-fg-v])/)?.[1];
  const base = lead === "§c" || lead === "§4" ? "§c" : "§f";
  const body = msg.replace(CODE, (c) => {
    if (c === lead) return base;
    if (c === "§c" || c === "§4") return "§c";
    if (c === "§7" || c === "§8" || c === "§f") return c;
    return "§p";
  });
  return PREFIX + (lead ? "" : base) + body;
}

function styleTitle(t) {
  if (typeof t !== "string") return t;
  const plain = t.replace(CODE, "").replace(/§[klmnor]/g, "");
  if (!plain.trim() || plain.startsWith("!")) return t;
  return "§l§6" + plain;
}

function patch(proto, name, fn) {
  try {
    const orig = proto[name];
    if (typeof orig !== "function") return;
    Object.defineProperty(proto, name, {
      value: function (...args) { return orig.apply(this, fn(args)); },
      writable: true, configurable: true,
    });
  } catch {}
}

patch(ScreenDisplay?.prototype, "setTitle", (a) => {
  a[0] = styleTitle(a[0]);
  try { if (a[1] && typeof a[1].subtitle === "string") a[1] = { ...a[1], subtitle: "§f" + a[1].subtitle.replace(CODE, "") }; } catch {}
  return a;
});
