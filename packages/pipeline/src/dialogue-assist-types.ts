import type { DialogueElement, DialogueLine, VoicePick } from "@ys/core";

export interface AssistSpeaker { id: string; name: string; role?: string; character?: string; voice?: VoicePick }
export interface DialogueAssistRequest {
  mode: "compose" | "revise";
  request: string;
  seriesId?: string;
  speakers?: AssistSpeaker[];
  lang?: string;
  noteLang: string;
  targetSec: number;
  location?: string;
  tempo?: "relaxed" | "normal" | "brisk";
  lines?: DialogueLine[];
  selectedIds?: string[];
}
export type DialogueSuggestion =
  | { kind: "unchanged"; line: DialogueLine }
  | { kind: "changed"; line: DialogueLine; oldText: string; reason: string }
  | { kind: "removed"; line: DialogueLine; reason: string }
  | { kind: "added"; line: DialogueLine; reason: string };
export interface DialogueAssistResult {
  mode: "compose" | "revise";
  dialogue: { speakers: AssistSpeaker[]; lines: DialogueLine[]; scenes: { location?: string; lines: DialogueLine[] }[]; elements?: DialogueElement[]; tempo?: "relaxed" | "normal" | "brisk" };
  suggestions: DialogueSuggestion[];
  seconds: number;
  costUsd: number;
}
