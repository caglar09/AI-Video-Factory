import { z } from "zod";
import { AgentError, models, runStructured, type AgentDeps, type AgentResult } from "./runner.ts";

const PhotoPrompt = z.object({ prompt: z.string().trim().min(1) });
export type PhotoPromptResult = z.infer<typeof PhotoPrompt>;
export interface PhotoPromptHooks {
  signal?: AbortSignal;
  onResult?: (result: AgentResult<PhotoPromptResult>) => Promise<void> | void;
  onFailure?: (error: AgentError) => Promise<void> | void;
}

export async function improvePhotoPrompt(prompt: string, deps?: AgentDeps, hooks: PhotoPromptHooks = {}): Promise<string> {
  try {
    const result = await runStructured({
      name: "art-director",
      model: models().fast,
      effort: "medium",
      schema: PhotoPrompt,
      system: "Improve the user's image prompt into one concise, concrete visual description. Preserve the subject and intent. Do not add text, logos, watermarks, or unsupported factual details. Output only the improved prompt field.",
      prompt: `User prompt:\n${prompt}`,
      signal: hooks.signal,
    }, deps);
    await hooks.onResult?.(result);
    return result.data.prompt;
  } catch (error) {
    if (error instanceof AgentError && error.costUsd > 0) await hooks.onFailure?.(error);
    throw error;
  }
}
