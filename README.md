
# **World Explorer — a living atlas**

> **Status:** complete small project. **Live link:** no public URL recorded in this repo; treat as not deployed yet.

A photoreal Earth, lit by the real position of the sun, that unrolls into a flat map. Point at a country or state to name it, tap it to read what the open internet knows about it. No accounts, no API keys, no server.

| | |
|---|---|
| ![The globe](Images/globe.jpg) | ![India with its states](Images/india.jpg) |
| ![Income per person as terrain](Images/data-view.jpg) | ![City lights at night](Images/night.jpg) |

## What it does

- **One planet, two shapes.** Globe and flat map are one continuous surface; press `M` to unroll it.
- **Real day and night.** The terminator and city lights follow the current time; the sun control scrubs through 24 hours.
- **Countries, states, districts.** 248 countries and territories, state or province maps for 211 of them, and India's 28 states and 8 union territories (with current districts fetched live), using India's official boundary.
- **Live dossiers.** Summary and full article sections, local time, weather and air quality, currency rate, holidays, World Bank trends with world ranks, World Heritage sites, photographs, current leaders, emblem, anthem, local radio, recent earthquakes and books.
- **Data terrain.** Repaint and raise every country by a World Bank measure and play through the years.
- **Compare.** Up to three countries with outlines at true relative size.
- **Layers.** Earthquakes, storms and fires, the space station, clouds, political colours.
- **Find it.** A quick geography game.
- Search (`/` or `Ctrl K`), shareable links, keyboard control, phone layout, works offline on a return visit.

## Run it

Needs Node 22 or newer.

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests
npm run build      # typecheck and build into dist/
npm run preview    # serve the build
npm run data       # rebuild public/data from the open sources
npm run textures   # re-encode the Earth images (needs ffmpeg)
```

## Deploy

It is a static site: no server, no environment variables, no keys. Commit everything Git shows (including `public/`), push, then import the repository in Vercel; `vercel.json` already sets the build command and output folder. Any other static host works too: run `npm run build` and upload `dist/`. The app expects to be served from the root of its domain.

## Staying smooth

- The globe redraws only when something changes, and lowers its resolution on its own when a device cannot keep up.
- Phones and low-memory devices get smaller Earth images and lighter geometry.
- Detail (coastlines, raised terrain, political colours) is loaded or switched on only when it can be seen.

## How it is put together

| Path | Contents |
|---|---|
| `src/globe/` | Three.js engine: the unroll projection, shaders, picking, labels and markers |
| `src/live/` | Keyless clients for the open APIs, with caching and timeouts |
| `src/ui/` | Panels, search, data view, comparison, controls |
| `src/lib/types.ts` | The contract between the data pipeline, the live layer and the UI |
| `scripts/` | Builds `public/data` from the raw open datasets |

## Data and imagery

Bundled: [Natural Earth](https://www.naturalearthdata.com/) (public domain, India point of view), [India state boundaries](https://github.com/datameet/maps/tree/master/States) by the [DataMeet India community](http://datameet.org/) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), simplified and matched to the world border), country facts from [mledoze/countries](https://github.com/mledoze/countries) (ODbL), Earth textures from the [three-globe](https://github.com/vasturiano/three-globe) examples (NASA imagery; the licence of each file has not been checked).

Fetched live in the browser: Wikipedia and Wikimedia Commons, Wikidata, World Bank, Open-Meteo, currency-api, Nager.Date, USGS, Radio Browser, NASA EONET, wheretheiss.at, Open Library, flagcdn. Each panel links its source. Figures can lag or be wrong at the source.

## License

Code: [MIT](https://choosealicense.com/licenses/mit/). Data and imagery keep the licences of their sources.
