import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { post } from "./host";
import { PALETTE, resolveColor } from "./palette";
import { get, set, useStore, type MenuEntry } from "./store";
import { readTheme } from "./theme";

export const Icon = ({ name }: { name: string }) => name === "clock-cycle" ? (
  <svg className="own-icon" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true"><path d="M2 12V4H8V12H14V4" /></svg>
) : <span className={`codicon codicon-${name}`} aria-hidden="true" />;

export function IconButton(p: { icon: string; label: string; keys?: string; onClick: (e: React.MouseEvent<HTMLButtonElement>) => void; disabled?: boolean; pressed?: boolean; className?: string }) {
  return (
    <button type="button" className={`icon-button ${p.className ?? ""}`} title={p.keys ? `${p.label} (${p.keys})` : p.label} aria-label={p.label} aria-pressed={p.pressed} disabled={p.disabled} onClick={p.onClick}>
      <Icon name={p.icon} />
    </button>
  );
}

export function Splitter(p: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  const clamp = (v: number) => p.onChange(Math.round(Math.min(p.max, Math.max(p.min, v))));
  const start = useRef({ x: 0, value: 0 });
  return (
    <div
      className="splitter" role="separator" aria-orientation="vertical" aria-label={p.label} aria-valuenow={p.value} aria-valuemin={p.min} aria-valuemax={p.max} tabIndex={0}
      onPointerDown={(e: PointerEvent<HTMLDivElement>) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { x: e.clientX, value: p.value };
      }}
      onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && clamp(start.current.value + e.clientX - start.current.x)}
      onKeyDown={(e) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        e.stopPropagation();
        clamp(p.value + (e.key === "ArrowRight" ? 10 : -10));
      }}
    />
  );
}

// ---- Menus ----
export function MenuHost() {
  const menu = useStore((s) => s.menu);
  useEffect(() => {
    if (!menu) return;
    const back = document.activeElement as HTMLElement | null;
    const close = (e: Event) => {
      if (e.target instanceof Element && e.target.closest(".menu")) return;
      closeMenu();
    };
    window.addEventListener("pointerdown", close, true);
    window.addEventListener("wheel", close, true);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("pointerdown", close, true);
      window.removeEventListener("wheel", close, true);
      window.removeEventListener("blur", close);
      if (!get().dialog) back?.focus?.({ preventScroll: true });
    };
  }, [menu]);
  return menu && <Menu key={`${menu.x},${menu.y}`} x={menu.x} y={menu.y} entries={menu.entries} />;
}
const closeMenu = () => set({ menu: null, preview: null });

function Menu({ x, y, entries, parent, onBack, onEnter }: { x: number; y: number; entries: MenuEntry[]; parent?: DOMRect; onBack?: () => void; onEnter?: () => void }) {
  // The way to a submenu often crosses other items, so an open one only gives way after a short stay on another item.
  const leaving = useRef<ReturnType<typeof setTimeout>>(undefined);
  const stay = () => clearTimeout(leaving.current);
  useEffect(() => stay, []);
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: x, top: y });
  const [open, setOpen] = useState<{ index: number; box: DOMRect } | null>(null);
  useLayoutEffect(() => {
    const box = ref.current!.getBoundingClientRect();
    let left = parent ? parent.right - 3 : x;
    if (left + box.width > innerWidth - 4) left = parent ? parent.left - box.width + 3 : innerWidth - box.width - 4;
    setPosition({ left: Math.max(4, left), top: Math.max(4, Math.min(y, innerHeight - box.height - 4)) });
    ref.current!.querySelector<HTMLElement>("[data-entry]:not([aria-disabled=true]), .swatch")?.focus({ preventScroll: true });
  }, []);
  const move = (e: KeyboardEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const items = [...ref.current!.querySelectorAll<HTMLElement>(":scope > [data-entry]:not([aria-disabled=true])")];
    const now = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === "Escape") closeMenu();
    else if (e.key === "ArrowLeft" && onBack) onBack();
    else if (e.key === "ArrowDown" && items.length) items[(now + 1) % items.length].focus();
    else if (e.key === "ArrowUp" && items.length) items[(now - 1 + items.length) % items.length].focus();
    else return;
    e.preventDefault();
  };
  return (
    <div ref={ref} className="menu" role="menu" style={position} onPointerEnter={onEnter} onKeyDown={move} onContextMenu={(e) => e.preventDefault()}>
      {entries.map((entry, i) => {
        if ("separator" in entry) return <div key={i} className="menu-separator" role="separator" />;
        const nested = entry.submenu || entry.color;
        const show = (e: { currentTarget: HTMLElement }) => {
          stay();
          if (nested && !entry.disabled) setOpen({ index: i, box: e.currentTarget.getBoundingClientRect() });
          else setOpen(null);
        };
        const hover = (e: { currentTarget: HTMLElement }) => {
          const item = { currentTarget: e.currentTarget };
          stay();
          if (!open) show(item);
          else if (open.index !== i) leaving.current = setTimeout(() => show(item), 300);
        };
        return (
          <div key={i} role="none" style={{ display: "contents" }}>
            <button
              type="button" data-entry role={entry.checked === undefined ? "menuitem" : "menuitemcheckbox"} aria-checked={entry.checked} aria-haspopup={nested ? "menu" : undefined}
              aria-disabled={entry.disabled || undefined} className={`menu-item ${open?.index === i ? "open" : ""}`}
              onPointerEnter={(e) => { if (!entry.disabled) e.currentTarget.focus({ preventScroll: true }); hover(e); }}
              onKeyDown={(e) => { if (e.key === "ArrowRight" && nested) { e.preventDefault(); show(e); } }}
              onClick={(e) => {
                if (entry.disabled) return;
                if (nested) return show(e);
                closeMenu();
                entry.run?.();
              }}
            >
              <span className="menu-icon">{entry.checked ? <Icon name="check" /> : entry.icon ? <Icon name={entry.icon} /> : null}</span>
              <span className="menu-label">{entry.label}</span>
              <span className="menu-key">{nested ? <Icon name="chevron-right" /> : entry.key}</span>
            </button>
            {open?.index === i && entry.submenu && <Menu x={0} y={open.box.top - 5} parent={open.box} entries={entry.submenu} onBack={() => setOpen(null)} onEnter={stay} />}
            {open?.index === i && entry.color && <ColorMenu parent={open.box} onEnter={stay} {...entry.color} />}
          </div>
        );
      })}
    </div>
  );
}

export function rememberColor(color: string) {
  if (PALETTE.some((p) => p.id === color)) return;
  const recentColors = [color, ...get().recentColors.filter((c) => c !== color)].slice(0, 8);
  set({ recentColors });
  post({ type: "recentColors", colors: recentColors });
}

/** Boxes first, with the full picker one click away. */
export function Swatches(p: { value?: string; onPick: (c: string | undefined) => void; onPreview?: (c: string | null) => void; reset?: boolean }) {
  const recent = useStore((s) => s.recentColors);
  const [light] = useState(() => readTheme().light);
  const [custom, setCustom] = useState(p.value?.startsWith("#") ? p.value : p.value ? resolveColor(p.value, light) : "#3ddc97");
  const valid = /^#[\da-f]{6}$/i.test(custom);
  const pick = (c: string) => {
    rememberColor(c);
    p.onPick(c);
  };
  const swatch = (id: string, label: string) => (
    <button
      key={id} type="button" className="swatch" style={{ background: resolveColor(id, light) }} title={label} aria-label={label} aria-pressed={p.value === id}
      onPointerEnter={() => p.onPreview?.(id)} onPointerLeave={() => p.onPreview?.(null)} onFocus={(e) => e.currentTarget.matches(":focus-visible") && p.onPreview?.(id)} onClick={() => pick(id)}
    />
  );
  return (
    <div className="swatches">
      <div className="swatch-grid">{PALETTE.map((c) => swatch(c.id, c.label))}</div>
      {recent.length > 0 && <><div className="swatch-title">Recent</div><div className="swatch-grid">{recent.map((c) => swatch(c, c))}</div></>}
      <div className="custom-color">
        <input type="color" aria-label="Pick a custom color" value={valid ? custom : "#000000"} onChange={(e) => { setCustom(e.target.value); p.onPreview?.(e.target.value); }} />
        <input
          type="text" aria-label="Custom color code" className={valid ? "" : "invalid"} spellCheck={false} value={custom}
          onChange={(e) => { setCustom(e.target.value); if (/^#[\da-f]{6}$/i.test(e.target.value)) p.onPreview?.(e.target.value); }}
          onKeyDown={(e) => { if (e.key !== "Escape") e.stopPropagation(); if (e.key === "Enter" && valid) { e.preventDefault(); pick(custom.toLowerCase()); } }}
        />
        <button type="button" className="button" disabled={!valid} onClick={() => pick(custom.toLowerCase())}>Use</button>
      </div>
      {p.reset && <button type="button" className="menu-item" onPointerEnter={() => p.onPreview?.(null)} onClick={() => p.onPick(undefined)}><span className="menu-icon"><Icon name="discard" /></span><span className="menu-label">Reset to Default</span></button>}
    </div>
  );
}
function ColorMenu({ parent, value, onPick, onPreview, onEnter }: { parent: DOMRect; onEnter: () => void; value?: string; onPick: (c: string | undefined) => void; onPreview: (c: string | null) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: parent.right - 3, top: parent.top - 5 });
  useLayoutEffect(() => {
    const box = ref.current!.getBoundingClientRect();
    setPosition({ left: Math.max(4, parent.right - 3 + box.width > innerWidth - 4 ? parent.left - box.width + 3 : parent.right - 3), top: Math.max(4, Math.min(parent.top - 5, innerHeight - box.height - 4)) });
  }, []);
  return (
    <div ref={ref} className="menu" role="menu" aria-label="Color" style={position} onPointerEnter={onEnter}>
      <Swatches value={value} reset onPreview={onPreview} onPick={(c) => { closeMenu(); onPick(c); }} />
    </div>
  );
}

// ---- Dialogs ----
export function Modal({ title, onClose, onSubmit, submit, children }: { title: string; onClose: () => void; onSubmit?: () => void; submit?: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    el.querySelector<HTMLInputElement>("input[type=text]")?.select();
    return () => el.close();
  }, []);
  return (
    <dialog ref={ref} className="dialog" aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }} onKeyDown={(e) => e.stopPropagation()} onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <form onSubmit={(e) => { e.preventDefault(); onSubmit?.(); }}>
        <header><h2>{title}</h2><IconButton icon="close" label="Close" onClick={onClose} /></header>
        {children}
        {onSubmit && <footer><button type="button" className="button secondary" onClick={onClose}>Cancel</button><button type="submit" className="button">{submit ?? "OK"}</button></footer>}
      </form>
    </dialog>
  );
}
