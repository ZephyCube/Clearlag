// Redstone clock and hopper chain detector (modules "clocks" and "clock_idle_off" in /zc:modules Clearlag).
// Bedrock scripts get no event when redstone changes, so this samples instead:
//  - every 2 s, the redstone parts and hoppers around one online player (24 blocks, y +-12) are added to a watch list
//    (at most WATCH_MAX blocks; the ones not seen again for a minute are dropped);
//  - every 3 ticks each watched block is read: its type and redstone power (hoppers: how many items they hold);
//  - a block whose reading changed at least FAST_CHANGES times in the last 10 s is "fast". Fast blocks are grouped per
//    chunk: a chunk with fast redstone parts is a clock, a chunk with fast hoppers is a hopper chain.
// /zc:lag list shows the worst spots under the entity hotspots. Players with the zc:lag_alert tag are told once per
// spot (at most every 10 minutes).
// With clock_idle_off on, a clock that keeps running while no player is within IDLE_RANGE blocks for IDLE_MS is turned
// off: its fastest repeater, comparator, torch, observer or dust is taken out (no drop) and remembered in the world property wl:paused_clocks. As soon as a
// player comes within IDLE_RANGE again the part is put back exactly as it was, so the clock runs again. Nothing is
// lost or broken. Hoppers are never touched.
import { world, system, BlockVolume, BlockPermutation } from "@minecraft/server";

const PARTS = ["minecraft:observer", "minecraft:powered_repeater", "minecraft:unpowered_repeater", "minecraft:powered_comparator",
    "minecraft:unpowered_comparator", "minecraft:redstone_torch", "minecraft:unlit_redstone_torch", "minecraft:redstone_wire",
    "minecraft:piston", "minecraft:sticky_piston", "minecraft:dropper", "minecraft:dispenser", "minecraft:redstone_lamp", "minecraft:lit_redstone_lamp"];
const HOPPER = "minecraft:hopper";
// Only these are ever taken out to pause a clock. Droppers and dispensers hold items (they would be deleted), and
// pistons and lamps can take what is attached to them with them.
const PAUSABLE = new Set(["minecraft:observer", "minecraft:powered_repeater", "minecraft:unpowered_repeater", "minecraft:powered_comparator",
    "minecraft:unpowered_comparator", "minecraft:redstone_torch", "minecraft:unlit_redstone_torch", "minecraft:redstone_wire"]);
const SCAN_R = 24, SCAN_Y = 12;
const WATCH_MAX = 400;
const SAMPLE_TICKS = 3;          // not a divisor of the usual 2- and 4-tick clock periods, so they are not missed
const WINDOW_MS = 10000;
const FAST_CHANGES = 12;         // changes in WINDOW_MS (a sample every 3 ticks gives at most ~66)
const CLOCK_MIN_PARTS = 2;       // fast redstone parts in one chunk to call it a clock
const HOPPER_MIN = 4;            // fast hoppers in one chunk to call it a hopper chain
const ALERT_EVERY_MS = 10 * 60 * 1000;
const IDLE_RANGE = 48;           // blocks (x/z) around a clock with no player in it = nobody is using it
const IDLE_MS = 30 * 1000;
const PAUSED_KEY = "wl:paused_clocks"; // [{ d, x, y, z, id, st }]
const NORMAL = (id) => id.replace("unpowered_", "").replace("powered_", "").replace("unlit_", "").replace("lit_", "");

const watch = new Map(); // "dim|x|y|z" -> { dim, loc, type, last, changes: [ms], seen: ms }
const spots = new Map(); // "dim|cx|cz" -> { dim, cx, cz, kind, parts, hoppers, fastest, since, alerted }

const readOf = (b) => {
    if (b.typeId === HOPPER) {
        try {
            const c = b.getComponent("minecraft:inventory")?.container;
            let n = 0;
            for (let i = 0; i < (c?.size ?? 0); i++) n += c.getItem(i)?.amount ?? 0;
            return `h${n}`;
        } catch { return "h?"; }
    }
    let p = 0;
    try { p = b.getRedstonePower() ?? 0; } catch { }
    return `${NORMAL(b.typeId)}|${b.typeId}|${p}`;
};

export function clockSpots() {
    return [...spots.values()].filter((s) => s.kind).sort((a, b) => b.parts + b.hoppers - (a.parts + a.hoppers));
}
export function clockLines(max = 5) {
    return clockSpots().slice(0, max).map((s, i) => `§c${i + 1}. §f${s.dim.replace("minecraft:", "")} ${s.cx * 16}..${s.cx * 16 + 15}, ${s.cz * 16}..${s.cz * 16 + 15} §7${s.kind === "hopper" ? `hopper chain (${s.hoppers} busy hoppers)` : `redstone clock (${s.parts} fast parts${s.hoppers ? `, ${s.hoppers} busy hoppers` : ""})`}${s.fastest ? `, fastest at ${s.fastest.loc.x} ${s.fastest.loc.y} ${s.fastest.loc.z}` : ""}`);
}

function readPaused() { try { const v = JSON.parse(world.getDynamicProperty(PAUSED_KEY) ?? "[]"); return Array.isArray(v) ? v : []; } catch { return []; } }
function writePaused(v) { try { world.setDynamicProperty(PAUSED_KEY, v.length ? JSON.stringify(v) : undefined); return true; } catch { return false; } }
function playerNear(dimId, x, z) {
    for (const p of world.getAllPlayers()) {
        try { if (p.dimension.id === dimId && Math.abs(p.location.x - x) <= IDLE_RANGE && Math.abs(p.location.z - z) <= IDLE_RANGE) return true; } catch { }
    }
    return false;
}
export function pausedCount() { return readPaused().length; }

export function startClockDetector(isOn, alarm) {
    let turn = 0;
    // put paused parts back once a player is near again (also when the module is turned off: nothing stays off)
    system.runInterval(() => {
        const list = readPaused();
        if (!list.length) return;
        const off = !isOn("clocks") || !isOn("clock_idle_off");
        const keep = [];
        for (const c of list) {
            if (!off && !playerNear(c.d, c.x, c.z)) { keep.push(c); continue; }
            try {
                const dim = world.getDimension(c.d), b = dim.getBlock({ x: c.x, y: c.y, z: c.z });
                if (!b) { keep.push(c); continue; } // not loaded yet
                if (b.isAir) b.setPermutation(BlockPermutation.resolve(c.id, c.st ?? {}));
                alarm(`§a Redstone clock at §f${c.d.replace("minecraft:", "")} ${c.x} ${c.y} ${c.z}§a is back on.`, `Redstone clock at ${c.d} ${c.x} ${c.y} ${c.z} back on`);
            } catch { keep.push(c); }
        }
        if (keep.length !== list.length) writePaused(keep);
    }, 40);
    // 1. find blocks to watch around one player at a time
    system.runInterval(() => {
        if (!isOn("clocks")) { watch.clear(); spots.clear(); return; }
        const ps = world.getAllPlayers();
        if (!ps.length) return;
        const p = ps[turn++ % ps.length];
        const now = Date.now();
        try {
            const d = p.dimension, l = p.location;
            const lo = Math.max(d.heightRange.min, Math.floor(l.y) - SCAN_Y), hi = Math.min(d.heightRange.max - 1, Math.floor(l.y) + SCAN_Y);
            if (lo > hi) return;
            const vol = new BlockVolume({ x: Math.floor(l.x) - SCAN_R, y: lo, z: Math.floor(l.z) - SCAN_R }, { x: Math.floor(l.x) + SCAN_R, y: hi, z: Math.floor(l.z) + SCAN_R });
            const found = d.getBlocks(vol, { includeTypes: [...PARTS, HOPPER] });
            for (const loc of found.getBlockLocationIterator()) {
                const k = `${d.id}|${loc.x}|${loc.y}|${loc.z}`;
                const w = watch.get(k);
                if (w) { w.seen = now; continue; }
                if (watch.size >= WATCH_MAX) break;
                watch.set(k, { dim: d, loc: { x: loc.x, y: loc.y, z: loc.z }, type: "", last: undefined, changes: [], seen: now });
            }
        } catch { }
        // forget blocks no scan has seen for a minute, unless they are still fast (a clock nobody is near any more)
        for (const [k, w] of watch) if (now - w.seen > 60000 && w.changes.length < FAST_CHANGES) watch.delete(k);
    }, 40);

    // 2. sample the watched blocks
    system.runInterval(() => {
        if (!isOn("clocks") || watch.size === 0) return;
        const now = Date.now();
        for (const [k, w] of watch) {
            let b;
            try { b = w.dim.getBlock(w.loc); } catch { }
            if (!b) continue; // unloaded
            if (b.typeId !== HOPPER && !PARTS.includes(b.typeId)) { watch.delete(k); continue; }
            const r = readOf(b);
            w.type = b.typeId;
            if (w.last !== undefined && r !== w.last) w.changes.push(now);
            w.last = r;
            while (w.changes.length && now - w.changes[0] > WINDOW_MS) w.changes.shift();
        }
    }, SAMPLE_TICKS);

    // 3. group fast blocks per chunk, alert, and turn off clocks nobody is near (clock_idle_off)
    system.runInterval(() => {
        if (!isOn("clocks")) return;
        const now = Date.now();
        const seen = new Set();
        for (const w of watch.values()) {
            if (w.changes.length < FAST_CHANGES) continue;
            const cx = Math.floor(w.loc.x / 16), cz = Math.floor(w.loc.z / 16), k = `${w.dim.id}|${cx}|${cz}`;
            let s = spots.get(k);
            if (!s) spots.set(k, s = { dim: w.dim.id, cx, cz, kind: undefined, parts: 0, hoppers: 0, fastest: undefined, since: now, alerted: 0 });
            if (!seen.has(k)) { seen.add(k); s.parts = 0; s.hoppers = 0; s.fastest = undefined; s.pause = undefined; }
            if (w.type === HOPPER) s.hoppers++;
            else {
                s.parts++;
                if (!s.fastest || w.changes.length > s.fastest.changes.length) s.fastest = w;
                if (PAUSABLE.has(w.type) && (!s.pause || w.changes.length > s.pause.changes.length)) s.pause = w;
            }
        }
        for (const [k, s] of spots) {
            if (!seen.has(k)) { spots.delete(k); continue; }
            s.kind = s.parts >= CLOCK_MIN_PARTS ? "clock" : s.hoppers >= HOPPER_MIN ? "hopper" : undefined;
            if (!s.kind) { s.since = now; continue; }
            const where = `${s.dim.replace("minecraft:", "")} ${s.cx * 16 + 8} ${s.cz * 16 + 8}`;
            if (now - s.alerted > ALERT_EVERY_MS) {
                s.alerted = now;
                alarm(`§c ${s.kind === "hopper" ? `Hopper chain: ${s.hoppers} busy hoppers` : `Redstone clock: ${s.parts} fast parts`} near §f${where}§c. §8/zc:lag list`,
                    `${s.kind === "hopper" ? "Hopper chain" : "Redstone clock"} near ${where} (${s.parts} parts, ${s.hoppers} hoppers)`);
            }
            // a clock nobody is near: turn it off after IDLE_MS by taking out its fastest part (put back later)
            if (s.kind !== "clock" || !isOn("clock_idle_off") || !s.pause) { s.idleSince = 0; continue; }
            if (playerNear(s.dim, s.cx * 16 + 8, s.cz * 16 + 8)) { s.idleSince = 0; continue; }
            if (!s.idleSince) { s.idleSince = now; continue; }
            if (now - s.idleSince < IDLE_MS) continue;
            const f = s.pause;
            try {
                const b = f.dim.getBlock(f.loc);
                if (b && PAUSABLE.has(b.typeId)) {
                    const entry = { d: f.dim.id, x: f.loc.x, y: f.loc.y, z: f.loc.z, id: b.typeId, st: b.permutation.getAllStates() };
                    const list = readPaused(); list.push(entry);
                    if (!writePaused(list)) continue; // cannot be remembered: leave it in place
                    b.setType("minecraft:air");
                    alarm(`§e Turned off a redstone clock nobody was near at §f${f.dim.id.replace("minecraft:", "")} ${f.loc.x} ${f.loc.y} ${f.loc.z}§e (back on when a player comes near).`,
                        `Paused redstone clock at ${f.dim.id} ${f.loc.x} ${f.loc.y} ${f.loc.z} (${b.typeId})`);
                }
            } catch { }
            watch.delete(`${f.dim.id}|${f.loc.x}|${f.loc.y}|${f.loc.z}`);
            s.idleSince = 0;
        }
    }, 40);
}
