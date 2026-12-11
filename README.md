# Polydle: the polynomial guessing game

A Wordle-style game for learning to classify polynomials. Students type a polynomial as a guess. The game checks it against a mystery polynomial feature by feature and graphs every guess.

**To play:** open `index.html` in any browser. There is nothing to install and no server is needed. It also works on GitHub Pages.

## What each guess is checked on

| Tile | What it checks |
|---|---|
| **Terms** | Number of terms after simplifying (monomial, binomial, trinomial, polynomial) |
| **Degree** | Degree and its name (constant, linear, quadratic, cubic, quartic, quintic, …) |
| **Leading coef.** | The leading coefficient. Yellow means the sign is right. |
| **End behavior** | Which way the left and right ends of the graph point (up or down) |
| **y-intercept** | The constant term, (0, c) |
| **x-intercepts** | Number of distinct real zeros |

🟩 green = match · 🟨 yellow = close · ⬜ gray = not close. ↑/↓ means the mystery value is higher or lower.

Tap any guess to see a full breakdown: standard form, the reason for its end behavior ("odd degree, negative leading coefficient…"), its intercepts and its turning points, plus a sentence for each tile comparing it with the mystery.

## Modes

- **Profile**: match all six features. Many different polynomials can win, which leads to good class discussions ("Is there another one that works?").
- **Exact**: find the exact polynomial. You also get a higher/lower hint for each coefficient.
- **Explore**: no mystery. Type any polynomial to see its analysis and graph, and compare up to 6 on one graph.

There are three difficulty levels: **Easy** (degree ≤ 2, 8 guesses), **Medium** (degree ≤ 3, 6 guesses) and **Hard** (degree ≤ 5, 6 guesses).

**Daily** puzzles are the same for everyone on a given day, so a class can compare results. Students can share their result as an emoji grid. **Practice** gives unlimited random puzzles.

## For teachers

Click 🍎 to create a link with your own mystery polynomial and guess limit. The polynomial is encoded in the link, so it isn't readable in the address bar. (It is obscured, not encrypted: a determined student could decode it.)

## Input the game understands

`3x^3 - 2x + 5`, `x² − 4`, `(x-1)(x+2)^2`, `2(x+1)x`, `1/2x^2 + x`, `f(x) = -x^4 + 3`

Every guess is simplified to standard form, and like terms are combined, before it is checked. Students get friendly messages for things that aren't polynomials, such as `x^-2`, `1/x` or `x^1.5`.

## Files

- `index.html`, `style.css`: the page
- `poly.js`: parsing, simplifying and classifying polynomials, and finding real roots and turning points
- `graph.js`: canvas graphing with end-behavior arrows
- `app.js`: game logic, daily/practice puzzles, stats, teacher links
- `tests/poly.test.js`: run with `node tests/poly.test.js`
