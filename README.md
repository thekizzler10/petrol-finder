# Petrol finder

Tracks petrol price cycles in Victoria. It shows whether prices are near their recent low or high, and which nearby stations were cheapest after your discounts and the drive.

- `site/` is the web page. Your location, discounts and car settings stay in your browser.
- `scripts/collect.mjs` saves one price snapshot a day into `site/data/`. The Servo Saver open data is about 24 hours old and has no history, so this builds one.
- `.github/workflows/collect.yml` runs the collection each morning and publishes the page.

## Setup

1. Make the repository public, then under Settings > Pages set the source to **GitHub Actions**.
2. Add the Servo Saver API key under Settings > Secrets and variables > Actions, as a secret named `FUEL_API_KEY`. Never commit it.
3. Run "Collect prices and publish" once from the Actions tab.

Run the tests with `npm test`. Only Unleaded 91 history is kept; set `FUELS` (for example `U91,P98`) on the collection step to keep more.

Fuel price data: Service Victoria, Servo Saver Public API. Not endorsed by the Victorian Government.
