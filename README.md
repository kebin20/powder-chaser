# Powder Chaser

<img src="public/icons/icon-alpine-192.png" alt="Powder Chaser outlined alpine mountain icon" width="80" height="80" />

A calmer way to choose your next powder day in Japan. Compare overnight snowfall across three weather models, see a clear **Go / Maybe / Skip** recommendation, and check the evidence when a trip is borderline.

| Environment | Preview | Source branch |
| --- | --- | --- |
| Live app | [Open Powder Chaser](https://kebin20.github.io/powder-chaser/) | [`main`](https://github.com/kebin20/powder-chaser/tree/main) |
| Staging | [Open staging demo](https://kebin20.github.io/powder-chaser/staging/) | [`staging`](https://github.com/kebin20/powder-chaser/tree/staging) |

The deployment environment and forecast mode are separate: both previews start with live forecasts and offer a clearly labelled Winter Demo in Preferences. Live and staging keep separate browser preferences and favourite resorts.

## Features

- Calm Alpine design with two **static 2D hero cards**: snowfall conditions and a snow-depth illustration. Swipe or use the carousel buttons; there is no animation or automatic rotation.
- Today until 11:00 JST, plus the next two ski mornings, with upper and base forecasts.
- The first hero shows Go, Maybe or Skip alongside powder potential and access. The forecast shows changes in the three-model median since your previous check for the same date, mountain and elevation.
- A compact snow card with officially reported depth where available, the station and timestamp, and the overnight fresh snow forecast.
- Forecast details show the model and conditions breakdown by default, with forecast confidence available on demand.
- A separate snow-depth history chart comparing five or ten completed winters, with selectable seasons and a date-by-date depth inspector. Estimates are clearly labelled and are not resort or piste measurements.
- Eleven selectable Winter Demo scenarios for testing powder, rain, wind, closures, missing/outdated data and connection failures before winter.
- A personal minimum-snowfall threshold and favourite resorts saved in your browser.
- A searchable Japan catalogue of 520 downhill areas across 35 prefectures, with English/Japanese names, aliases, and prefecture filters.
- An on-demand snowfall-history view: published Grand Hirafu snowfall totals where verified, and clearly labelled ERA5 snowfall estimates elsewhere, with five/ten winter charts and source details.
- Favorites compares six resorts per page. A best pick highlights promising options. Choose **Compare all** to include additional pages.
- Search by resort or region, save a personal shortlist, and compare available mornings in Plan a trip.
- Outlined alpine favicon, Apple home-screen icon, web app manifest, and an offline app shell.
- A wider desktop dashboard with the hero and forecast summary alongside each other, while phones retain the compact layout.

The eight curated starter resorts are Akakura Kanko, Kagura, Hakuba Happo-one, Nozawa Onsen, Madarao Mountain, Niseko Grand Hirafu, Rusutsu, and Furano. The full searchable catalogue contains 520 Japan downhill areas. Coordinates and elevations are representative forecast sampling points or mapped estimates, not exact lift or observation-station locations.

## Data: sample vs live

**Live forecasts are the default.** The upgrade switches the old automatically saved demo setting to live once, preserving favourites, resort, elevation and threshold. Choosing Winter Demo explicitly afterwards remains saved.

**Winter Demo**, available in Preferences, provides eleven selectable fictional scenarios so the UI and decision rules can be explored at any time of year. Original resort examples cover the eight starter resorts; explicit test scenarios also work at other catalogue resorts and are not specific predictions for those locations. Forecasts, snowfall reports, snow depth and lift operations are illustrative. A visible banner on every view names the scenario and offers **Return to live**. Scenario, threshold, elevation and favourite choices stay in this browser. Displaying fictional conditions against an upcoming date does not make them a real forecast. See [winter testing](docs/winter-testing.md) for the scenarios and expected results.

**Live mode** requests three explicitly selected models through [Open-Meteo](https://open-meteo.com/en/docs): JMA MSM (`jma_msm`), ECMWF IFS (`ecmwf_ifs025`), and GFS (`gfs_global`). These are model forecasts provided through one aggregator; they are not Yahoo Weather, tenki.jp, or Weathernews feeds. No API key is needed for this initial non-commercial demo. Review [Open-Meteo's terms](https://open-meteo.com/en/terms) before commercial use or larger-scale deployment.

All three models use the same resort coordinate, selected elevation, and **18:00 the previous evening to 08:00 on the selected ski morning, JST**. Hourly snowfall is summed over that window. The middle forecast is the typical estimate; the smallest and largest values show model disagreement, not a probability interval. Missing or incomplete windows remain unknown instead of becoming zero.

The collector checks snow or lift boards for Rusutsu, Madarao, Niseko Grand Hirafu, Hakuba Happo-one and Nozawa Onsen. Yearless Madarao readings stay separate from current conditions. The Forecast card shows total snow depth where a dated station reading is available and labels older observations **Past report**. Trip-date access still requires verification for the selected ski morning. See [report sources and collection](docs/resort-reports.md).

Model grids cannot resolve every slope or local snowfall effect. JMA snowfall here is Open-Meteo's derived estimate, and selecting a mountain elevation does not turn the forecast into a measured upper-slope report. Retrieval timestamps describe when the app fetched data, not the model's issue time. See the [JMA](https://open-meteo.com/en/docs/jma-api), [ECMWF](https://open-meteo.com/en/docs/ecmwf-api), and [GFS](https://open-meteo.com/en/docs/gfs-api) source documentation.

## How the recommendation works

The recommendation is a transparent starting heuristic. It considers model agreement, the chosen snowfall threshold, temperature, rain, wind, data freshness, and verified access for the ski date.

- **Go:** all three forecasts meet the threshold, agree closely enough, conditions support snow, and relevant terrain is confirmed open for the selected date.
- **Maybe:** forecasts disagree, data is incomplete or old, rain/wind could matter, or lift and terrain access is unverified.
- **Skip:** all three forecasts fall below the threshold, or relevant terrain is confirmed closed for the selected date.

The **powder outlook** separately shows **Promising / Borderline / Low / Unknown**, based on fresh, complete model data, snowfall, temperature, rain and wind. The **trip-date access** signal shows whether relevant terrain is confirmed open, held, closed or awaiting confirmation for the selected date. Weather concerns remain visible even when access is unconfirmed. These signals appear on Forecast, Favorites and Plan a trip; their status is separate from the overall Go / Maybe / Skip.

For **Today**, automatic access requires a recent Rusutsu report showing open lifts and trails. You can also confirm your own lift and terrain check for today. This stays in the current tab for up to 90 minutes at the selected resort and elevation. A reported same-day hold or closure takes priority. Future dates stay unconfirmed. Confidence describes forecast agreement and completeness; it is not a calibrated chance of powder, an assessment of avalanche danger, or a guarantee of untracked snow. The exact rules live in [`src/lib/decision.ts`](src/lib/decision.ts).

## Run locally

Use **Node.js 24** and npm. `.nvmrc` and `.node-version` specify the development version.

```sh
git clone https://github.com/kebin20/powder-chaser.git
cd powder-chaser
npm ci
npm run dev
```

Open the local URL printed by Vite. For a production build:

```sh
npm run check
npm test
npm run build
npm run preview
```

| Command | Purpose |
| --- | --- |
| `npm run dev` | Local development with fast refresh |
| `npm run check` | TypeScript validation |
| `npm test` | Forecast, history, catalogue, recommendation, and service-worker tests |
| `npm run test:watch` | Re-run tests while developing |
| `npm run build` | Type-check, compile, and stamp the service worker release |
| `npm run preview` | Serve the compiled app locally |
| `npm run icons` | Regenerate PNG/ICO icons from the original SVG |
| `npm run images` | Reproduce the legacy WebP assets from the original PNGs; current SVGs are authored sources |
| `npm run reports:refresh` | Collect supported official reports into the local public data file |
| `npm run catalogue:import` | Refresh the licensed Japan ski-area catalogue from OpenSkiData |

Optional build configuration is documented in [`.env.example`](.env.example):

| Variable | Local | Live build | Staging build |
| --- | --- | --- | --- |
| `VITE_BASE_PATH` | `/` | `/powder-chaser/` | `/powder-chaser/staging/` |
| `VITE_APP_ENV` | `development` | `production` | `staging` |

Vite exposes `VITE_` variables to visitors. Future licensed API credentials belong in a server, not in these values or this public repository.

## Performance and layout

The two static hero illustrations are now small, authored SVG drawings: **2,812 bytes combined**, down from **53,450 bytes** for the previous WebP pair (**94.7% smaller**). They retain the alpine colours, composition and dimensions, stay sharp at high display densities, and contain no animation, scripts or external resources. Vite publishes them with content-hashed URLs. Earlier PNG/WebP files remain as compatibility and source assets; the current UI uses the SVGs.

The build records every compiled asset for the service worker, including images and any deferred chunks, and deduplicates entry-point URLs before precaching. Known assets in the current release are served from the cache first. Live and staging keep separate offline caches, and the worker bypasses external weather requests.

Today uses a separate 14-hour request. Partial forecasts expire after three minutes and empty windows can be retried immediately. Refresh invalidates only the active weather request and the shared resort report. Live forecasting shares one bounded **38-hour provider response** across both upcoming ski mornings for the same resort, elevation, and Japan query date. It requests only the hourly readings needed for the two overnight windows, instead of all 72 hours of a three-day response. The **45-minute cache for complete responses** holds at most **32 responses** and does not reuse a previous Japan query day's entry after midnight. Concurrent views share a request; cancelling one view does not cancel another view's forecast. Browser-cache hydration runs once per app load, and only complete, validated responses for all requested mornings persist. Saved forecasts retain their original retrieval time. Live and staging use separate weather-cache keys. Failed loads retry once when the connection returns, and resuming the app updates the ski dates immediately after Japan midnight.

Desktop screens use a wider main panel with larger text, a taller hero, and side-by-side forecast and planning cards. Mobile keeps its compact hero and bottom navigation and does not build the hidden desktop catalogue. The sidebar mounts when the viewport crosses the desktop breakpoint. Keyboard users can skip to the main content; settings are labelled, and each view has one visible main heading.

Phones start with eight curated mountains. The full catalogue loads for search, a saved imported resort, or desktop navigation. The service worker also caches it in the background after page load for offline access. Production builds losslessly pack repeated fields and validate a complete roundtrip against the canonical JSON. All names, Japanese aliases, coordinates, heights, source links and saved IDs are retained. The search index is created only when a nonempty query needs it. React has a separate stable runtime chunk so app-only updates can reuse it. The history view is a separate JavaScript chunk and only requests archive data after it is opened. Catalogue lists show 24 rows at a time and search the full local dataset. The closed resort chooser does not render its result rows. A cached ten-winter history can serve its complete five-winter subset without another archive request. See the [0.1.2 performance audit](docs/performance.md) for its benchmark conditions and results; the expanded catalogue and history feature were added after that benchmark. The [0.1.5 reliability audit](docs/audit-0.1.5.md) and [0.1.7 startup audit](docs/audit-0.1.7.md) document later changes, measurements and conditions. Asset sizes describe downloaded files, not a guaranteed page-load time on every connection.

## Development and previews

```text
codex/feature-name ──PR──▶ staging ──promotion PR──▶ main
                            │                         │
                       staging preview             live app
```

Create feature branches from `staging`, open pull requests into `staging`, review the staging preview, then promote `staging` to `main` with a pull request. See [CONTRIBUTING.md](CONTRIBUTING.md) for the commands and review checklist.

CI installs locked dependencies, type-checks, runs tests, and builds pull requests and pushes to either environment branch. The Pages deployment workflow checks out **main and staging separately**, validates and builds each, and publishes one artifact: main at the site root and staging under `/staging/`. A staging push always builds live from main. A failed build keeps the last successful deployment online, and deployments are serialized to avoid overwriting each other.

The workflow uses GitHub's standard token with Pages/OIDC permissions; it requires no deployment secret. GitHub Pages uses the **GitHub Actions** publishing source, and the `github-pages` environment must permit deployments triggered by both `main` and `staging`. Pull requests run CI and do not deploy. See [GitHub's Pages workflow documentation](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages).

Both branches must exist before the first deployment. If a bootstrap push does not create a run, open **Actions → Deploy live and staging → Run workflow** on `main`. This publishes the same paired artifact as an automatic deployment.

If a pull request's CI run is missing, open **Actions → CI → Run workflow** and select that pull request's **head branch**. After validation completes, the manual result reporter publishes its actual success or failure as a `validate` commit status for the tested SHA, linking to the run's logs. GitHub does not evaluate manual workflow job checks for PR branch protection, so this status carries the verified outcome; see [GitHub's required-check documentation](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks). A new commit needs a new run. If a manual run fails, rerun manual CI after resolving the failure so its status is updated.

## Add to an iPhone home screen

1. Open the [live app](https://kebin20.github.io/powder-chaser/) in Chrome on your iPhone.
2. Tap **Share** beside the address bar, then **Add to Home Screen**.
3. Confirm the name and tap **Add**.

The app supplies an opaque **180 × 180 Apple touch icon**, 192/512 px web-app icons, maskable variants, and a standalone manifest. These assets use environment-relative paths, so live and staging each install with the correct URL. The staging installation is named **Powder Staging** to help distinguish it on your home screen. See [Google's Chrome iOS instructions](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DiOS&hl=en).

The service worker precaches the static shell and compiled app assets, with separate caches for live and staging. It serves known release assets from the cache first and does not cache weather responses. Runtime cache failures do not discard a successful network download. Offline access can reopen the interface; it cannot retrieve a current forecast. Close existing app tabs and reopen after an update so a waiting service worker can activate.

## Project map

```text
src/
  App.tsx                 Resort dashboard and interactions
  main.tsx                App entry and service worker registration
  data/                   Licensed Japan catalogue, curated resorts, sample fixtures
  components/             Forecast signals, comparisons, reports and lazy history
  assets/                 Static SVG hero artwork and legacy WebP sources
  lib/                    Japan dates, snapshots, recommendation and forecast logic
  types.ts                Shared data contracts
public/
  icons/                  Original SVG, favicon, Apple and manifest icons
  manifest.webmanifest    Home-screen app metadata
  sw.js                   Static-shell service worker
scripts/
  generate-icons.mjs      Reproducible icon generation with Sharp
  optimize-images.mjs     Reproducible WebP generation from original hero PNGs
  stamp-build.mjs         Release-specific offline cache identifier
  catalogue-build.ts      Lossless production catalogue compaction
  import-japan-resorts.mjs Reproducible licensed catalogue import
docs/
  performance.md          Earlier performance benchmark conditions and results
  audit-0.1.5.md           Reliability fixes and measured improvements
  audit-0.1.7.md           Startup size, paint and browser validation
  resort-catalogue.md      Catalogue coverage, sources, licence and import
  history.md              Resort records, estimate method and cache behaviour
  resort-reports.md        Morning report sources, timestamps and collection
.github/
  workflows/              CI and paired live/staging Pages deployment
  ISSUE_TEMPLATE/         Bug reports and feature requests
tests/                    Behavioral tests
```

## Resort catalogue and snow history

Use **Find a resort**, search in English or Japanese, or filter by prefecture. Tap the star to add an area to **Favorites**. The catalogue includes all named Japan downhill areas available in the selected OpenSkiData snapshot, plus a separate Grand Hirafu sampling location. It is not a guarantee that every operating ski resort is mapped. Closed/planned areas are excluded where the source identifies them; six retained areas have unknown catalogue operating status. A mapped status does not confirm lift access on a trip date. See [catalogue coverage, provenance, and licensing](docs/resort-catalogue.md).

The existing eight curated IDs are retained, so saved favourites survive the expansion. Favourites are stored on this browser; there is no account or cross-device synchronisation. New areas use live forecasts rather than inheriting a fictional resort report. Missing terrain heights use the provider’s default location grid and are labelled **Resort area**. Missing official websites link to the source map listing.

**Snowfall history** and **Snow depth history** open separate, lazily loaded views. Snowfall history shows published Grand Hirafu seasonal totals where verified, and clearly labelled ERA5 fresh-snowfall estimates elsewhere; partial resort records and missing years remain visible. Snow depth history compares daily **09:00 JST** ERA5-Land snowpack estimates across five or ten completed winters. Select winters and inspect the same date across each season. ERA5-Land is an approximately 11 km reanalysis grid, may overestimate snow depth, and is not a resort or piste measurement. Verified Grand Hirafu archive totals describe cumulative snowfall rather than daily depth, so they remain separate. See [history data and methodology](docs/history.md).

## Next steps

Expand verified official report coverage and licensed Japanese forecast feeds, improve catalogue coverage and historical records, and collect comparable observations to evaluate forecast accuracy. Historical forecast replay, forecast-change indicators and quiet personalised powder alerts are future work. Winter Demo validates behaviour; it does not establish powder accuracy.

## Changelog

<details>
<summary>0.1.14 · 5 November 2026 · Compare winter snow depth</summary>

- Replaced the Snow report shortcut with a snow-depth history chart for comparing past winters. The chart distinguishes ERA5-Land estimates from resort measurements, allows five or ten winter seasons, and supports inspecting corresponding dates.
- Kept the original snowfall-history records and source details available separately.

[Open the full changelog](CHANGELOG.md).

</details>

<details>
<summary>0.1.13 · 5 November 2026 · A quieter forecast and resort snow report</summary>

- Moved model comparisons, confidence details, temperature and wind into optional details.
- Added a separate resort snow report with station, reporting time, 24-hour snow, total depth and official links. A short note clarifies that station readings can vary between pistes.
- Put paired snow history and snow report buttons under the main forecast.

[Open the full changelog](CHANGELOG.md).

</details>

<details>
<summary>0.1.12 · 4 November 2026 · Clearer forecast hierarchy</summary>

- Clearer separation between forecast values, section headings, supporting text, and metadata through a tighter type scale, stronger headings, and improved line spacing.
- The existing restrained palette and serif/sans-serif pairing remain.

[Open the full changelog](CHANGELOG.md).

</details>

<details>
<summary>0.1.11 · 4 November 2026 · App version in Preferences</summary>

- Find the current app version at the bottom of Preferences. It is read from the package version so it stays in sync with releases.

[Open the full changelog](CHANGELOG.md).

</details>

<details>
<summary>0.1.10 · 4 November 2026 · Clear of the mobile navigation</summary>

- Mobile pages reserve scroll space for the fixed bottom tabs and the iPhone home-indicator area, keeping the forecast disclosure and expanded report reachable.

[Open the full changelog](CHANGELOG.md).

</details>

<details>
<summary>0.1.9 · 3 November 2026 · A clearer forecast screen</summary>

- Removed the redundant note below the forecast while keeping the fictional Winter Demo banner visible.
- Moved the app identity to the top brand and removed footer credits from the main view; source attributions remain in the resort finder.
- Made **Forecast details & resort report** easier to distinguish.

[Open the full changelog](CHANGELOG.md).

</details>

<details>
<summary>0.1.8 · 21 October 2026 · Test winter decisions</summary>

- Eleven selectable fictional winter scenarios, with a clear return to live forecasts.
- Separate powder outlook and trip-date access on Forecast, Favorites and Plan a trip.
- Verified Happo-one depth and Nozawa lift sources, preserving their original dates and limitations.

[Open the full changelog](CHANGELOG.md) · [Winter testing guide](docs/winter-testing.md).

</details>

<details>
<summary>0.1.7 · 20 October 2026 · Lighter startup</summary>

- Smaller static SVG hero artwork and losslessly compacted catalogue delivery.
- Mobile skips the hidden desktop list; search indexing happens on first use.
- A stable React runtime cache and leaner, validated forecast-cache hydration.
- Full search, saved resorts, reports, history and offline features retained.

[Open the full changelog](CHANGELOG.md). Detailed releases are collapsible so this README stays easy to scan.

</details>
