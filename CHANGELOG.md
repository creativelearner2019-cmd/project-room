# Changelog

## Unreleased

### Fixed

- The project room's Readiness bars no longer show 100% in a new room. A bar with nothing to count yet
  (no requirements, model items, findings or tasks) now shows an empty bar labelled "Not started" instead of
  "100% complete"; Model completeness, which showed 0% in the same case, behaves the same way.
- The screens now fit the window they are shown in. In narrow hosts such as the Claude chat column, the
  project room and other screens no longer run off the right edge: long file paths, item IDs and titles
  wrap, table cells and status pills wrap, truncated activity text shows in full, and the summary tiles and
  key/value grids reflow. The rules are in `web/src/styles.css`; the screens and all `dist/` packages,
  including the Claude Desktop extension, are rebuilt with them.
