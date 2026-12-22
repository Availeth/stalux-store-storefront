-- Null follows shipment quantities (or the imported order's original status).
alter table commerce.orders
  add column fulfillment_override text
  check (fulfillment_override in (
    'not_fulfilled', 'processing', 'on_hold', 'fulfilled', 'partially_shipped',
    'shipped', 'delivered', 'canceled'
  ));
