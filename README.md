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

## Project layout

```
src/domain/   plain rules: no I/O, no HTTP
src/services/ business rules for the API, using domain rules and a repository
src/repositories/ data access only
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
