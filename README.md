<p align="center"><img src="logo.png" alt="ZephyCube" width="160"></p>

# Clearlag v1.13.3

Finds laggy chunks, caps mobs per chunk, clears mobs and items on low TPS and removes over-long redstone lines. TPS is measured from real time.

> [!NOTE]
> This add-on is built for, and tuned specifically for, [WhitemaneSMP](https://whitemane.fun/). Every feature is a separate module: run `/zc:lagmodules` to open a menu where you can turn off anything you do not need (or use `/zc:lagmodules <module> off`).

Chat messages from this add-on read `[!] Message` (no add-on name in front, since 1.13.0).

## Install

Download `Clearlag-v1.13.3-BP.mcaddon` (behavior pack; this add-on has no resource pack) or `Clearlag-v1.13.3.mcpack` from the Releases page and open it. Or install by hand: copy the `Clearlag` folder into your world's `behavior_packs` folder and add its `uuid` and `version` (from `manifest.json`) to the world's `world_behavior_packs.json`. Needs Minecraft 1.26.70 or newer (since 1.11.0), `@minecraft/server` 2.8.0 and `@minecraft/server-ui` 2.4.0.

## Features (modules)
`/zc:lagmodules` opens a menu of categories (Alerts, Clearing, Redstone); pick one to get an On and an Off button side by side for each switch, applied as soon as you tap (from the console it lists them); `/zc:lagmodules <module> on|off` also works. Saved in the world. Its permission tags show up in the Essentials `/zc:perms` menu and its menu in `/zc:modules` (when Essentials is installed). **With Essentials installed, `/zc:lagmodules` is switched off** (it answers with a pointer): use `/zc:modules Clearlag` for the menu and `/zc:modules Clearlag <module> on|off` instead.

| Module | Default | What it does |
| --- | --- | --- |
| Low-TPS alerts (`alerts`) | on | When TPS stays under 16, players with the alert tag get the TPS, entity breakdown and top 3 chunks (at most every 5 min) |
| Mob cap per chunk (`mobcap`) | on | Every 5 s, removes (no drops) same-type mobs above a cap inside a 9-block radius. Caps: piglins 20, brutes 10, hoglins/zoglins 12, zombie/Frostbite/skeleton 40, creeper/spider 30, enderman 20, witch 15, blaze/magma cube/slime 25, cow/pig/sheep 40, chicken 50, rabbit/goat/horse/mooshroom 30 |
| Anti-redstone (long lines) (`antiredstone`) | on | Every 5 s, removes redstone lines longer than 30 blocks (dust, repeaters, comparators, torches) within 16 blocks of each player (y +-8), plus 3 random far chunks. Sends the player a message with the location. Merged from Utility Anti Redstone by FEBERNAISYSTUDIOS, slimmed down |
| Clock and hopper chain detector (`clocks`) | on | Samples the redstone parts (observers, repeaters, comparators, torches, dust, pistons, droppers, dispensers, lamps) and hoppers within 24 blocks of players (one player every 2 s, up to 400 blocks watched). A part that changes 12+ times in 10 s is fast: 2+ fast parts in a chunk is a redstone clock, 4+ busy hoppers is a hopper chain. Shown in `/zc:lag list` and sent to `zc:lag_alert` players (once per spot per 10 min) |
| Turn off clocks nobody is near (`clock_idle_off`) | on | With the detector on: a redstone clock with no player within 48 blocks for 30 s is turned off by taking out its fastest observer, repeater, comparator, torch or dust (nothing drops; droppers and dispensers are never taken out), and the part is put back exactly as it was as soon as a player comes within 48 blocks (or the module is turned off). Saved in `wl:paused_clocks`, so it survives a restart. Hoppers are never touched |
| Automatic clear on low TPS (`autoclear`) | on | Automatic clear: average TPS under 15 for 10 s and 400+ entities starts a 60 s chat countdown, then removes mobs and ground items (farm animals keep 20 per chunk). Cancels if TPS goes back above 17. 5 min cooldown |

Never cleared: players, boats and minecarts of every kind, thrown tridents, villagers, zombie villagers, wandering traders, golems, armor stands, bosses, ender crystals, bees, allays, leashes, paintings, item frames, NPCs, happy ghasts, nautiluses, armadillos. Mobs tagged `zc:keep`, named, tamed, saddled, with a chest, leashed or ridden are never removed by the mob cap.

Tip (Bedrock 26.70): the dedicated server can now print its own performance warnings to the console, with a tick-time threshold and a cooldown you set in its config. They do not overlap with Clearlag: the server says *that* a tick was slow, Clearlag says *what* is loaded (entity breakdown, hotspots with `/zc:lag list`) and can clear it. Scripts cannot read those server warnings, so the two run side by side.

## Commands
| Command | Who | Use |
| --- | --- | --- |
| `/zc:lag` | operators | Show TPS now, average and minimum |
| `/zc:lag list` | operators | Scan chunks by entity load (top 10), plus the redstone clocks and hopper chains found (module `clocks`) |
| `/zc:lag tp <n>` | operators | Teleport to hotspot n of the last list |
| `/zc:lag clear` | operators | Start the clear countdown now (works with `autoclear` off; not cancelled when TPS recovers, only by `/zc:lag cancel`) |
| `/zc:lag cancel` | operators | Cancel a running countdown (starts the 5 min cooldown) |
| `/zc:lagmodules [module] [on\|off]` | operators | Open the modules menu (categories, then switches), or turn one module on or off (off while Essentials is installed: use `/zc:modules Clearlag`) |

## Tags
| Tag | On | Effect |
| --- | --- | --- |
| `zc:lag_alert` | player | Receives low-TPS and mob-cap alerts (also in the AdminTools bitmask `zc:p.<hex>`, bit 10) |
| `zc:keep` | mob | Never removed by the mob cap |

## Staff log
Staff actions (`/zc:lag clear`, `cancel` and `tp`, and module switches) are sent to Essentials as the `zc:audit` script event, so they show up as STAFF lines in its logs viewer and, with its `console` module on, in the server console and ContentLog file. Without Essentials the pack writes the same line to the server console itself (`[Clearlag] STAFF <who> ...`).

## Storage
World property `wl:modules`.

## License

MIT, see `LICENSE`.
