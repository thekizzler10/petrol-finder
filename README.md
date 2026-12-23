# Petrol finder

Finds the petrol station in Victoria that costs least for the whole trip, counting your discounts and the fuel used to drive there and back.

- `site/` is the web page. Your location, discounts and car settings stay in your browser.
- `scripts/collect.mjs` saves one price snapshot a day into `site/data/`. The Servo Saver open data is about 24 hours old and has no history, so this builds one.
- `.github/workflows/collect.yml` runs the collection each morning and publishes the page.

## Setup

1. Make the repository public, then under Settings > Pages set the source to **GitHub Actions**.
2. Add the Servo Saver API key under Settings > Secrets and variables > Actions, as a secret named `FUEL_API_KEY`. Never commit it.
3. Run "Collect prices and publish" once from the Actions tab.

## Live prices (optional)

The app can check current prices with the Google Maps Places API (New). Create a key, restrict it to the published site's address and to that API, set a daily quota, then enter it in the app under Live prices. The key stays in that browser. Never commit it. Google's results are shown but not saved, as its terms require, so the price history uses only the government data. Each check uses up to five searches.

Prices you type in are kept on your device until the next 6am reset, when stations can set a new maximum. Prices seen before the last reset are ranked slightly lower because they may have gone up.

Run the tests with `npm test`. Only Unleaded 91 history is kept; set `FUELS` (for example `U91,P98`) on the collection step to keep more.

Fuel price data: Service Victoria, Servo Saver Public API. Not endorsed by the Victorian Government.
