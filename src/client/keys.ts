const keyStore = "neon-strike-keys-v1";
const options = [
  ["KeyW", "Vorwärts"],
  ["KeyA", "Links"],
  ["KeyS", "Rückwärts"],
  ["KeyD", "Rechts"],
  ["Space", "Springen / Bus / Gleiter"],
  ["ShiftLeft", "Sprinten"],
  ["KeyR", "Nachladen"],
  ["Tab", "Waffenrad"],
  ["KeyQ", "Arena-Dash / Royale-Baumodus"],
  ["KeyT", "Royale-Dash"],
  ["KeyZ", "Bauen: Wand"],
  ["KeyX", "Bauen: Boden"],
  ["KeyC", "Bauen: Rampe"],
  ["KeyV", "Bauen: Dach"],
  ["KeyE", "Loot aufnehmen"],
  ["KeyF", "Spitzhacke"],
  ["KeyM", "Battle-Royale-Karte"],
] as const;
type Logical = (typeof options)[number][0];
const reserved =
  /^(Escape|Arrow(?:Up|Down|Left|Right)|Digit[0-9]|F(?:[1-9]|1[0-2])|OSLeft|OSRight|MetaLeft|MetaRight|AltLeft|AltRight|ControlLeft|ControlRight)$/;
const valid = (code: string) =>
  /^[A-Za-z][A-Za-z0-9]{1,28}$/.test(code) && !reserved.test(code);
const bindings = new Map<Logical, string>();
try {
  const saved = JSON.parse(localStorage.getItem(keyStore) || "{}") as Record<
    string,
    unknown
  >;
  for (const [code] of options) {
    const value = saved[code];
    if (typeof value === "string" && valid(value)) bindings.set(code, value);
  }
} catch {
  /* local browser storage may be disabled */
}
function save() {
  try {
    localStorage.setItem(
      keyStore,
      JSON.stringify(Object.fromEntries(bindings)),
    );
  } catch {}
}
export function gameKey(code: string): string {
  for (const [logical, physical] of bindings)
    if (physical === code) return logical;
  if (bindings.has(code as Logical)) return "";
  return code;
}
function label(code: string) {
  return code
    .replace(/^Key([A-Z])$/, "$1")
    .replace(/^Space$/, "Leertaste")
    .replace(/^Shift(Left|Right)$/, "Shift $1");
}

export function mountKeys(node: HTMLElement) {
  const section = document.createElement("section");
  section.className = "keySettings";
  section.innerHTML =
    '<header><div class="eyebrow">EINSTELLUNGEN</div><h1>Tastatur</h1><p>Eine Aktion anklicken, dann die neue Taste drücken. Escape bricht ab.</p></header>';
  const grid = document.createElement("div");
  grid.className = "keyGrid";
  const notice = document.createElement("p");
  notice.className = "small";
  notice.setAttribute("role", "status");
  const buttons = new Map<Logical, HTMLButtonElement>();
  let waiting: Logical | null = null;
  const refresh = () => {
    for (const [key, button] of buttons)
      button.textContent =
        key === waiting ? "Taste drücken …" : label(bindings.get(key) || key);
  };
  for (const [code, name] of options) {
    const row = document.createElement("div");
    const caption = document.createElement("span");
    const button = document.createElement("button");
    caption.textContent = name;
    button.type = "button";
    button.setAttribute("aria-label", name);
    buttons.set(code, button);
    button.onclick = () => {
      waiting = code;
      notice.textContent = "";
      refresh();
    };
    button.onkeydown = (e) => {
      if (waiting !== code || e.repeat) return;
      e.stopPropagation();
      e.preventDefault();
      if (e.code === "Escape") {
        waiting = null;
        refresh();
        return;
      }
      if (
        !valid(e.code) ||
        options.some(
          ([key]) => key !== code && (bindings.get(key) || key) === e.code,
        )
      ) {
        notice.textContent = "Diese Taste ist schon belegt oder reserviert.";
        return;
      }
      if (code === e.code) bindings.delete(code);
      else bindings.set(code, e.code);
      waiting = null;
      save();
      refresh();
      notice.textContent = "Tastenbelegung gespeichert.";
    };
    row.append(caption, button);
    grid.append(row);
  }
  const reset = document.createElement("button");
  reset.type = "button";
  reset.textContent = "Standard wiederherstellen";
  reset.onclick = () => {
    waiting = null;
    bindings.clear();
    save();
    refresh();
    notice.textContent = "Standard wiederhergestellt.";
  };
  refresh();
  section.append(grid, notice, reset);
  node.replaceChildren(section);
}
