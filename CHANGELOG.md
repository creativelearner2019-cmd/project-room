# Changelog

## Unreleased

### Fixed

- The screens now fit the window they are shown in. In narrow hosts such as the Claude chat column, the
  project room and other screens no longer run off the right edge: long file paths, item IDs and titles
  wrap, table cells and status pills wrap, truncated activity text shows in full, and the summary tiles and
  key/value grids reflow. The rules are in `web/src/styles.css`; the screens and all `dist/` packages,
  including the Claude Desktop extension, are rebuilt with them.
