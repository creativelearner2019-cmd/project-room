// Shared by both diagram families and by screens on pages without diagram libraries.
import { useEffect, useState } from "preact/hooks";
import type { El } from "./vdom";

export const STATUS_COLOR: Record<string, string> = {
  approved: "#8bd17c", approved_conditions: "#8bd17c", proposed: "#2b7f9e", inferred: "#9b8fd0", conflict: "#d8392a", incomplete: "#e1a03a",
  impacted: "#b15f0e", rejected: "#4b5b70", not_applicable: "#4b5b70", rework: "#b15f0e", open: "#d8392a", resolved: "#8bd17c", accepted_risk: "#e1a03a", deferred: "#4b5b70",
};
export const colorOf = (st: string) => STATUS_COLOR[st] || "#4b5b70";
export const DASHED = ["proposed", "inferred", "incomplete"];

export function wrap(t: string, max: number): string[] {
  const out: string[] = []; let line = "";
  for (let w of t.split(" ")) { if (w.length > max) w = w.slice(0, max - 1) + "…"; if ((line + " " + w).trim().length > max && line) { out.push(line); line = w; } else line = (line + " " + w).trim(); }
  if (line) out.push(line); return out.slice(0, 2);
}

export function useTheme(): string {
  const [t, setT] = useState(document.documentElement.dataset.theme || "dark");
  useEffect(() => { const mo = new MutationObserver(() => setT(document.documentElement.dataset.theme || "dark")); mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] }); return () => mo.disconnect(); }, []);
  return t;
}
export const cssVar = (name: string, fallback: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

export interface LNode { id: string; label: string; status: string; sub?: string }
export interface GEdgeLike { from: string; to: string; status: string; label?: string }
export interface GraphProps { cols: { title: string; nodes: LNode[] }[]; edges: GEdgeLike[]; sel?: string; onSel: (id: string) => void; hi?: Set<string>; statusName: (st: string) => string }
export interface FNode { id: string; w: number; h: number; content: El; style: string; aria?: string; title?: string; onSel?: () => void; kind?: "box" | "stage"; x?: number; y?: number; z?: number }
export interface FEdge { from: string; to: string; color?: string; dashed?: boolean; label?: string; fromSide?: "right" | "bottom"; toSide?: "left" | "top" }
export interface FlowProps { label: string; nodes: FNode[]; edges: FEdge[]; W: number; H: number; maxWidth?: number }
export type Layout = { pos: Map<string, { x: number; y: number }>; W: number; H: number };
export type { El };
