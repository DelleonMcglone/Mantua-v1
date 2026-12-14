/**
 * The home page's Featured Matchup as the server sends it
 * (`GET /api/sports/featured`, server/src/lib/schedule/featured.ts), and
 * how the card says why the game was chosen. Facts only: no price,
 * probability or pick.
 */

export type FeaturedReason =
  | "primetime"
  | "national_tv"
  | "championship"
  | "playoff"
  | "same_group"
  | "both_ranked"
  | "ranked"
  | "top_of_table"
  | "most_traded";

export interface FeaturedSide {
  name: string;
  abbreviation: string | null;
  logo: string | null;
  rank?: number;
  score?: number;
  /** The team's record in its stored table ("21-5"), when stored. */
  record?: string;
}

export interface FeaturedMatchup {
  league: string;
  displayName: string;
  marketsEnabled: boolean;
  providerEventId: string;
  startsAt: string;
  status: "scheduled" | "in_progress";
  home: FeaturedSide;
  away: FeaturedSide;
  broadcast?: string;
  event?: string;
  neutralSite?: boolean;
  venue?: string;
  liveDetail?: string;
  group?: string;
  reasons: FeaturedReason[];
}

/** Why the game was chosen, in plain words, one per reason. */
export function reasonWords(featured: Pick<FeaturedMatchup, "reasons" | "group">): string[] {
  return featured.reasons.map((reason) => {
    switch (reason) {
      case "primetime":
        return "Primetime on national TV";
      case "national_tv":
        return "National TV";
      case "championship":
        return "Championship";
      case "playoff":
        return "Playoff";
      case "same_group":
        return featured.group ? `Both in the ${featured.group}` : "Same division";
      case "both_ranked":
        return "Two ranked teams";
      case "ranked":
        return "A ranked team";
      case "top_of_table":
        return "Top of the table";
      case "most_traded":
        return "Most traded today";
    }
  });
}

/** Soccer lists the home side first; the other sports, the visitors. */
export function sidesInOrder<T>(
  featured: { league: string; home: T; away: T },
  soccer: boolean,
): [T, T] {
  return soccer ? [featured.home, featured.away] : [featured.away, featured.home];
}
