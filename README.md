The Four Fours Game - I used to play this with my dad, miss him a lot

## The game

Make every whole number from 0 to 100 using exactly four 4s.

    0 = 44 − 44
    1 = 44 ÷ 44
    17 = 4 × 4 + 4 ÷ 4
    99 = 4 ÷ 4% − 4 ÷ 4

The page is a ruled notebook. Write a sum with four 4s and it goes on the line
for whatever it makes. Every different way you find for a number gets its own
line under it, and the page remembers all of them.

- **Your sums** are in blue ink, with a red tick.
- **Hints** come in three steps: whether it can be done, which operations one
  way uses, and finally a way pencilled in. A pencilled line only counts once
  you find a different way yourself.
- **What the keys do:** press and hold any key on the keypad, or rest the
  mouse on it, and a note says what it does, with an example. The "?" in the
  top corner opens "How to play", which explains every key in one place.
- **Past 100:** add lines at the foot of the page, 100 at a time, up to 1000.
- **House rules:** plus, minus, times, divide and brackets are always allowed.
  Joined 4s (44), decimals (.4), repeating decimals, powers, square roots,
  factorials, double factorials, subfactorials, percent and gamma can each be
  switched off for a harder game.
- **Sharing:** any sum can be shared as a link, a picture of its notebook line
  and plain text, from the "Share" beside it. Whoever opens the link sees the
  sum straight away and can write it on their own page. "Share my score" does
  the same for the total. A name is optional; if given, it travels in the link.
  Nothing is sent to a server: the number and the sum are in the address.
- **Your page is kept in the browser**, on that device only, with no account
  and no sync. Under "House rules", "Save my page to a file" makes a backup,
  and "Load a page from a file" adds a saved page to the one in front of you
  without removing anything. That is also how to carry a page from one device,
  or one address, to another.
- **Dirac mode** allows logarithms. With logs and square roots, any whole
  number can be made: stack that many square roots on a 4, then take two logs.
  It is off until you switch it on.

Typing works as you would expect: `*` and `x` for times, `/` for divide, `s` for
a square root, `g` for gamma, `l` for log, and `.4...` for a repeating decimal.
A log is written base first: `l4(4*4)` is log base 4 of 16.

## Running it

There is no build step and nothing to install. Serve the folder and open it:

    npm start

Then go to http://localhost:4444. (It needs a server, not a double-click on
`index.html`, because browsers only load JavaScript modules over http.)

Tests use Node's built-in runner:

    npm test

## Where it lives

Play it at [4444.isstiaung.me](https://4444.isstiaung.me/).

The site is plain static files, served by GitHub Pages straight from the
`main` branch (Settings → Pages → Deploy from a branch → `main`, folder
`/ (root)`). The `CNAME` file sets the address, which points at GitHub with a
`CNAME` DNS record for `4444` → `isstiaung.github.io`.

Search engines are invited in: `robots.txt` allows everything and points at
`sitemap.xml`, which lists the one page. The canonical link in `index.html`
tells them that a shared sum or score is that same page, not a page of its own.

`main` only changes through a pull request. Each one runs the tests, and they
must pass before it can be merged. Merging is what publishes the site.

Progress is saved in the browser, per address. A page filled in on
`localhost` does not follow you to the published site.

## How it is put together

    index.html          the page
    styles.css          the notebook
    src/parser.js       reads a sum into a tree
    src/evaluate.js     works a tree out exactly, and checks it against the rules
    src/solver.js       finds a way to make each number, for hints
    src/format.js       draws a sum the way it is written by hand
    src/guide.js        what each key does, for the notes and "How to play"
    src/store.js        what is saved in the browser
    src/share.js        share links and text, and reading a link someone sent
    src/picture.js      draws the shareable picture on a canvas
    src/app.js          the page's behaviour
    test/               tests for the parser, the arithmetic, the solver and share links

Nothing counts as a whole number because it rounds to one. Sums are worked
out with exact fractions, and roots and fractional powers are carried exactly
too, so √(4+4) × √(4+4) is 8 and (√(4!) + 4) × (√(4!) − 4) is 8, while near
misses such as 4^.4^44 (1.000000000000000004…) or a 4 under thirty square
roots are refused. A log is exact when it comes to a fraction. Anything the
arithmetic cannot follow, such as most other logs, is shown as an estimate and
never accepted. Every hint, every saved sum and every shared link is checked
by the same code that checks the player's own sums.

## Credits

- Dirac mode is named for Paul Dirac's way of making every number from four
  4s, as told in Numberphile's
  [The Four 4s](https://www.youtube.com/watch?v=Noo4lN-vSvw). The levels in
  house rules follow that video too.
- The puzzle itself: [Four fours](https://en.wikipedia.org/wiki/Four_fours) on
  Wikipedia.
- Handwriting is [Kalam](https://fonts.google.com/specimen/Kalam) by Indian
  Type Foundry; printed text is [Andika](https://fonts.google.com/specimen/Andika)
  by SIL International. Both are under the SIL Open Font License; the licence
  texts are in `fonts/`.

## Licence

The code is under the [MIT licence](LICENSE). The fonts keep their own, the SIL
Open Font License.
