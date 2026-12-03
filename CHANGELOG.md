# Changelog

## 1.1.0

- The 12-month profit chart groups sales and forecasts by calendar month.
- Review net return on cost and time to sell in recent activity, history and trade details. Completed sales include both metrics in CSV exports. Trade details show up to three previous sales of the same item.
- Confirm the actual prices and sale date before completing a sale. New sale records preserve the fee settings used to calculate their returns.
- Database writes wait for transaction completion. New trade IDs and records are saved together. Offline fallback serves the app shell for navigation requests.
- Fixed fees use the stored cent amount directly.
