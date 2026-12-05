# Senior Citizen and PWD Discounts

The checkout supports multiple Senior Citizen (SC) and PWD cardholders on one order. Menu prices are treated as VAT-inclusive, as confirmed for this restaurant. Cashiers allocate the exact qualifying item quantities consumed by each cardholder. Delivery fees are not discountable.

## Database setup

For an existing database, apply `supabase/schema.sql` if it has not already been installed, then run `supabase/pwd_senior_discount_migration.sql` in the Supabase SQL Editor. The migration adds the discount fields and wraps the existing order-confirmation function so the saved order and payment use the backend-calculated payable total.

New databases can use `supabase/schema.sql` directly.

## Configure qualifying products

Existing products default to not discount-eligible. In Product Management, a Manager can enable **Eligible for Senior Citizen/PWD discounts** for qualifying food or drinks intended for the cardholder's exclusive use. The change requires the centralized Manager PIN. Do not mark alcohol, tobacco, or other non-qualifying products as eligible.

## Checkout workflow

Add one SC or PWD cardholder per valid ID. Enter the cardholder's name, ID type, and reference number, then assign the exact eligible item quantities consumed by that person. The same ID cannot be applied twice to one order, and allocated quantities cannot exceed the quantities ordered. The full reference is not stored; the saved transaction contains a masked suffix.

The backend reloads product prices and eligibility from the database, then calculates the order. The statutory 20% discount applies to the qualifying VAT-exclusive portion; VAT is removed only from that allocated portion. For example, a qualifying VAT-inclusive item priced at ₱112 has a ₱100 VAT-exclusive base and ₱12 VAT; one cardholder's 20% discount is ₱20, and the qualifying item contributes ₱80 to the payable total. Non-qualifying items remain at their menu price.

Valid statutory discounts do not require Manager PIN approval. Manual discount adjustments are not part of this checkout flow.

Receipts, order history, Sales and Reports, and CSV exports distinguish SC and PWD discount totals. Sales figures use the final payable transaction amount, so the discount is not counted as additional revenue.

## Tax and compliance note

Confirm the restaurant's menu eligibility rules, delivery-fee VAT treatment, and accounting/reporting treatment with its accountant. This implementation excludes delivery fees from the discount allocation; it does not determine whether a delivery fee is taxable under the restaurant's specific arrangement.
