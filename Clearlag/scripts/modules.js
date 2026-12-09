// Shared "modules" helper (same file in every pack): every feature of a pack can be turned on or off
// at runtime, no restart needed. The choice is saved in the world.
//   /<command>                  run by a player: opens the modules menu. Page 1 lists the categories (with how many of
//                               their modules are on), picking one opens page 2 with one switch per module of that
//                               category. Saving or closing page 2 goes back to page 1.
//                               With @minecraft/server-ui 2.4.0 or newer (Bedrock 26.70) page 2 shows an On and an Off
//                               button side by side for each module instead, and a tap applies at once (no Save).
//                               Older server-ui versions keep the toggles, so this file works in every pack.
//                               run from the console: lists the modules and their state
//   /<command> <module> on|off  turns one module on or off
// Operators only. <command> may be an array of names (the first is the main one, the rest are aliases); old names can
// also be passed as the last argument. An empty array registers no command (Essentials: its menu is in /zc:modules).
// When a pack with the central /zc:modules command is installed (registry.js hubPresent()), this pack's own command
// refuses and points to /zc:modules <title> instead; /zc:modules <title> [<module> on|off] reaches the same switches.
//   defineModules(ns, command, title, defs, extras = [], aliases = [])
// defs: { key, name?, label, category?, defaultOff? }. A module with defaultOff: true starts off until it is turned on
// (saved as "+key"). A module with a name is shown by that name in the menu (the key is what the command uses).
// category groups modules on page 1 (modules without one go under "General"); categories are listed in the order they
// first appear. extras are switches that are not a whole module: { label, tooltip, category?, get: () => bool,
// set: (bool) => void }.
// The command is also announced to the other packs (registry.js), so /zc:modules in Essentials can list it.
import { world, system, CommandPermissionLevel, CustomCommandStatus, CustomCommandParamType } from "@minecraft/server";
import * as ui from "@minecraft/server-ui";
const { ActionFormData, ModalFormData, FormCancelationReason } = ui;
import { announceModules, audit, hubPresent } from "./registry.js";
import { tagged } from "./style.js";

// Shows a form, waiting while the player still has the chat or another screen open.
export async function showForm(player, form) {
    for (let i = 0; i < 30; i++) {
        if (!player.isValid) return undefined;
        const r = await form.show(player);
        if (!r.canceled || r.cancelationReason !== FormCancelationReason.UserBusy) return r;
        await new Promise((res) => system.runTimeout(res, 10));
    }
    return undefined;
}

export function defineModules(ns, commands, title, defs, extras = [], aliases = []) {
    const names = [...(Array.isArray(commands) ? commands : [commands]), ...aliases];
    const command = names[0];
    const KEY = `${ns}:modules`;
    const defaultOff = new Set(defs.filter((d) => d.defaultOff).map((d) => d.key));
    const off = new Set(defaultOff);
    const known = new Set(defs.map((d) => d.key));
    system.run(() => {
        try {
            const s = world.getDynamicProperty(KEY);
            if (typeof s === "string") for (const k of JSON.parse(s)) {
                if (known.has(k)) off.add(k);
                else if (k.startsWith("+") && known.has(k.slice(1))) off.delete(k.slice(1));
            }
        } catch { }
    });
    const save = () => {
        const v = [...[...off].filter((k) => !defaultOff.has(k)), ...[...defaultOff].filter((k) => !off.has(k)).map((k) => "+" + k)];
        // a tick later: a command callback may not write world properties
        system.run(() => { try { world.setDynamicProperty(KEY, JSON.stringify(v)); } catch { } });
    };
    const list = () => defs.map((d) => `§7- §f${d.key} ${off.has(d.key) ? "§coff" : "§aon"}§7: ${d.name ? d.name + ", " : ""}${d.label}`).join("\n");

    // categories in the order they first appear: { name, defs, extras }
    const cats = [];
    const catOf = (name) => {
        const n = name || "General";
        let c = cats.find((x) => x.name === n);
        if (!c) cats.push(c = { name: n, defs: [], extras: [] });
        return c;
    };
    for (const d of defs) catOf(d.category).defs.push(d);
    for (const x of extras) catOf(x.category).extras.push(x);

    function reportChanges(player, cat, changed) {
        if (!changed.length) return;
        audit(player, `changed ${title} modules`, cat.name, changed.join(", "));
        try { player.sendMessage(tagged(`${changed.join(", ")}.`)); } catch { }
    }

    // page 2 with server-ui 2.4.0+: a row of On / Off buttons per switch, applied as soon as one is tapped.
    // Returns false when the player is gone or the form could not be shown.
    async function openCategoryLive(player, cat) {
        const rows = [
            ...cat.defs.map((d) => ({
                name: d.name ?? d.key, tip: d.name ? `${d.label} (/${command} ${d.key} on|off)` : d.label, module: true,
                get: () => !off.has(d.key), set: (v) => { if (v) off.delete(d.key); else off.add(d.key); },
            })),
            ...cat.extras.map((x) => ({
                name: x.label, tip: x.tooltip, module: false,
                get: () => { try { return x.get() === true; } catch { return false; } }, set: (v) => x.set(v),
            })),
        ];
        const stateText = (r, on) => `${r.name}: ${on ? "§aon" : "§coff"}`;
        const changes = new Map(); // name -> final state
        const form = new ui.CustomForm(player, `${title}: ${cat.name}`);
        form.label("§7Tap On or Off. Changes apply at once.");
        for (const r of rows) {
            const on0 = r.get();
            const isOn = new ui.ObservableBoolean(on0), isOff = new ui.ObservableBoolean(!on0);
            const text = new ui.ObservableString(stateText(r, on0));
            form.label(text, r.tip ? { tooltip: r.tip } : undefined);
            const setTo = (v) => {
                if (r.get() === v) return;
                try { r.set(v); } catch { return; }
                isOn.setData(v); isOff.setData(!v); text.setData(stateText(r, v));
                changes.set(r.name, v);
                if (r.module) save();
            };
            form.multiButtonRow([
                // buttons show § color codes as plain text, so no colors here; the label above is colored
                { label: "On", onClick: () => setTo(true), options: { disabled: isOn } },
                { label: "Off", onClick: () => setTo(false), options: { disabled: isOff } },
            ]);
        }
        form.closeButton();
        let reason;
        for (let i = 0; i < 30; i++) {
            if (!player.isValid) return false;
            reason = await form.show();
            if (reason !== ui.DataDrivenScreenClosedReason?.UserBusy) break;
            await new Promise((res) => system.runTimeout(res, 10));
        }
        reportChanges(player, cat, [...changes].map(([n, v]) => `${n} ${v ? "§aon" : "§coff"}§r`));
        return reason !== ui.DataDrivenScreenClosedReason?.UserBusy;
    }

    // page 2: the switches of one category. Returns false when the player is gone or the form could not be shown.
    async function openCategory(player, cat) {
        if (typeof ui.CustomForm === "function" && typeof ui.CustomForm.prototype.multiButtonRow === "function") {
            try { return await openCategoryLive(player, cat); } catch { /* fall back to the toggles below */ }
        }
        const form = new ModalFormData().title(`${title}: ${cat.name}`);
        for (const d of cat.defs) form.toggle(d.name ?? d.key, { defaultValue: !off.has(d.key), tooltip: d.name ? `${d.label} (/${command} ${d.key} on|off)` : d.label });
        for (const x of cat.extras) form.toggle(x.label, { defaultValue: x.get() === true, tooltip: x.tooltip });
        form.submitButton("Save");
        const r = await showForm(player, form);
        if (!r) return false;
        if (r.canceled || !r.formValues) return true;
        // only the toggles carry a value; keep the ones that are booleans, in order
        const vals = r.formValues.filter((v) => typeof v === "boolean");
        if (vals.length !== cat.defs.length + cat.extras.length) return true;
        const changed = [];
        cat.defs.forEach((d, i) => {
            const on = vals[i];
            if (on === !off.has(d.key)) return;
            if (on) off.delete(d.key); else off.add(d.key);
            changed.push(`${d.name ?? d.key} ${on ? "§aon" : "§coff"}§r`);
        });
        cat.extras.forEach((x, i) => {
            const v = vals[cat.defs.length + i];
            if (v === (x.get() === true)) return;
            try { x.set(v); changed.push(`${x.label} ${v ? "§aon" : "§coff"}§r`); } catch { }
        });
        if (changed.length) save();
        reportChanges(player, cat, changed);
        return true;
    }

    // page 1: the categories. A pack with a single category goes straight to its switches.
    async function openMenu(player) {
        if (cats.length === 1) { await openCategory(player, cats[0]); return; }
        for (let guard = 0; guard < 50; guard++) {
            const form = new ActionFormData().title(`${title} modules`).body("Pick a category.");
            for (const c of cats) {
                const total = c.defs.length + c.extras.length;
                const n = c.defs.filter((d) => !off.has(d.key)).length + c.extras.filter((x) => { try { return x.get() === true; } catch { return false; } }).length;
                form.button(`${c.name}\n§8${n} of ${total} on`);
            }
            const r = await showForm(player, form);
            if (!r || r.canceled || r.selection === undefined || !cats[r.selection]) return;
            if (!(await openCategory(player, cats[r.selection]))) return;
        }
    }
    // one module on or off (state "" = just say its state; key "" = list them); used by the command and /zc:modules
    function apply(mod, state, who) {
        const hub = hubPresent();
        const cmd = hub || !command ? `/zc:modules ${title}` : `/${command}`;
        if (mod === undefined || mod === null || mod === "") return { ok: true, message: `§e${title} modules:\n${list()}\n§7Use ${cmd} <module> on|off` };
        const key = String(mod).toLowerCase();
        if (!known.has(key)) return { ok: false, message: `Unknown module "${mod}". Modules: ${defs.map((d) => d.key).join(", ")}` };
        const s = String(state ?? "").toLowerCase();
        if (s !== "on" && s !== "off") return { ok: true, message: `${key} is ${off.has(key) ? "§coff" : "§aon"}§r. Use ${cmd} ${key} on|off` };
        if (s === "on") off.delete(key); else off.add(key);
        save();
        audit(who, `turned ${title} module ${s}`, key);
        return { ok: true, message: `${title}: ${key} is now ${s === "on" ? "§aon" : "§coff"}§r.` };
    }
    announceModules(title, command, openMenu, (mod, state, player) => apply(mod, state, player).message);

    system.beforeEvents.startup.subscribe((init) => {
        for (const name of names) init.customCommandRegistry.registerCommand({
            name,
            description: name === command ? `${title}: open the modules menu, or <module> on|off` : `${title}: old name of /${command}`,
            permissionLevel: CommandPermissionLevel.GameDirectors,
            cheatsRequired: false,
            optionalParameters: [{ name: "module", type: CustomCommandParamType.String }, { name: "state", type: CustomCommandParamType.String }],
        }, (origin, mod, state) => {
            const hub = hubPresent();
            if (hub) return { status: CustomCommandStatus.Failure, message: `/${name} is off because ${hub} is installed. Use /zc:modules ${title}${mod ? ` ${mod}${state ? ` ${state}` : ""}` : ""}` };
            if (mod === undefined || mod === null || mod === "") {
                const src = origin.sourceEntity;
                if (src?.typeId === "minecraft:player") {
                    system.run(() => { openMenu(src).catch(() => { }); });
                    return { status: CustomCommandStatus.Success, message: `Close the chat to open the ${title} modules menu.` };
                }
            }
            const r = apply(mod, state, origin.sourceEntity ?? origin.initiator);
            return { status: r.ok ? CustomCommandStatus.Success : CustomCommandStatus.Failure, message: r.message };
        });
    });
    return (key) => !off.has(key);
}
