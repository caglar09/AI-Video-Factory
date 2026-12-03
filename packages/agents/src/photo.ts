import { z } from "zod";
import { models, runStructured, type AgentDeps } from "./runner.ts";

const PhotoPrompt = z.object({ prompt: z.string().trim().min(1) });

export async function improvePhotoPrompt(prompt: string, deps?: AgentDeps): Promise<string> {
  const result = await runStructured({
    name: "art-director",
    model: models().fast,
    effort: "medium",
    schema: PhotoPrompt,
    system: "Improve the user's image prompt into one concise, concrete visual description. Preserve the subject and intent. Do not add text, logos, watermarks, or unsupported factual details. Output only the improved prompt field.",
    prompt: `User prompt:\n${prompt}`,
  }, deps);
  return result.data.prompt;
}
