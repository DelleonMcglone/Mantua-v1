# EXP-038: reference NFL standings and seeds from nflseedR.
# Usage: Rscript reference.R <out_dir> [first_season] [last_season]
args <- commandArgs(trailingOnly = TRUE)
out_dir <- if (length(args) >= 1) args[[1]] else "out"
first <- if (length(args) >= 2) as.integer(args[[2]]) else 2020L
last <- if (length(args) >= 3) as.integer(args[[3]]) else 2025L
dir.create(out_dir, recursive = TRUE, showWarnings = FALSE)

stopifnot(utils::packageVersion("nflseedR") >= "2.0.0")

games <- nflreadr::load_schedules(first:last)
reg <- games[games$game_type == "REG", ]
# every regular-season game must be final, or the standings are not final
unplayed <- reg[is.na(reg$result), ]
if (nrow(unplayed) > 0) {
  stop(sprintf("%d regular-season games have no result", nrow(unplayed)))
}

# nflseedR accepts only present abbreviations; seasons before a franchise
# moved carry the old one (OAK, SD, STL). The games file written below keeps
# the codes as published.
reg_now <- reg
reg_now$home_team <- nflreadr::clean_team_abbrs(reg$home_team, current_location = TRUE)
reg_now$away_team <- nflreadr::clean_team_abbrs(reg$away_team, current_location = TRUE)

standings <- nflseedR::nfl_standings(
  games = reg_now,
  ranks = "CONF",
  tiebreaker_depth = "SOS",
  playoff_seeds = 16L
)
standings <- as.data.frame(standings)
# list columns cannot go to CSV
keep <- vapply(standings, function(x) !is.list(x), logical(1))
utils::write.csv(standings[, keep], file.path(out_dir, "standings.csv"), row.names = FALSE)

games_out <- as.data.frame(reg)[, c(
  "season", "week", "game_id", "gameday", "away_team", "home_team",
  "away_score", "home_score", "location", "div_game"
)]
utils::write.csv(games_out, file.path(out_dir, "games.csv"), row.names = FALSE)

meta <- c(
  sprintf("generated_at_utc: %s", format(Sys.time(), tz = "UTC", usetz = TRUE)),
  sprintf("seasons: %d-%d", first, last),
  sprintf("regular_season_games: %d", nrow(reg)),
  sprintf("standings_rows: %d", nrow(standings)),
  sprintf("standings_columns: %s", paste(names(standings)[keep], collapse = ", ")),
  sprintf("R: %s", R.version.string),
  sprintf("nflseedR: %s", utils::packageVersion("nflseedR")),
  sprintf("nflreadr: %s", utils::packageVersion("nflreadr"))
)
writeLines(meta, file.path(out_dir, "meta.txt"))
cat(meta, sep = "\n")
