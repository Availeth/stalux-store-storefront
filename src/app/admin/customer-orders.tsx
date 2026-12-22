import { randomUUID } from "node:crypto"
import {
  ArchiveBox,
  ArrowRightMini,
  Envelope,
  Phone,
  TruckFast,
} from "@medusajs/icons"
import Link from "next/link"
import {
  readAdminOrder,
  type listAdminOrders,
} from "@lib/commerce/admin-orders"
import type { Order, Refund } from "@lib/commerce/orders"
import type { Address } from "@lib/commerce/shippo"
import { fulfillmentLabel } from "@lib/commerce/fulfillment"
import PayPal from "@modules/common/icons/paypal"
import { adminLink, money, PageHeading, pretty, StatusBadge } from "./admin-ui"
import { FulfillmentControl } from "./fulfillment-control"
import { Form, Input, ProductPhoto } from "./forms"
import styles from "./admin.module.css"
import css from "./customer-orders.module.css"

type Details = NonNullable<Awaited<ReturnType<typeof readAdminOrder>>>
const date = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeZone: "UTC",
})
const dateTime = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "medium",
  timeZone: "UTC",
})
const timestamp = (value: Date) => dateTime.format(value) + " UTC"

export function RefundPanel({
  orderRecord,
  refunds,
}: {
  orderRecord: Order
  refunds: Refund[]
}) {
  const refundBalance =
    Number(orderRecord.total_cents) -
    refunds
      .filter((refund) => refund.status !== "failed")
      .reduce((sum, refund) => sum + Number(refund.amount_cents), 0)
  const canRefund = Boolean(
    orderRecord.capture_id &&
      ["paid", "partially_refunded"].includes(orderRecord.status)
  )
  return (
    <div className={styles.panel}>
      <h2>Customer refunds</h2>
      {canRefund ? (
        <p>
          Available to refund <strong>{money(refundBalance)}</strong>
        </p>
      ) : (
        <p>No refunds available.</p>
      )}
      {refunds.map((refund) => (
        <div key={refund.id} className={styles.row}>
          <p>
            {money(refund.amount_cents)} · {pretty(refund.status)} ·{" "}
            {refund.reason}
            <small className={css.secondary}>
              {timestamp(refund.created_at)}{" "}
              {refund.provider_id && ` · ${refund.provider_id}`}
            </small>
          </p>
          {canRefund && refund.status === "requested" && (
            <Form action="refund" id={orderRecord.id}>
              <input type="hidden" name="refund_id" value={refund.id} />
              <input
                type="hidden"
                name="amount"
                value={(Number(refund.amount_cents) / 100).toFixed(2)}
              />
              <input type="hidden" name="reason" value={refund.reason} />
              <button>Retry this refund</button>
            </Form>
          )}
        </div>
      ))}
      {canRefund && refundBalance > 0 && (
        <details className={styles.originOverride}>
          <summary>Issue a refund</summary>
          <Form action="refund" id={orderRecord.id}>
            <input type="hidden" name="refund_id" value={randomUUID()} />
            <div className={styles.grid}>
              <Input label="Refund amount (USD)" name="amount" required />
              <Input label="Reason" name="reason" required />
            </div>
            <button>Issue PayPal refund</button>
          </Form>
        </details>
      )}
    </div>
  )
}

function FulfillmentBadge({ status }: { status: string }) {
  return <StatusBadge status={status} label={fulfillmentLabel(status)} />
}

export function OrderList({
  orders,
}: {
  orders: Awaited<ReturnType<typeof listAdminOrders>>
}) {
  return (
    <div className={css.list}>
      <div className={css.columns} aria-hidden="true">
        <span>Order</span>
        <span>Customer</span>
        <span>Payment</span>
        <span>Fulfillment</span>
        <span className={css.amount}>Total</span>
      </div>
      {orders.map((order) => (
        <Link
          key={order.id}
          className={css.orderRow}
          href={adminLink("orders", order.id)}
        >
          <span>
            <strong>#{order.number}</strong>
            <span className={css.secondary}>{date.format(order.date)}</span>
          </span>
          <span className={css.customer}>
            {order.name && <b>{order.name}</b>}
            <span className={order.name ? css.secondary : undefined}>
              {order.email}
            </span>
          </span>
          <span>
            <span className="sr-only">Payment </span>
            <StatusBadge status={order.payment} />
          </span>
          <span>
            <span className="sr-only">Fulfillment </span>
            <FulfillmentBadge status={order.fulfillment} />
            {order.manual && <small className={css.secondary}>Manual</small>}
          </span>
          <b className={css.amount}>{money(order.total)}</b>
          <span className={css.view}>
            View order <ArrowRightMini aria-hidden="true" />
          </span>
        </Link>
      ))}
    </div>
  )
}

function OrderSummary({ order, receipt }: Details) {
  const { items, subtotal, discount, shippingCost, tax } = receipt
  const units = items.reduce((sum, item) => sum + item.quantity, 0)
  return (
    <section className={styles.panel}>
      <div className={css.heading}>
        <h2>Order summary</h2>
        {units > 0 && (
          <span className={css.secondary}>
            {units} {units === 1 ? "item" : "items"}
          </span>
        )}
      </div>
      {!items.length && <p>Item details unavailable for this order.</p>}
      {items.map((item) => (
        <div className={css.line} key={item.id}>
          <div className={css.thumb}>
            {item.thumbnail ? (
              <ProductPhoto url={item.thumbnail} alt="" />
            ) : (
              <ArchiveBox aria-hidden="true" />
            )}
          </div>
          <div>
            <b>{item.title}</b>
            {item.variant &&
              item.variant !== item.title &&
              item.variant !== item.part && (
                <span className={css.secondary}>Variant · {item.variant}</span>
              )}
            {item.part && (
              <span className={css.secondary}>
                Part no. <code>{item.part}</code>
              </span>
            )}
            {item.supplier && (
              <span className={css.secondary}>{item.supplier}</span>
            )}
            {receipt.methods.length > 1 && item.service && (
              <span className={css.secondary}>{item.service}</span>
            )}
          </div>
          <div className={css.amount}>
            <span className={css.secondary}>
              {item.quantity}
              {item.unit != null && ` × ${money(item.unit)}`}
            </span>
            {item.total != null && <b>{money(item.total)}</b>}
          </div>
        </div>
      ))}
      <dl className={css.totals}>
        {subtotal != null && (
          <div>
            <dt>Subtotal</dt>
            <dd>{money(subtotal)}</dd>
          </div>
        )}
        {!!discount && (
          <div>
            <dt>Discount</dt>
            <dd>−{money(discount)}</dd>
          </div>
        )}
        {shippingCost != null && (
          <div>
            <dt>Shipping</dt>
            <dd>{money(shippingCost)}</dd>
          </div>
        )}
        {tax != null && (
          <div>
            <dt>Tax</dt>
            <dd>{money(tax)}</dd>
          </div>
        )}
        <div className={css.total}>
          <dt>
            Order total <small>USD</small>
          </dt>
          <dd>{money(order.total_cents)}</dd>
        </div>
      </dl>
    </section>
  )
}

function addressLines(address?: Address | null) {
  if (!address) return []
  const {
    first_name,
    last_name,
    company,
    address_1,
    address_2,
    city,
    province,
    postal_code,
    country_code,
  } = address
  return [
    [first_name, last_name].filter(Boolean).join(" ") || address.name,
    company,
    address_1,
    address_2,
    [city, [province, postal_code].filter(Boolean).join(" ")]
      .filter(Boolean)
      .join(", "),
    country_code?.toUpperCase(),
  ].filter(Boolean)
}

function Customer({ order, receipt }: Details) {
  const shipping = addressLines(receipt.shipping)
  const billing = addressLines(receipt.billing)
  const same = shipping.length > 0 && shipping.join("\n") === billing.join("\n")
  const phone = receipt.shipping?.phone || receipt.billing?.phone
  const billingPhone = receipt.billing?.phone
  return (
    <section className={styles.panel}>
      <h2>Customer and delivery</h2>
      <div className={css.contact}>
        <a href={`mailto:${order.email}`}>
          <Envelope aria-hidden="true" />
          {order.email}
        </a>
        {phone && (
          <a href={`tel:${phone}`}>
            <Phone aria-hidden="true" />
            {phone}
          </a>
        )}
      </div>
      <div className={styles.grid}>
        <div>
          <h3 className={css.caption}>Shipping address</h3>
          <address>{shipping.join("\n") || "Unavailable"}</address>
        </div>
        <div>
          <h3 className={css.caption}>Billing address</h3>
          <address>
            {same ? "Same as shipping" : billing.join("\n") || "Unavailable"}
          </address>
          {billingPhone && billingPhone !== phone && (
            <a href={`tel:${billingPhone}`}>{billingPhone}</a>
          )}
        </div>
      </div>
      <div className={css.method}>
        <TruckFast aria-hidden="true" />
        <div>
          <h3 className={css.caption}>Shipping method</h3>
          {receipt.methods.join(" + ") ||
            ("legacy" in order.snapshot
              ? "Unavailable"
              : "US carrier shipping")}
        </div>
      </div>
    </section>
  )
}

function Payment({ order }: Details) {
  const paypal = order.paypal_order_id || order.capture_id
  const captured =
    order.capture_id &&
    ["paid", "partially_refunded", "refunded", "reversed"].includes(
      order.status
    )
  return (
    <section className={styles.panel}>
      <div className={css.heading}>
        <h2>Payment</h2>
        <StatusBadge status={order.status} />
      </div>
      <dl className={css.facts}>
        {paypal && (
          <div>
            <dt>Method</dt>
            <dd className={styles.row}>
              <span aria-hidden="true">
                <PayPal />
              </span>
              PayPal
            </dd>
          </div>
        )}
        {captured && (
          <div>
            <dt>Amount captured</dt>
            <dd>{money(order.total_cents)}</dd>
          </div>
        )}
        {captured && !("legacy" in order.snapshot) && (
          <div>
            <dt>Payment recorded</dt>
            <dd>{timestamp(order.created_at)}</dd>
          </div>
        )}
        {order.paypal_order_id && (
          <div>
            <dt>PayPal order ID</dt>
            <dd className={styles.detail}>{order.paypal_order_id}</dd>
          </div>
        )}
        {order.capture_id && (
          <div>
            <dt>Capture ID</dt>
            <dd className={styles.detail}>{order.capture_id}</dd>
          </div>
        )}
        <div>
          <dt>Store order ID</dt>
          <dd className={styles.detail}>{order.id}</dd>
        </div>
      </dl>
    </section>
  )
}

function Fulfillment({ order, fulfillment, history }: Details) {
  const previous = order.fulfillment_override ?? "automatic"
  const imported = "legacy" in order.snapshot
  return (
    <section className={styles.panel}>
      <div className={css.heading}>
        <h2>Fulfillment</h2>
        <FulfillmentBadge status={fulfillment.status} />
      </div>
      <Form key={order.id} action="fulfillment" id={order.id}>
        <FulfillmentControl
          key={previous}
          current={previous}
          payment={order.status}
          automatic={fulfillmentLabel(fulfillment.automatic)}
          imported={imported}
        />
      </Form>
      {history.length > 0 && (
        <details className={css.history}>
          <summary>Fulfillment history</summary>
          {history.map(({ action, created_at }, index) => (
            <div key={index}>
              <b>
                {fulfillmentLabel(action.slice("order.fulfillment.".length))}
              </b>
              <span className={css.secondary}>{timestamp(created_at)}</span>
            </div>
          ))}
        </details>
      )}
    </section>
  )
}

function Shipments({
  order,
  receipt,
  shipments,
  suppliers,
  fulfillment,
}: Details) {
  const imported = "legacy" in order.snapshot
  const units = receipt.items.reduce((sum, item) => sum + item.quantity, 0)
  const items = new Map(receipt.items.map((item) => [item.id, item]))
  const quantities = (values: Record<string, number>) =>
    Object.entries(values)
      .map(([id, qty]) => {
        const item = items.get(id)
        return `${qty} × ${item?.part || item?.title || id}`
      })
      .join(", ")
  return (
    <section className={styles.panel}>
      <h2>Supplier orders and tracking</h2>
      {imported && (
        <p>
          Imported from Medusa. Verify open shipments with the supplier before
          placing a replacement order.
        </p>
      )}
      {!imported && (
        <p className={css.secondary}>
          {fulfillment.shipped
            ? `${fulfillment.shipped} of ${units} ${
                units === 1 ? "unit" : "units"
              } shipped`
            : "No shipments recorded"}
        </p>
      )}
      {receipt.tracking.map((entry, index) => (
        <p key={index}>
          {entry.carrier} · {entry.tracking_number}
        </p>
      ))}
      {suppliers.map((supplier) => (
        <div className={css.supplier} key={supplier.id}>
          <div className={css.heading}>
            <Link href={adminLink("purchase-orders", supplier.id)}>
              {supplier.name || "Purchase order"}{" "}
              <ArrowRightMini aria-hidden="true" />
            </Link>
            <StatusBadge status={supplier.status} />
          </div>
          {supplier.external_reference && (
            <div className={css.secondary}>
              Reference · {supplier.external_reference}
            </div>
          )}
          {Object.keys(supplier.declined).length > 0 && (
            <div>Declined · {quantities(supplier.declined)}</div>
          )}
          {shipments
            .filter((s) => s.purchase_order_id === supplier.id)
            .map((shipment) => (
              <div className={css.tracking} key={shipment.id}>
                <b>{shipment.carrier}</b>{" "}
                <code>{shipment.tracking_number}</code>
                <span className={css.secondary}>
                  {quantities(shipment.items)}
                </span>
                <span className={css.secondary}>
                  {timestamp(shipment.created_at)}
                </span>
              </div>
            ))}
        </div>
      ))}
      {!imported && (
        <p className={css.secondary}>
          {suppliers.length
            ? "Open a supplier order to record tracking and notify the customer."
            : "No supplier orders yet."}
        </p>
      )}
    </section>
  )
}

export async function CustomerOrderDetail({ id }: { id: string }) {
  const data = await readAdminOrder(id)
  if (!data)
    return (
      <PageHeading title="Order unavailable">
        <Link className={styles.button} href={adminLink("orders")}>
          Back to orders
        </Link>
      </PageHeading>
    )
  const { order, refunds } = data
  return (
    <>
      <PageHeading
        title={`Order #${order.display_id}`}
        description={`Placed ${timestamp(order.created_at)}`}
      />
      <div className={css.layout}>
        <div className={css.primary}>
          <OrderSummary {...data} />
          <Customer {...data} />
        </div>
        <div className={css.side}>
          <Fulfillment {...data} />
          <Shipments {...data} />
          <Payment {...data} />
        </div>
        <div className={css.refunds}>
          <RefundPanel orderRecord={order} refunds={refunds} />
        </div>
      </div>
    </>
  )
}
