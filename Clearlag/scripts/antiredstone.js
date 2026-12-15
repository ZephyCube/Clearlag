// Anti-redstone module: removes redstone lines longer than MAX_CHAIN blocks (redstone dust and torches), a common cause
// of redstone lag machines. A line that has a repeater or comparator anywhere in it is left alone (counted, never removed).
// Based on "Utility Anti Redstone" by FEBERNAISYSTUDIOS. Slimmed down: the original scanned a 33x17x33 cube around every
// player in all dimensions every 2 seconds (and filled the world with air on an empty server). This version checks only each
// player's own dimension, every 5 seconds, time-sliced with runJob, and does nothing while nobody is online.
import { world, system, BlockPermutation } from "@minecraft/server";
import { tagged } from "./style.js";

const MAX_CHAIN = 30;       // longest allowed connected redstone line
const NEAR_RANGE = 16;      // blocks around each player (x/z); y is +-8
const FAR_RANGE_CHUNKS = 32;
const CHECK_INTERVAL = 100; // ticks (5 s)

const SCAN_LIMIT = 256;     // a line is followed this far looking for a repeater/comparator
// Bedrock block ids (wall torches are redstone_torch with a facing state; repeater/comparator items place these blocks)
const DIODES = new Set([
    "minecraft:powered_repeater", "minecraft:unpowered_repeater",
    "minecraft:powered_comparator", "minecraft:unpowered_comparator",
]);
const REDSTONE = new Set([
    "minecraft:redstone_wire", "minecraft:redstone_torch", "minecraft:unlit_redstone_torch", ...DIODES,
]);
const isRedstone = (b) => !!b && REDSTONE.has(b.typeId);
const key = (l) => `${l.x},${l.y},${l.z}`;
const DIRS = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0], [0, -1, 0]];

/** Follows the connected line. Returns { count, diode, blocks }: diode is true when a repeater or comparator is in it. */
function scanLine(start, dim) {
    const seen = new Set();
    const queue = [start];
    let count = 0, diode = false;
    for (let i = 0; i < queue.length; i++) {
        const b = queue[i];
        const k = key(b.location);
        if (seen.has(k)) continue;
        seen.add(k);
        if (!isRedstone(b)) continue;
        if (DIODES.has(b.typeId)) { diode = true; break; }
        if (++count > SCAN_LIMIT) break;
        for (const d of DIRS) {
            try {
                const n = dim.getBlock({ x: b.location.x + d[0], y: b.location.y + d[1], z: b.location.z + d[2] });
                if (n && isRedstone(n) && !seen.has(key(n.location))) queue.push(n);
            } catch { }
        }
    }
    return { count, diode, blocks: seen };
}

function* checkNearPlayer(player, dim) {
    const pos = player.location;
    let n = 0, removed = 0, first = null;
    const safe = new Set();   // blocks of lines already found to hold a repeater/comparator this sweep
    const doomed = new Map(); // block -> { left } for lines already found too long, so they are not scanned again per block
    for (let x = -NEAR_RANGE; x <= NEAR_RANGE; x++) {
        for (let y = -8; y <= 8; y++) {
            for (let z = -NEAR_RANGE; z <= NEAR_RANGE; z++) {
                if (++n % 400 === 0) { yield; if (!player.isValid) return; }
                let block;
                try { block = dim.getBlock({ x: Math.floor(pos.x + x), y: Math.floor(pos.y + y), z: Math.floor(pos.z + z) }); } catch { continue; }
                if (!isRedstone(block) || safe.has(key(block.location))) continue;
                let line = doomed.get(key(block.location));
                if (!line) {
                    const scan = scanLine(block, dim);
                    if (scan.diode) { for (const k of scan.blocks) safe.add(k); continue; }
                    if (scan.count <= MAX_CHAIN) continue;
                    line = { left: scan.count };
                    for (const k of scan.blocks) doomed.set(k, line);
                }
                if (line.left > MAX_CHAIN) {
                    const loc = block.location;
                    try { block.setPermutation(BlockPermutation.resolve("minecraft:air")); } catch { continue; }
                    line.left--; removed++; if (!first) first = key(loc);
                }
            }
        }
    }
    // one message per sweep (a long line is removed block by block, which used to send one message per block)
    if (removed && player.isValid) {
        try { player.sendMessage(tagged(`§cRedstone line too long (over ${MAX_CHAIN}) at ${first}: removed ${removed} block${removed === 1 ? "" : "s"}.`)); } catch { }
    }
}

function checkFarChunks(dim, players) {
    const near = new Set(players.map((p) => `${Math.floor(p.location.x / 16)},${Math.floor(p.location.z / 16)}`));
    for (let i = 0; i < 3; i++) {
        const cx = Math.floor(Math.random() * FAR_RANGE_CHUNKS * 2) - FAR_RANGE_CHUNKS;
        const cz = Math.floor(Math.random() * FAR_RANGE_CHUNKS * 2) - FAR_RANGE_CHUNKS;
        if (near.has(`${cx},${cz}`)) continue;
        let block;
        try { block = dim.getBlock({ x: cx * 16, y: 64, z: cz * 16 }); } catch { continue; }
        if (!isRedstone(block)) continue;
        const line = scanLine(block, dim);
        if (!line.diode && line.count > MAX_CHAIN) {
            try { block.setPermutation(BlockPermutation.resolve("minecraft:air")); } catch { }
        }
    }
}

let running = false;

/** isOn(): module toggle. There is no bypass: every player's surroundings are checked. */
export function startAntiRedstone(isOn) {
    function* sweep() {
        try {
            const dims = new Map();
            for (const p of world.getAllPlayers()) {
                if (!p.isValid) continue;
                if (!dims.has(p.dimension.id)) dims.set(p.dimension.id, { dim: p.dimension, players: [] });
                dims.get(p.dimension.id).players.push(p);
                yield* checkNearPlayer(p, p.dimension);
            }
            for (const { dim, players } of dims.values()) checkFarChunks(dim, players);
        } catch { }
        running = false;
    }
    system.runInterval(() => {
        if (running || !isOn()) return;
        if (world.getAllPlayers().length === 0) return;
        running = true;
        system.runJob(sweep());
    }, CHECK_INTERVAL);
}
