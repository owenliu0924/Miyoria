// What can be pressed in her world: a find (its title, the day, her words) and her house (what friends gave her).
// In the scene a mark is a small dot over the thing, its name on hover or focus; on the map the name stands beside it.

import { House } from "lucide-react";
import type { CSSProperties, ReactNode, Ref } from "react";
import type { JourneyFind, JourneyHomeThing } from "@miyoria/contracts/api";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { WORLD } from "@/lib/world";
import { FindCard, HomeThings } from "./Parts";

interface MarkProps {
  /** Its name stands beside it all the time (the map). */
  named?: boolean;
  /** Which side of the map's line the name stands. */
  side?: "left" | "right";
  style?: CSSProperties;
  ref?: Ref<HTMLButtonElement>;
}

function Mark({ name, icon, children, named = false, side = "right", style, ref }: MarkProps & { name: string; icon?: ReactNode; children: ReactNode }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button ref={ref} type="button" className="world-mark" data-named={named || undefined} data-side={side} aria-label={name} style={style}>
          {icon ?? <i aria-hidden />}
          <span aria-hidden>{name}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="center" side="top" sideOffset={8} collisionPadding={16} updatePositionStrategy="always" aria-label={name} className="w-80 max-w-[calc(100vw-2rem)] p-4">
        {children}
      </PopoverContent>
    </Popover>
  );
}

export const FindMark = ({ find, ...props }: MarkProps & { find: JourneyFind }) => (
  <Mark name={find.title} {...props}>
    <FindCard find={find} />
  </Mark>
);

export const HouseMark = ({ things, ...props }: MarkProps & { things: readonly JourneyHomeThing[] }) => (
  <Mark name={`${WORLD.pronoun}家`} icon={props.named ? <House aria-hidden /> : undefined} {...props}>
    <div className="max-h-[min(22rem,60svh)] overflow-y-auto">
      <HomeThings things={things} />
    </div>
  </Mark>
);
