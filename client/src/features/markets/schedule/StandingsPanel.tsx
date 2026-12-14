import { Fragment, useState } from "react";
import { resultLine } from "./game-facts.ts";
import {
  columnsFor,
  pollPlaces,
  rankingColumns,
  divisionGroups,
  filledColumns,
  findTeams,
  GROUPS_SHOWN_AT_ONCE,
  hasDivisions,
  SEARCH_MIN_TEAMS,
  updatedLine,
  type Column,
  type StandingsGroup,
} from "./standings.ts";
import { normalize } from "./team-filter.ts";
import { upcomingLine } from "./team-games.ts";
import { useStandings } from "./use-standings.ts";
import { useTeamGames } from "./use-team-games.ts";

/** How a game in a team's list leads to its card on the schedule. */
interface GameLinks {
  /** Whether the schedule has a step for a game starting then (ms epoch). */
  gameOpens?: ((startsAt: number) => boolean) | undefined;
  onOpenGame?: ((providerEventId: string, startsAt: number) => void) | undefined;
}

/** One game of a team's list: a button to its card on the schedule when
 *  the schedule has a step for it, plain text otherwise. */
function GameLine({
  text,
  providerEventId,
  startsAt,
  gameOpens,
  onOpenGame,
}: {
  text: string;
  providerEventId: string | undefined;
  startsAt: number;
} & GameLinks) {
  if (!onOpenGame || providerEventId === undefined || !gameOpens?.(startsAt)) return text;
  return (
    <button
      type="button"
      data-testid="team-game-open"
      title="See this game on the schedule"
      onClick={() => {
        onOpenGame(providerEventId, startsAt);
      }}
      className="inline-flex min-h-11 items-center text-left text-accent hover:underline cursor-pointer sm:min-h-0"
    >
      {text}
    </button>
  );
}

/** A team's latest results and next games, under its row of the table.
 *  Stored games only: scores and dates, nothing about what will happen. */
function TeamGamesPanel({
  leagueId,
  team,
  abbreviation,
  gameOpens,
  onOpenGame,
}: {
  leagueId: string;
  team: string;
  abbreviation: string;
} & GameLinks) {
  const { games, loading } = useTeamGames(leagueId, team, abbreviation);
  if (loading) {
    return (
      <p role="status" className="text-[12px] text-text-dim">
        Loading games…
      </p>
    );
  }
  if (!games || (games.results.length === 0 && games.upcoming.length === 0)) {
    return (
      <p data-testid="team-games-empty" className="text-[12px] text-text-dim">
        No games are stored for {team} yet.
      </p>
    );
  }
  const list = "mt-1 flex flex-col gap-0.5 font-mono text-[11.5px] text-text-dim";
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="min-w-0">
        <h3 className="text-[12px] font-semibold text-text">Latest results</h3>
        {games.results.length > 0 ? (
          <ul data-testid="team-results" className={list}>
            {games.results.map((r) => (
              <li key={`${r.date}-${r.opponent}`}>
                <GameLine
                  text={resultLine(r)}
                  providerEventId={r.providerEventId}
                  startsAt={Date.parse(r.date)}
                  gameOpens={gameOpens}
                  onOpenGame={onOpenGame}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-0.5 text-[11.5px] text-text-mute">No results stored yet.</p>
        )}
      </div>
      <div className="min-w-0">
        <h3 className="text-[12px] font-semibold text-text">Next games</h3>
        {games.upcoming.length > 0 ? (
          <ul data-testid="team-upcoming" className={list}>
            {games.upcoming.map((g) => (
              <li key={g.providerEventId}>
                <GameLine
                  text={upcomingLine(g)}
                  providerEventId={g.providerEventId}
                  startsAt={Date.parse(g.date)}
                  gameOpens={gameOpens}
                  onOpenGame={onOpenGame}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-0.5 text-[11.5px] text-text-mute">No games scheduled yet.</p>
        )}
      </div>
    </div>
  );
}

function Table({
  group,
  columns,
  leagueId,
  open,
  onToggle,
  gameOpens,
  onOpenGame,
  places,
}: {
  group: StandingsGroup;
  columns: readonly Column[];
  leagueId: string;
  /** The opened row's key, or null. */
  open: string | null;
  onToggle: (key: string) => void;
  /** Each ranked team's place in the national poll, by normalized name. */
  places: ReadonlyMap<string, number>;
} & GameLinks) {
  const wide = columns.filter((c) => c.wide).length;
  return (
    <section data-testid="standings-group" className="mb-6">
      <h2 className="mb-2 text-[16px] font-semibold">{group.name}</h2>
      <div className="overflow-hidden rounded-md border border-border-soft">
        <table className="w-full table-fixed border-collapse text-[13px]">
          <thead>
            <tr className="border-b border-border-soft text-[11px] text-text-mute">
              <th scope="col" className="w-9 px-2 py-2 text-right font-medium">
                <span className="sr-only">Place</span>
              </th>
              <th scope="col" className="px-2 py-2 text-left font-medium">
                Team
              </th>
              {columns.map((c) => (
                <th
                  key={c.key}
                  scope="col"
                  title={c.title}
                  className={`w-11 px-1 py-2 text-right font-medium last:pr-3 ${c.wide ? "hidden sm:table-cell" : ""}`}
                >
                  <abbr title={c.title} className="no-underline">
                    {c.label}
                  </abbr>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {group.rows.map((row) => {
              const key = `${group.name}:${String(row.rank)}-${row.abbreviation}`;
              const isOpen = open === key;
              // In a conference table, a ranked team carries its poll place.
              const place = group.kind === "ranking" ? undefined : places.get(normalize(row.team));
              return (
                <Fragment key={key}>
                  <tr
                    data-testid="standings-row"
                    className={isOpen ? "" : "border-b border-border-soft last:border-b-0"}
                  >
                    <td className="px-2 py-2 text-right font-mono text-[12px] text-text-mute">
                      {row.rank}
                    </td>
                    <th scope="row" className="p-0 text-left font-medium">
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        title={`${row.team}: results and next games`}
                        onClick={() => {
                          onToggle(key);
                        }}
                        className="block min-h-11 w-full truncate px-2 py-2 text-left font-medium hover:text-accent focus-visible:text-accent focus-visible:outline-none sm:min-h-0"
                      >
                        {place !== undefined && (
                          <span
                            data-testid="standings-poll-place"
                            title={`Ranked ${String(place)} in the country`}
                            className="mr-1.5 font-mono text-[12px] font-normal text-text-mute"
                          >
                            <span className="sr-only">Ranked </span>
                            {place}
                          </span>
                        )}
                        {row.team}
                      </button>
                    </th>
                    {columns.map((c) => (
                      <td
                        key={c.key}
                        className={`px-1 py-2 text-right font-mono text-[12px] last:pr-3 ${
                          c.strong ? "font-semibold text-text" : "text-text-dim"
                        } ${c.wide ? "hidden sm:table-cell" : ""}`}
                      >
                        {c.cell(row)}
                      </td>
                    ))}
                  </tr>
                  {isOpen && (
                    <tr
                      data-testid="team-games"
                      className="border-b border-border-soft last:border-b-0"
                    >
                      {/* Spans the columns a phone shows; the ones it hides get
                          their own hidden cell, so the row never adds a column. */}
                      <td colSpan={columns.length - wide + 2} className="px-3 pb-3 pt-1">
                        <TeamGamesPanel
                          leagueId={leagueId}
                          team={row.team}
                          abbreviation={row.abbreviation}
                          gameOpens={gameOpens}
                          onOpenGame={onOpenGame}
                        />
                      </td>
                      {wide > 0 && <td colSpan={wide} className="hidden sm:table-cell" />}
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/**
 * A schedule league's standings: every table when there are a few, one at
 * a time from a list when there are many (college conferences). Stored
 * figures only, with the season they are for and the day they were read.
 * A league with many teams has a search that finds a team in any table.
 * A league with divisions can show its tables by conference or by division.
 * A team's name opens its latest results and next games under its row,
 * and a game the schedule has a step for opens its card there.
 */
export function StandingsPanel({
  leagueId,
  sportId,
  label,
  gameOpens,
  onOpenGame,
}: {
  leagueId: string;
  sportId: string;
  label: string;
} & GameLinks) {
  const { standings, loading, error } = useStandings(leagueId);
  const [picked, setPicked] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [byDivision, setByDivision] = useState(false);
  if (loading) {
    return (
      <p role="status" className="mt-6 text-[13px] text-text-dim">
        Loading standings…
      </p>
    );
  }
  if (!standings || standings.groups.length === 0) {
    return (
      <div
        data-testid="standings-empty"
        className="mt-6 rounded-md border border-border-soft px-5 py-10 text-center"
      >
        <p className="text-[14px] font-medium">
          {error ? "We could not load the standings" : `No ${label} standings yet`}
        </p>
        <p className="mx-auto mt-1.5 max-w-sm text-[12.5px] text-text-dim">
          {error ? "Please check back shortly." : "They appear here once the table is published."}
        </p>
      </div>
    );
  }
  const divisions = hasDivisions(standings.groups);
  const groups = divisions && byDivision ? divisionGroups(standings.groups) : standings.groups;
  // Division tables are short, so they are all shown; many conferences
  // (college) are shown one at a time.
  const many = groups.length > GROUPS_SHOWN_AT_ONCE && !(divisions && byDivision);
  const active = groups.find((g) => g.name === picked) ?? groups[0];
  const teams = groups.reduce((n, g) => n + g.rows.length, 0);
  const searching = query.trim() !== "";
  const found = findTeams(groups, query);
  // A search lists its teams from every table; otherwise the tables as usual.
  const shown = searching ? found.groups : many ? [active] : groups;
  // From the conference tables on the page; a poll has its own columns.
  const columns = filledColumns(
    columnsFor(sportId),
    shown.filter((g) => g.kind !== "ranking"),
  );
  // From every table, not only the ones on screen.
  const places = pollPlaces(groups);
  // Baseball's two halves are leagues, not conferences.
  const top = sportId === "baseball" ? "League" : "Conference";
  return (
    <div data-testid="standings" className="mt-5">
      <p className="mb-3 text-[12px] text-text-mute">
        <span data-testid="standings-season">{standings.season}</span>
        {updatedLine(standings.updatedAt) && ` · ${updatedLine(standings.updatedAt)}`}
      </p>
      {divisions && (
        <div
          role="group"
          aria-label={`${top} or division tables`}
          className="mb-4 flex w-fit rounded-full bg-chip p-1"
        >
          {[false, true].map((division) => (
            <button
              key={String(division)}
              type="button"
              data-testid={division ? "standings-by-division" : "standings-by-conference"}
              aria-pressed={byDivision === division}
              onClick={() => {
                setByDivision(division);
                setOpen(null);
              }}
              className={`min-h-11 rounded-full px-4 text-[13px] font-medium transition-colors cursor-pointer md:min-h-8 ${
                byDivision === division ? "bg-accent text-white" : "text-text-dim hover:text-text"
              }`}
            >
              {division ? "Division" : top}
            </button>
          ))}
        </div>
      )}
      {teams >= SEARCH_MIN_TEAMS && (
        <div className="mb-4">
          <input
            type="search"
            data-testid="standings-search"
            aria-label={`Find a team in the ${label} standings`}
            placeholder="Find a team"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(null);
            }}
            className="h-11 w-full rounded-md border border-border-soft bg-panel-solid px-3 text-[14px] text-text placeholder:text-text-mute focus:border-accent focus:outline-none md:h-9 md:max-w-xs md:text-[13px]"
          />
          {searching && (
            <p
              role="status"
              data-testid="standings-search-count"
              className="mt-1.5 text-[12px] text-text-dim"
            >
              {found.count === 0
                ? "No team in these standings matches that."
                : found.more
                  ? `The first ${String(found.count)} teams. Type more to narrow it down.`
                  : `${String(found.count)} ${found.count === 1 ? "team" : "teams"}`}
            </p>
          )}
        </div>
      )}
      {many && !searching && (
        <label className="mb-4 block">
          <span className="sr-only">Table</span>
          <select
            data-testid="standings-group-select"
            value={active.name}
            onChange={(e) => {
              setPicked(e.target.value);
            }}
            className="h-11 w-full rounded-md border border-border-soft bg-panel-solid px-3 text-[14px] text-text focus:border-accent focus:outline-none"
          >
            {groups.map((g) => (
              <option key={g.name} value={g.name}>
                {g.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {shown.map((g) => (
        <Table
          key={g.name}
          group={g}
          columns={g.kind === "ranking" ? rankingColumns(g) : columns}
          places={places}
          leagueId={leagueId}
          open={open}
          onToggle={(key) => {
            setOpen((was) => (was === key ? null : key));
          }}
          gameOpens={gameOpens}
          onOpenGame={onOpenGame}
        />
      ))}
    </div>
  );
}
