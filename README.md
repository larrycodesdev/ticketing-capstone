# Event Ticketing and Booking: Course Capstone

**Organizers publish events. Attendees buy tickets. Staff check people in with QR codes.**

A full-stack ticketing platform built over nine Build sessions, in plain JavaScript
(Node.js 22.13 or newer, no outside packages).

- What each Build delivers: [docs/milestones.md](docs/milestones.md) and `docs/build-N.md`
- The backlog and definition of done: [docs/user-stories.md](docs/user-stories.md)
- Every important AI prompt, and what was wrong with the answer: [docs/ai-log.md](docs/ai-log.md)

## Run it

```bash
node --version     # v22.13.0 or higher
npm run demo       # Build 1: the booking story in the terminal
npm run benchmark  # Build 1: Map.get versus Array.find
npm test           # Build 2 onwards: every automated test
npm start          # Build 3 onwards: http://localhost:3000 (PORT to change it)
```

There is nothing to `npm install`: the project uses no outside packages.

## The API

`npm start`, then follow [docs/api-examples.md](docs/api-examples.md): every call with `curl`, in the order create, publish, book, pay.

## SQLite and the last ticket (Build 5)

```bash
npm run seed       # once: adds 5 published events to data/ticketing.db
npm start          # the API keeps its data after a restart
npm run oversell   # 50 people try to book the last seat at the same moment
```

`npm run oversell` runs the race twice. The Build 4 way (read the tier, check in JavaScript, then save) lets all 50 through, and the `sold` column still says 10 of 10. The Build 5 way takes the seats in one statement, `UPDATE ticket_tiers SET sold = sold + ? WHERE id = ? AND sold + ? <= capacity`, and only the request that changed a row gets the seat: 1 succeeds, 49 get `SOLD_OUT`. `test/oversell.test.js` proves it, and fails if the fix is removed.

The database file is `data/ticketing.db` (set `DATABASE_PATH` to use another). Delete `data/` to start again. The constraints are in `src/db/schema.sql`.

## The website (Build 6)

`npm start`, then open http://localhost:3000. Plain HTML, CSS and JavaScript (ES modules, no framework, no build step).
Pages get all their data through `public/js/api.js`; in Build 6 it answers from `public/js/mockData.js`.
Test cards: `4242 4242 4242 4242` is approved, `4000 0000 0000 0002` is declined. The card number never leaves the browser.

## Accounts and roles (Build 7)

```bash
cp .env.example .env   # then set AUTH_SECRET (the command to make one is in the file)
npm run seed           # adds demo accounts: organizer@example.com, attendee@example.com, staff@example.com
npm start
```

Sign up at http://localhost:3000/login.html as an attendee, an organizer or staff. Passwords are stored only as scrypt hashes; the API returns a signed HS256 token that the website sends as `Authorization: Bearer <token>`. Every role and ownership check happens on the server.

| Role | Pages |
|---|---|
| Attendee | What's on, event, checkout, My tickets |
| Organizer | My events: create, edit, add ticket types, publish, see bookings for their own events |
| Staff | Check-in (Build 9) |

## Project layout

```
src/domain/   plain rules: no I/O, no HTTP
src/services/ business rules for the API, using domain rules and a repository
src/repositories/ data access only (SQLite)
src/db/       SQLite schema (constraints), migrations and the connection
src/lib/      outside services, such as the mock payment gateway
src/http/     router, routes and HTTP server: translation only
scripts/      things you run by hand
public/       the website (static files)
test/         automated tests (node:test), one per acceptance criterion
docs/         milestones, user stories, architecture and the AI log
```

## Rules of the road

- Work on a branch called `build-N`, open a pull request, merge to `main`. Never push straight to `main`.
- Never commit secrets, passwords or `.env` files.
- Money is stored as whole numbers of the smallest unit (kobo or cents), never as decimals.
- We are responsible for every line, including the lines the AI wrote.
