# Live scores

Live scores, box scores and every player's stats for NBA, NFL, NHL, college football, men's college basketball and the Premier League.

Plain HTML, CSS and JavaScript. No build step and no server: your browser reads ESPN's public scoreboard directly, about every 5 seconds while a game is on. It isn't affiliated with ESPN, and ESPN can change or stop that feed at any time.

- `espn.js` reads ESPN, `picks.js` grades a pick from its label, `app.js` draws the screens, `style.css` has every colour, font and size at the top.
- `cast.js` turns ESPN's plays into steps for the live tracker, `track.js` moves the ball, `draw.js` updates the page. The fonts are Barlow and Barlow Condensed, under the licence in `fonts/OFL.txt`.
- A picks link can also open a game with `&g=<league>/<event id>`, and each pick can carry `t`: Bet, Main or Parlay.
- Picks stay in your browser. They can also arrive in a link (`#w=...`), which is never sent to a server. An iPhone home-screen app keeps its own list, so paste the link inside it under My picks.
- Test: `node test/run.js` (needs Playwright).
