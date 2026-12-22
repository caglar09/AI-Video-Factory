import { EylemDugmesi, type KitAction } from "./button";

/** Boş liste: tek cümle ve en çok bir öneri. */
export function BosDurum({ text, action, part }: { text: string; action?: KitAction; part?: string }) {
  return (
    <div data-part={part} className="flex flex-col items-center gap-4 rounded-2xl border border-dashed border-kit-dashed px-6 py-10 text-center text-kit text-kit-soft">
      <p>{text}</p>
      {action && <EylemDugmesi action={action} />}
    </div>
  );
}
