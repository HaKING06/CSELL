# Changelog

## 1.2.1

- The sales queue fits complete rows to the available panel height and adapts to the viewport when stacked.
- Ready and locked tabs support keyboard navigation and an empty state for either filter.

## 1.2.0

- The dashboard separates purchases and their recorded profit targets from net profit on completed sales. Inactive periods are visible in the calendar and summary.
- Switch between trade activity and cumulative profit, and inspect individual periods by mouse, keyboard or touch.

## 1.1.1

- The dashboard charts cumulative realized profit for the selected period. Estimated profit stays in the open-trades summary.
- Existing backups use their original sale dates and amounts without a data migration.

## 1.1.0

- The 12-month profit chart groups sales and forecasts by calendar month.
- Review net return on cost and time to sell in recent activity, history and trade details. Completed sales include both metrics in CSV exports. Trade details show up to three previous sales of the same item.
- Confirm the actual prices and sale date before completing a sale. New sale records preserve the fee settings used to calculate their returns.
- Database writes wait for transaction completion. New trade IDs and records are saved together. Offline fallback serves the app shell for navigation requests.
- Fixed fees use the stored cent amount directly.
