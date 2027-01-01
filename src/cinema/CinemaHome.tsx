import React from "react";
import { Check, Play } from "lucide-react";
import type { VideoFile } from "../types";
import { CinemaPicture } from "./CinemaPicture";
import { NAV_FOCUS } from "./cinemaStyles";
import { GlideRow } from "./GlideRow";

/** The first page of Cinema. All of it fits the window, to be read from across the room. */

export interface HomePicture {
  video: VideoFile;
  /** Folders whose poster belongs to it. */
  folders?: string[];
  atSeconds?: number;
}

export interface HomeCard {
  key: string;
  title: string;
  detail: string;
  picture: HomePicture;
  /** 0 to 1. */
  progress?: number;
  badge?: string;
  isWatched?: boolean;
  onOpen: () => void;
  onMenu: (e: React.MouseEvent) => void;
}

export interface HomeCategory {
  tab: string;
  title: string;
  count: string;
  newCount?: number;
  picture: HomePicture | null;
  onOpen: () => void;
}

export interface HomeResume extends HomeCard {
  label: string;
  button: string;
  onFromStart?: () => void;
  more?: { label: string; onOpen: () => void };
}

const SHADOW = { textShadow: "0 0.08em 0.3em rgba(0,0,0,0.95), 0 0 0.1em rgba(0,0,0,0.9)" };
const SHADE = "linear-gradient(to top, rgba(0,0,0,0.92) 0%, rgba(0,0,0,0.6) 34%, rgba(0,0,0,0) 72%)";
const TILE = `relative block w-full h-full overflow-hidden rounded-[0.7em] border-[0.12em] border-zinc-600 bg-zinc-900 text-left cursor-pointer transition duration-150 hover:border-emerald-400 hover:shadow-[0_0_1.1em_rgba(74,222,128,0.55)] focus-visible:border-emerald-400 focus-visible:shadow-[0_0_1.1em_rgba(74,222,128,0.55)] ${NAV_FOCUS}`;

const Picture: React.FC<{ of: HomePicture }> = ({ of }) => (
  <CinemaPicture
    video={of.video}
    title=""
    posterFolders={of.folders}
    atSeconds={of.atSeconds}
    isFilled
    className="w-full h-full"
  />
);

const Progress: React.FC<{ value: number }> = ({ value }) => (
  <span className="block h-[0.42em] rounded-full bg-white/30 overflow-hidden">
    <span
      className="block h-full rounded-full"
      style={{ width: `${Math.min(100, Math.max(3, value * 100))}%`, backgroundColor: "#4ade80" }}
    />
  </span>
);

const Tile: React.FC<{ card: HomeCard; width: string; isFirst?: boolean }> = ({ card, width, isFirst }) => (
  <div className="shrink-0 h-full" style={{ width }}>
    <button
      type="button"
      data-nav
      data-nav-first={isFirst || undefined}
      data-cinema-card
      onClick={card.onOpen}
      onContextMenu={card.onMenu}
      title={card.title}
      className={TILE}
    >
      <span className={`absolute inset-0 ${card.isWatched ? "grayscale opacity-50" : ""}`}>
        <Picture of={card.picture} />
      </span>
      <span className="absolute inset-0" style={{ background: SHADE }} />
      {card.badge && (
        <span className="absolute top-[0.5em] left-[0.5em] px-[0.6em] py-[0.1em] rounded-full text-black font-bold" style={{ backgroundColor: "#4ade80" }}>
          {card.badge}
        </span>
      )}
      {card.isWatched && (
        <span className="absolute top-[0.5em] right-[0.5em] inline-flex items-center gap-[0.3em] px-[0.6em] py-[0.1em] rounded-full bg-black/85 text-emerald-300 font-bold">
          <Check className="w-[1em] h-[1em]" strokeWidth={3} /> Watched
        </span>
      )}
      <span className="absolute inset-x-[0.8em] bottom-[0.7em] flex flex-col gap-[0.15em]">
        <span className="text-[1.2em] leading-[1.15] font-extrabold uppercase text-white line-clamp-2 [overflow-wrap:anywhere]" style={SHADOW}>
          {card.title}
        </span>
        <span className="font-semibold text-zinc-100 truncate" style={SHADOW}>
          {card.detail}
        </span>
        {card.progress !== undefined && card.progress > 0 && (
          <span className="block pt-[0.25em]">
            <Progress value={card.progress} />
          </span>
        )}
      </span>
    </button>
  </div>
);

const Heading: React.FC<{ children: React.ReactNode; extra?: React.ReactNode }> = ({ children, extra }) => (
  <div className="shrink-0 flex items-center gap-[1em] h-[2.5em]">
    <h2 className="text-[1.35em] font-extrabold tracking-wide text-white truncate">{children}</h2>
    {extra && <div className="ml-auto flex items-center gap-[0.6em]">{extra}</div>}
  </div>
);

/** So many cards fill a row, and a piece of the next one shows that it goes on. */
const cardWidth = (shown: number, count: number) =>
  count > shown ? `calc((100% - ${shown}em) / ${shown + 0.18})` : `calc((100% - ${shown - 1}em) / ${shown})`;

const Row: React.FC<{ cards: HomeCard[]; shown: number; isFirst?: boolean }> = ({ cards, shown, isFirst }) => (
  <div className="flex-1 min-h-0">
    <GlideRow className="h-full gap-[1em] p-[0.25em] -m-[0.25em]">
      {cards.map((card, i) => (
        <Tile key={card.key} card={card} width={cardWidth(shown, cards.length)} isFirst={isFirst && i === 0} />
      ))}
    </GlideRow>
  </div>
);

export const CinemaHome: React.FC<{
  categories: HomeCategory[];
  resume: HomeResume | null;
  continueCards: HomeCard[];
  shelf: { title: string; cards: HomeCard[]; extra?: React.ReactNode } | null;
  /** Shown instead of the rows while there is nothing to put in them. */
  children?: React.ReactNode;
}> = ({ categories, resume, continueCards, shelf, children }) => {
  const rows = [
    "minmax(0,22fr)",
    resume && "minmax(0,33fr)",
    shelf && "minmax(0,33fr)",
    children && "minmax(0,66fr)",
  ].filter(Boolean);
  return (
    <section
      data-cinema-home
      className="h-full min-h-0 grid gap-[1em] overflow-clip px-[2em] pt-[0.4em] pb-[1.2em]"
      style={{ gridTemplateRows: rows.join(" ") }}
    >
      <nav data-nav-row className="grid grid-cols-4 gap-[1.2em] min-h-0">
        {categories.map((category, i) => (
          <button
            key={category.tab}
            type="button"
            data-nav
            data-nav-first={(!resume && i === 0) || undefined}
            data-cinema-tab={category.tab}
            onClick={category.onOpen}
            className={TILE}
          >
            {category.picture && (
              <span className="absolute inset-0">
                <Picture of={category.picture} />
              </span>
            )}
            <span className="absolute inset-0" style={{ background: SHADE }} />
            {Boolean(category.newCount) && (
              <span className="absolute top-[0.5em] right-[0.5em] px-[0.7em] py-[0.15em] rounded-full text-black font-bold" style={{ backgroundColor: "#4ade80" }}>
                {category.newCount} NEW
              </span>
            )}
            <span className="absolute inset-x-[0.8em] bottom-[0.8em] flex flex-col items-start gap-[0.3em]">
              <span className="text-[1.7em] leading-none font-extrabold text-white" style={SHADOW}>
                {category.title}
              </span>
              <span className="max-w-full px-[0.7em] py-[0.2em] text-[0.95em] rounded-full bg-black/75 border border-zinc-400/70 font-bold text-white truncate">
                {category.count}
              </span>
            </span>
          </button>
        ))}
      </nav>

      {resume && (
        <div
          className="grid gap-[1.4em] min-h-0"
          style={{ gridTemplateColumns: continueCards.length > 0 ? "minmax(0,38fr) minmax(0,62fr)" : "minmax(0,1fr)" }}
        >
          <div
            data-cinema-hero
            onContextMenu={resume.onMenu}
            className="min-h-0 flex flex-col justify-between gap-[0.7em] p-[1.1em] rounded-[0.7em] border-[0.12em] border-zinc-600 bg-zinc-900/90"
          >
            <div className="flex-1 min-h-0 flex gap-[1.1em]">
              <div className="relative w-[42%] max-w-[24em] h-full rounded-[0.5em] overflow-hidden">
                <Picture of={resume.picture} />
                {resume.progress !== undefined && resume.progress > 0 && (
                  <div className="absolute inset-x-[0.5em] bottom-[0.5em]">
                    <Progress value={resume.progress} />
                  </div>
                )}
              </div>
              <div className="flex-1 min-w-0 flex flex-col justify-center gap-[0.25em]">
                <div className="font-extrabold" style={{ color: "#a5b4fc" }}>{resume.label}</div>
                <div
                  className={`leading-[1.1] font-extrabold uppercase text-white line-clamp-3 [overflow-wrap:anywhere] ${
                    resume.title.length > 16 ? "text-[1.3em]" : "text-[1.8em]"
                  }`}
                >
                  {resume.title}
                </div>
                <div className="font-semibold text-zinc-200 truncate">{resume.detail}</div>
              </div>
            </div>
            <div data-nav-row className="shrink-0 flex gap-[0.7em]">
              <button
                type="button"
                data-nav
                data-nav-first
                onClick={resume.onOpen}
                className={`inline-flex items-center justify-center gap-[0.5em] h-[2.7em] px-[1em] rounded-[0.6em] text-[1.1em] font-extrabold whitespace-nowrap cursor-pointer transition hover:brightness-110 ${NAV_FOCUS}`}
                style={{ backgroundColor: "#4ade80", color: "#052e16", boxShadow: "0 0 1em rgba(74,222,128,0.4)" }}
              >
                <Play className="w-[1.2em] h-[1.2em] fill-current" /> {resume.button}
              </button>
              {(resume.more || resume.onFromStart) && (
                <button
                  type="button"
                  data-nav
                  onClick={resume.more?.onOpen ?? resume.onFromStart}
                  className={`min-w-0 inline-flex items-center justify-center gap-[0.4em] h-[2.7em] px-[0.9em] rounded-[0.6em] text-[1.1em] font-bold text-white bg-zinc-700 border border-zinc-500 whitespace-nowrap cursor-pointer transition hover:brightness-125 ${NAV_FOCUS}`}
                >
                  <span className="truncate">{resume.more?.label ?? "From the Start"}</span>
                </button>
              )}
            </div>
          </div>
          {continueCards.length > 0 && (
            <div className="min-h-0 min-w-0 flex flex-col">
              <Heading>CONTINUE WATCHING</Heading>
              <Row cards={continueCards} shown={3} />
            </div>
          )}
        </div>
      )}

      {shelf && (
        <div className="min-h-0 min-w-0 flex flex-col">
          <Heading extra={shelf.extra}>{shelf.title}</Heading>
          <Row cards={shelf.cards} shown={5} />
        </div>
      )}
      {children && <div className="min-h-0 overflow-y-auto">{children}</div>}
    </section>
  );
};
