import { Volume2, VolumeX } from "lucide-react";
import { cn } from "@/lib/utils";
import { sound, useSound } from "./sound";

/** The sound of a draw, off until they want it. */
export function SoundButton({ className }: { className?: string }) {
  const on = useSound();
  const Icon = on ? Volume2 : VolumeX;
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label="聲音"
      title={on ? "關掉聲音" : "打開聲音"}
      onClick={() => sound.set(!on)}
      className={cn("grid size-11 place-items-center rounded-md text-white/75 outline-none hover:text-white focus-visible:ring-2 focus-visible:ring-ring", className)}
    >
      <Icon className="size-[18px]" />
    </button>
  );
}
