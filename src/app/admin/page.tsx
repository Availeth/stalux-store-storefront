import { PlusMini } from "@medusajs/icons"
import Link from "next/link"
import { randomUUID } from "node:crypto"
import { staffSession } from "@lib/commerce/auth"
import { availableQuantity } from "@lib/commerce/catalog"
import { checkoutChecks } from "@lib/commerce/readiness"
import { catalogEditor, catalogSettings } from "@lib/commerce/catalog-admin"
import { one, requireRecord, rows } from "@lib/commerce/db"
import { readPurchaseOrder, type Order } from "@lib/commerce/orders"
import type { Address } from "@lib/commerce/shippo"
import { getCategoryPath } from "@lib/util/catalog-categories"
import {
  AdminGate,
  AdminShell,
  adminLink as link,
  adminNavigation,
  money,
  PageHeading,
  pretty,
  StatusBadge,
  type AdminSection,
} from "./admin-ui"
import { Dashboard } from "./dashboard"
import { Form, Input, LoginForm, ProductEditor, TemplateEditor } from "./forms"
import styles from "./admin.module.css"

async function Products({
  id,
  offset,
  query,
}: {
  id?: string
  offset: number
  query: string
}) {
  if (id) {
    const data = await catalogEditor(id === "new" ? undefined : id)
    return (
      <>
        <PageHeading
          title={
            id === "new" ? "New product" : data.product?.title ?? "Edit product"
          }
        />
        <ProductEditor
          key={`${id}:${data.product?.revision ?? 0}`}
          data={data}
        />
      </>
    )
  }
  const products = await rows<{
    id: string
    title: string
    manufacturer: string
    published: boolean
    available: string
  }>(
    `
    select p.id,p.title,p.manufacturer,p.published,
      coalesce((select sum(${availableQuantity})
        from commerce.items i where i.product_id=p.id and i.active),0) available
    from commerce.products p
    where ($1::text is null
      or strpos(lower(p.title), lower($1)) > 0
      or strpos(lower(p.manufacturer), lower($1)) > 0
      or strpos(lower(p.handle), lower($1)) > 0
      or exists (
        select 1 from commerce.items i
        where i.product_id=p.id and i.active and strpos(lower(i.part_number), lower($1)) > 0
      ))
    order by p.updated_at desc,p.id limit 101 offset $2`,
    [query || null, offset]
  )
  return (
    <>
      <PageHeading title="Products">
        <Link className={styles.button} href={link("products", "new")}>
          <PlusMini aria-hidden="true" /> New product
        </Link>
      </PageHeading>
      <div className={styles.panel}>
        <form
          action="/admin"
          method="get"
          role="search"
          aria-label="Products"
          className={styles.productSearch}
        >
          <input type="hidden" name="section" value="products" />
          <input
            key={query}
            type="search"
            name="q"
            aria-label="Search products"
            placeholder="Search products"
            defaultValue={query}
            maxLength={200}
          />
          <button type="submit">Search</button>
          {query && <Link href={link("products")}>Clear search</Link>}
        </form>
        {products.length ? (
          <div className={styles.tableWrapper}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Manufacturer</th>
                  <th>Publication</th>
                  <th className={styles.numeric}>Available units</th>
                </tr>
              </thead>
              <tbody>
                {products.slice(0, 100).map((product) => (
                  <tr key={product.id}>
                    <td>
                      <Link href={link("products", product.id)}>
                        {product.title}
                      </Link>
                    </td>
                    <td>{product.manufacturer || "—"}</td>
                    <td>
                      <StatusBadge
                        status={product.published ? "published" : "draft"}
                      />
                    </td>
                    <td className={styles.numeric}>{product.available}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : query ? (
          <p>No matching products.</p>
        ) : (
          <p>
            No products yet. Create a product or import the existing catalog.
          </p>
        )}
        <Pagination
          section="products"
          offset={offset}
          hasNext={products.length > 100}
          query={query}
        />
      </div>
    </>
  )
}

function Pagination({
  section,
  offset,
  hasNext,
  query,
}: {
  section: AdminSection
  offset: number
  hasNext: boolean
  query?: string
}) {
  if (offset === 0 && !hasNext) return null
  const filters = query ? `&q=${encodeURIComponent(query)}` : ""
  const pageLink = (start: number) =>
    `${link(section)}&offset=${start}${filters}`
  return (
    <nav aria-label="Pagination" className={styles.pagination}>
      {offset > 0 && (
        <Link href={pageLink(Math.max(0, offset - 100))}>Previous page</Link>
      )}
      {hasNext && <Link href={pageLink(offset + 100)}>Next page</Link>}
    </nav>
  )
}

async function Categories({ id }: { id?: string }) {
  const { categories, templates } = await catalogSettings()
  const current = categories.find((category) => category.id === id)
  const categoryPaths = categories.map((category) => ({
    ...category,
    path: getCategoryPath(categories, category.id),
  }))
  return (
    <>
      <PageHeading title="Categories" />
      <div className={styles.panel}>
        <Form action="category" id={current?.id} key={id}>
          <h2>{current ? `Edit ${current.name}` : "New category"}</h2>
          <div className={styles.grid}>
            <Input
              label="Category name"
              name="name"
              initial={current?.name}
              required
            />
            <Input
              label="URL handle"
              name="handle"
              initial={current?.handle}
              required
            />
            <Input
              label="Display order"
              type="number"
              name="rank"
              initial={current?.rank ?? 0}
            />
            <label>
              Parent category
              <select
                name="parent"
                defaultValue={current?.parent_category_id ?? ""}
              >
                <option value="">Top level</option>
                {categoryPaths
                  .filter(
                    ({ path }) => !path.some((category) => category.id === id)
                  )
                  .map((category) => (
                    <option value={category.id} key={category.id}>
                      {category.path.map(({ name }) => name).join(" / ")}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Technical template
              <select
                name="template"
                defaultValue={current?.assignment.templateId ?? ""}
              >
                <option value="">Inherit from parent</option>
                {templates
                  .filter((template) => template.id !== "common")
                  .map((template) => (
                    <option value={template.id} key={template.id}>
                      {template.name}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Product types (key=label, one per line)
              <textarea
                name="types"
                defaultValue={current?.assignment.types
                  ?.map((type) => `${type.id}=${type.label}`)
                  .join("\n")}
              />
            </label>
            <label>
              Description
              <textarea
                name="description"
                defaultValue={current?.description}
              />
            </label>
            <label>
              <input
                type="checkbox"
                name="visible"
                defaultChecked={current?.visible ?? true}
              />
              Visible in catalog
            </label>
          </div>
          <button>Save category</button>
        </Form>
      </div>
      <div className={styles.panel}>
        <div className={styles.tableWrapper}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Category</th>
                <th>Parent</th>
                <th>Visibility</th>
              </tr>
            </thead>
            <tbody>
              {categories.map((category) => (
                <tr key={category.id}>
                  <td>
                    <Link href={link("categories", category.id)}>
                      {category.name}
                    </Link>
                  </td>
                  <td>
                    {categories.find(
                      (parent) => parent.id === category.parent_category_id
                    )?.name ?? "—"}
                  </td>
                  <td>
                    <StatusBadge
                      status={category.visible ? "visible" : "hidden"}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  )
}

async function Templates({ id }: { id?: string }) {
  const { templates, versions } = await catalogSettings()
  const template = templates.find((template) => template.id === id)
  return (
    <>
      <PageHeading
        title={
          id === "new"
            ? "New template"
            : template?.name ?? "Specification templates"
        }
      >
        {!id && (
          <Link className={styles.button} href={link("templates", "new")}>
            <PlusMini aria-hidden="true" /> New template
          </Link>
        )}
      </PageHeading>
      {id ? (
        <div className={styles.panel}>
          <TemplateEditor initial={template} key={id} />
        </div>
      ) : (
        <div className={styles.panel}>
          <div className={styles.tableWrapper}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Template</th>
                  <th>Version</th>
                  <th>Fields</th>
                </tr>
              </thead>
              <tbody>
                {templates.map((template) => (
                  <tr key={template.id}>
                    <td>
                      <Link href={link("templates", template.id)}>
                        {template.name}
                      </Link>
                    </td>
                    <td>{versions[template.id]}</td>
                    <td>{template.fields.length}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  )
}

async function Suppliers({ id }: { id?: string }) {
  const suppliers = await rows<{
    id: string
    name: string
    contact_email: string | null
    origin: Address
  }>("select * from commerce.suppliers order by name,id")
  const supplier = suppliers.find((entry) => entry.id === id)
  return (
    <>
      <PageHeading title="Suppliers" />
      <div className={styles.panel}>
        <Form action="supplier" id={supplier?.id} key={id}>
          <h2>{supplier ? `Edit ${supplier.name}` : "New supplier"}</h2>
          <p>Street, city, state, and ZIP code are required.</p>
          <div className={styles.grid}>
            <Input label="Supplier name" name="name" initial={supplier?.name} />
            <Input
              label="Ordering email"
              name="email"
              type="email"
              initial={supplier?.contact_email}
            />
            {Object.entries({
              first_name: "Contact first name",
              last_name: "Contact last name",
              company: "Company",
              address_1: "Ship-from street",
              address_2: "Suite or unit",
              city: "City",
              province: "Two-letter state",
              postal_code: "ZIP code",
              phone: "Phone",
            }).map(([field, label]) => (
              <Input
                key={field}
                label={label}
                name={field}
                initial={supplier?.origin[field]}
                required={[
                  "address_1",
                  "city",
                  "province",
                  "postal_code",
                ].includes(field)}
              />
            ))}
          </div>
          <button>Save supplier</button>
        </Form>
      </div>
      <div className={styles.panel}>
        <div className={styles.tableWrapper}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Supplier</th>
                <th>Ship-from location</th>
                <th>Ordering email</th>
              </tr>
            </thead>
            <tbody>
              {suppliers.map((supplier) => (
                <tr key={supplier.id}>
                  <td>
                    <Link href={link("suppliers", supplier.id)}>
                      {supplier.name}
                    </Link>
                  </td>
                  <td>
                    {supplier.origin.city}, {supplier.origin.province}
                  </td>
                  <td>{supplier.contact_email ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  )
}

async function PurchaseOrders({ id, offset }: { id?: string; offset: number }) {
  if (id) return <PurchaseOrderDetail id={id} />
  const orders = await rows<{
    id: string
    display_id: string
    name: string
    status: string
    external_reference: string | null
    declined: boolean
  }>(
    `
    select p.id,o.display_id,p.supplier_snapshot->>'name' name,p.status,p.external_reference,p.declined<>'{}' declined
    from commerce.purchase_orders p join commerce.orders o on o.id=p.order_id
    order by case p.status when 'prepared' then 0 when 'submitted' then 1 when 'acknowledged' then 2 else 3 end,p.updated_at,p.id
    limit 101 offset $1`,
    [offset]
  )
  return (
    <>
      <PageHeading title="Supplier purchase orders" />
      <div className={styles.panel}>
        {orders.length ? (
          <div className={styles.tableWrapper}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Customer order</th>
                  <th>Supplier</th>
                  <th>Status</th>
                  <th>Supplier reference</th>
                </tr>
              </thead>
              <tbody>
                {orders.slice(0, 100).map((order) => (
                  <tr key={order.id}>
                    <td>
                      <Link href={link("purchase-orders", order.id)}>
                        #{order.display_id}
                      </Link>
                    </td>
                    <td>{order.name}</td>
                    <td>
                      <StatusBadge status={order.status} />
                      {order.declined ? " · Items declined" : ""}
                    </td>
                    <td>{order.external_reference ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>
            Paid orders appear here when supplier purchase orders are prepared.
          </p>
        )}
        <Pagination
          section="purchase-orders"
          offset={offset}
          hasNext={orders.length > 100}
        />
      </div>
    </>
  )
}

async function PurchaseOrderDetail({ id }: { id: string }) {
  const { order, shipments, orderRecord, refunds } = await readPurchaseOrder(id)
  const address = order.supplier_snapshot.destination as Address | undefined

  const open = order.items.map((item) => {
    const shipped = shipments.reduce(
      (sum, shipment) => sum + (shipment.items[item.id] ?? 0),
      0
    )
    const declined = order.declined[item.id] ?? 0
    return {
      ...item,
      shipped,
      declined,
      remaining: item.quantity - shipped - declined,
    }
  })
  return (
    <>
      <PageHeading
        title={`${String(
          order.supplier_snapshot.name ?? "Supplier"
        )} · Order #${orderRecord.display_id}`}
      />
      <div className={styles.panel}>
        <h2>
          {pretty(order.status)}
          {order.external_reference ? ` · ${order.external_reference}` : ""}
        </h2>
        {address && (
          <p>
            {address.first_name} {address.last_name}
            <br />
            {address.address_1} {address.address_2}
            <br />
            {address.city}, {address.province} {address.postal_code}
          </p>
        )}
        {typeof order.supplier_snapshot.contact_email === "string" && (
          <p>Supplier email {order.supplier_snapshot.contact_email}</p>
        )}
        <div className={styles.tableWrapper}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Part number</th>
                <th>Item</th>
                <th>Ordered</th>
                <th>Shipped</th>
                <th>Declined</th>
              </tr>
            </thead>
            <tbody>
              {open.map((item) => (
                <tr key={item.id}>
                  <td>{item.part_number || "—"}</td>
                  <td>{item.product_title}</td>
                  <td>{item.quantity}</td>
                  <td>{item.shipped}</td>
                  <td>{item.declined}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {shipments.length > 0 && (
          <ul>
            {shipments.map((shipment) => (
              <li key={shipment.id}>
                {shipment.carrier} · {shipment.tracking_number}
              </li>
            ))}
          </ul>
        )}
      </div>
      {order.status === "prepared" && (
        <div className={styles.panel}>
          <Form action="purchase-order" id={id}>
            <Input name="reference" label="Supplier order reference" required />
            <button name="operation" value="submit">
              Mark as submitted
            </button>
          </Form>
        </div>
      )}
      {order.status === "submitted" && (
        <div className={styles.panel}>
          <Form action="purchase-order" id={id}>
            <button name="operation" value="acknowledge">
              Record supplier acknowledgement
            </button>
          </Form>
        </div>
      )}
      {["submitted", "acknowledged"].includes(order.status) && (
        <>
          <div className={styles.panel}>
            <h2>Record a shipment</h2>
            <Form action="purchase-order" id={id}>
              <div className={styles.grid}>
                <Input label="Carrier" name="carrier" required />
                <Input label="Tracking number" name="tracking" required />
                {open
                  .filter((item) => item.remaining > 0)
                  .map((item) => (
                    <Input
                      key={item.id}
                      type="number"
                      label={`Quantity of ${item.part_number || item.product_title} (up to ${item.remaining})`}
                      name={`line-${item.id}`}
                    />
                  ))}
              </div>
              <button name="operation" value="ship">
                Record shipment
              </button>
            </Form>
          </div>
          <div className={styles.panel}>
            <h2>Record declined quantities</h2>
            <Form action="purchase-order" id={id}>
              <div className={styles.grid}>
                {open
                  .filter((item) => item.remaining > 0)
                  .map((item) => (
                    <Input
                      key={item.id}
                      type="number"
                      label={`Quantity of ${item.part_number || item.product_title} (up to ${item.remaining})`}
                      name={`line-${item.id}`}
                    />
                  ))}
              </div>
              <button name="operation" value="decline">
                Record supplier decline
              </button>
            </Form>
          </div>
        </>
      )}
      <RefundPanel orderRecord={orderRecord} refunds={refunds} />
    </>
  )
}

function RefundPanel({
  orderRecord,
  refunds,
}: {
  orderRecord: Order
  refunds: Awaited<ReturnType<typeof readPurchaseOrder>>["refunds"]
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
      {orderRecord.status === "unpaid" ? (
        <p>Awaiting payment</p>
      ) : (
        <p>
          Captured {money(orderRecord.total_cents)} · Available to refund{" "}
          {money(refundBalance)}
        </p>
      )}
      {refunds.map((refund) => (
        <div key={refund.id} className={styles.row}>
          <p>
            {money(refund.amount_cents)} · {pretty(refund.status)} ·{" "}
            {refund.reason}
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
        <Form action="refund" id={orderRecord.id}>
          <input type="hidden" name="refund_id" value={randomUUID()} />
          <div className={styles.grid}>
            <Input label="Refund amount (USD)" name="amount" required />
            <Input label="Reason" name="reason" required />
          </div>
          <button>Issue PayPal refund</button>
        </Form>
      )}
    </div>
  )
}

async function Orders({ id, offset }: { id?: string; offset: number }) {
  if (id) {
    const [orderRecord, refunds, purchaseOrders] = await Promise.all([
      one<Order>("select * from commerce.orders where id=$1", [id]),
      rows<Awaited<ReturnType<typeof readPurchaseOrder>>["refunds"][number]>(
        "select * from commerce.refunds where order_id=$1 order by created_at desc",
        [id]
      ),
      rows<{ id: string; name: string; status: string }>(
        `select id,supplier_snapshot->>'name' name,status
        from commerce.purchase_orders where order_id=$1 order by name`,
        [id]
      ),
    ])
    const order = requireRecord(orderRecord, "Order")
    return (
      <>
        <PageHeading title={`Order #${order.display_id}`} />
        <div className={styles.panel}>
          <h2>Payment and fulfillment</h2>
          <p>
            {order.email} · {pretty(order.status)} · {money(order.total_cents)}
          </p>
          {order.paypal_order_id && (
            <p className={styles.detail}>
              PayPal order {order.paypal_order_id}
            </p>
          )}
          {order.capture_id && (
            <p className={styles.detail}>Capture {order.capture_id}</p>
          )}
          {"legacy" in order.snapshot && (
            <p>
              Imported from Medusa. Verify the supplier&apos;s open shipments
              against the legacy order before placing a replacement purchase
              order.
            </p>
          )}
          {purchaseOrders.length > 0 && (
            <ul>
              {purchaseOrders.map((po) => (
                <li key={po.id}>
                  <Link href={link("purchase-orders", po.id)}>
                    {po.name} · {pretty(po.status)}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
        <RefundPanel orderRecord={order} refunds={refunds} />
      </>
    )
  }
  const orders = await rows<
    Pick<
      Order,
      "id" | "display_id" | "email" | "status" | "total_cents" | "created_at"
    >
  >(
    "select id,display_id,email,status,total_cents,created_at from commerce.orders order by created_at desc,id limit 101 offset $1",
    [offset]
  )
  return (
    <>
      <PageHeading title="Customer orders" />
      <div className={styles.panel}>
        {orders.length ? (
          <div className={styles.tableWrapper}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Customer</th>
                  <th>Payment</th>
                  <th className={styles.numeric}>Total</th>
                </tr>
              </thead>
              <tbody>
                {orders.slice(0, 100).map((order) => (
                  <tr key={order.id}>
                    <td>
                      <Link href={link("orders", order.id)}>
                        #{order.display_id}
                      </Link>
                    </td>
                    <td>{order.email}</td>
                    <td>
                      <StatusBadge status={order.status} />
                    </td>
                    <td className={styles.numeric}>
                      {money(order.total_cents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>Customer orders will appear here.</p>
        )}
        <Pagination
          section="orders"
          offset={offset}
          hasNext={orders.length > 100}
        />
      </div>
    </>
  )
}

async function Settings() {
  const checks = checkoutChecks()
  const [stock, taxes, promotions] = await Promise.all([
    one<{ sellable: number; suppliers: number; delayed: number }>(`
      select count(distinct p.id)::int sellable,
        (select count(*)::int from commerce.suppliers) suppliers,
        (select count(*)::int from commerce.outbox where sent_at is null) delayed
      from commerce.items i join commerce.products p on p.id=i.product_id
      where p.published and i.active and (${availableQuantity})>0`),
    rows<{ state: string; rate_bps: number; tax_shipping: boolean }>(
      "select * from commerce.tax_rules order by state"
    ),
    rows<{ code: string; kind: string; amount: number; active: boolean }>(
      "select code,kind,amount,active from commerce.promotions order by code"
    ),
  ])
  return (
    <>
      <PageHeading title="Store settings" />
      <section className={styles.panel}>
        <h2>Checkout readiness</h2>
        <p>
          New payment attempts are {checks.enabled ? "enabled" : "paused"}. Live
          orders require an available part, carrier rate, tax rule and payment
          services.
        </p>
        <ul className={styles.stack}>
          <li>
            <Link href={link("suppliers")}>Suppliers</Link> · {stock?.suppliers}
          </li>
          <li>
            <Link href={link("products")}>
              Published products in stock
            </Link>{" "}
            · {stock?.sellable}
          </li>
          <li>Destination tax rules · {taxes.length}</li>
          <li>
            PayPal settings ·{" "}
            {checks.paypal
              ? process.env.PAYPAL_ENVIRONMENT === "live"
                ? "Live"
                : "Sandbox"
              : "Check the app and environment"}
          </li>
          <li>
            Shippo token ·{" "}
            {checks.shipping ? "Configured" : "Check the token and mode"}
          </li>
          <li>
            Order email ·{" "}
            {checks.email ? "Configured" : "Queued only. Connect a verified Resend sender"} ·{" "}
            {stock?.delayed} unsent
          </li>
          <li>
            Scheduled worker ·{" "}
            {checks.worker ? "Secret configured. Verify the worker runs every minute before selling" : "Missing CRON_SECRET"}
          </li>
        </ul>
        <p>
          These checks show settings and inventory. Verify a shipping quote,
          test payment, refund and email delivery before launch.
        </p>
        <Form action="verify-paypal">
          <button>Check PayPal connection and webhook</button>
        </Form>
      </section>
      <div className={styles.panel}>
        <h2>US checkout tax rules</h2>
        <p>
          Only states with a saved rule can proceed to payment. Enter an
          approved statewide rate, including zero only when applicable. City and
          county rates are not calculated separately.
        </p>
        {taxes.length > 0 && (
          <p>
            {taxes
              .map(
                (tax) =>
                  `${tax.state} ${tax.rate_bps / 100}%${
                    tax.tax_shipping
                      ? " including shipping"
                      : " excluding shipping"
                  }`
              )
              .join(" · ")}
          </p>
        )}
        <Form action="tax">
          <div className={styles.grid}>
            <Input label="Two-letter state" name="state" required />
            <Input label="Tax percentage" name="rate" type="number" required />
            <label>
              <input name="tax_shipping" type="checkbox" />
              Apply tax to shipping
            </label>
          </div>
          <button>Save tax rule</button>
        </Form>
      </div>
      <div className={styles.panel}>
        <h2>Promotion codes</h2>
        {promotions.length > 0 && (
          <p>
            {promotions
              .map(
                (promotion) =>
                  `${promotion.code} ${
                    promotion.kind === "percent"
                      ? promotion.amount / 100 + "%"
                      : money(promotion.amount)
                  }${promotion.active ? "" : " (inactive)"}`
              )
              .join(" · ")}
          </p>
        )}
        <Form action="promotion">
          <div className={styles.grid}>
            <Input label="Code" name="code" required />
            <label>
              Type
              <select name="kind">
                <option value="percent">Percentage</option>
                <option value="fixed">Fixed amount</option>
              </select>
            </label>
            <Input
              label="Amount (USD or percent)"
              type="number"
              name="amount"
              required
            />
            <Input label="Ends (optional)" name="ends_at" type="date" />
            <label>
              <input name="active" type="checkbox" defaultChecked />
              Active
            </label>
          </div>
          <button>Save promotion</button>
        </Form>
      </div>
      <div className={styles.panel}>
        <h2>Invite staff</h2>
        <Form action="invite">
          <div className={styles.grid}>
            <Input label="Email" type="email" name="email" required />
            <label>
              Role
              <select name="role">
                <option value="catalog">Catalog</option>
                <option value="operations">Operations</option>
                <option value="admin">Administrator</option>
              </select>
            </label>
          </div>
          <button>Send invitation</button>
        </Form>
      </div>
    </>
  )
}

export default async function Admin({
  searchParams,
}: {
  searchParams: Promise<{
    section?: string
    id?: string
    offset?: string
    saved?: string
    q?: string | string[]
  }>
}) {
  const staff = await staffSession()
  if (!staff)
    return (
      <AdminGate
        title="Staff sign-in"
        description="Sign in to manage the Stalux store."
      >
        <LoginForm />
      </AdminGate>
    )

  const { section, id, saved, offset, q } = await searchParams
  const query =
    (Array.isArray(q) ? q[0] : q)?.replaceAll("\0", "").trim().slice(0, 200) ??
    ""
  const start = Number(offset)
  const pageOffset =
    Number.isSafeInteger(start) && start > 0 ? Math.min(start, 1000000) : 0
  const current = adminNavigation(staff.role)
    .flatMap(({ sections }) => sections)
    .find((key) => key === (section ?? "overview"))
  const sections = {
    products: Products,
    categories: Categories,
    templates: Templates,
    suppliers: Suppliers,
    orders: Orders,
    "purchase-orders": PurchaseOrders,
    settings: Settings,
  }
  const Section =
    current && current !== "overview" ? sections[current] : undefined
  const detail =
    current && current !== "overview" && id
      ? id === "new"
        ? "New"
        : "Details"
      : undefined
  return (
    <AdminShell role={staff.role} current={current} detail={detail}>
      {saved && (
        <div role="status" className={styles.success}>
          Saved
        </div>
      )}
      {current === "overview" ? (
        <Dashboard role={staff.role} />
      ) : Section ? (
        <Section id={id} offset={pageOffset} query={query} />
      ) : (
        <PageHeading title="Page unavailable" />
      )}
    </AdminShell>
  )
}
