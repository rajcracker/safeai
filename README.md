# Morning Signal

An operations dashboard for reviewing 30 days of request volume and failures across eight services.

## Run

With Node.js 20 or newer, run `npm start` and open [the dashboard](http://127.0.0.1:3000). No installation or credentials are required. Set `PORT` to use another port.

Run `npm test` to check cleanup, weighted metrics, reporting gaps, alert eligibility, and the HTTP endpoints.

## Deploy on Netlify

Connect this GitHub repository to a Netlify project and deploy from the repository root. Leave the build command blank. [netlify.toml](netlify.toml) publishes the `public/` directory and deploys the function that serves `/api/usage`. If the project was created through Netlify Drop, use a Git-connected deploy or the Netlify CLI so the API function is deployed with the page.

## Morning review

- Start with **Total requests**, **Failure rate**, and **Services to review**.
- Open a service from **Needs attention** to inspect its daily trend. The panel compares the latest seven days of the selected range with the seven days immediately before them.
- Use the service, inclusive date range, and service or team search controls to narrow the view. The reporting coverage count and hollow chart markers show where data is incomplete.

Failure rate is total failures divided by total requests. A service is flagged when its rate rises by at least 0.75 percentage points and each seven-day window has at least five reporting days and 1,000 requests. Those thresholds are demo defaults for prioritizing follow-up. Changes can reflect shifts in the mix of requests, especially on days with partial reporting.

## Data handling

No usage file accompanied the brief. [data/usage.json](data/usage.json) is a synthetic snapshot for November 7 through December 6, 2026. It contains no employer data.

- Trim dates and service IDs, lowercase service IDs, and parse unsigned integer strings as counts.
- Drop rows with impossible dates, unknown services, missing or invalid counts, or more failures than requests.
- Collapse identical service-day rows. When valid rows for the same service and date disagree, exclude that service-day because the source has no way to establish which count is authoritative.
- Keep missing service-days out of the math and count them against coverage. A valid zero-request row contributes to coverage and has no failure rate.

The bundled snapshot contains two invalid rows, one identical duplicate, one conflicting service-day, and two absent service-days.

## API

`GET /api/usage` returns the selected totals, coverage, daily series, per-service summaries, alerts, and data-quality counts. Optional query parameters are `service` (service ID), `from` and `to` (ISO dates), and `q` (case-insensitive service or team search). Filters combine, and the default range is the full snapshot.

Example request

```text
GET /api/usage?service=checkout&from=2026-11-23&to=2026-12-06
```
