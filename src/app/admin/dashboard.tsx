import {
  ArchiveBox,
  ArrowRightMini,
  ArrowUpRightMini,
  Buildings,
  PlusMini,
  Receipt,
  ShoppingBag,
} from "@medusajs/icons"
import type { StaffRole } from "@lib/commerce/auth"
import { adminOverview } from "@lib/commerce/admin-overview"
import Link from "next/link"
import {
  adminLink,
  money,
  PageHeading,
  StatusBadge,
  type AdminSection,
} from "./admin-ui"
import admin from "./admin.module.css"
import styles from "./dashboard.module.css"

type Overview = Awaited<ReturnType<typeof adminOverview>>
type Orders = NonNullable<Overview["orders"]>
type Catalog = NonNullable<Overview["catalog"]>

const countFormat = new Intl.NumberFormat("en-US")
const dateFormat = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
})
const formatDate = (date: string | Date) => dateFormat.format(new Date(date))

const descriptions = {
  admin: "Track store orders, supplier fulfillment, and catalog activity.",
  operations:
    "Track customer orders and see what needs attention from suppliers.",
  catalog:
    "Review catalog publication and return to recently updated products.",
}

function Metric({
  section,
  icon: Icon,
  label,
  value,
  context,
}: {
  section: AdminSection
  icon: typeof ArchiveBox
  label: string
  value: number
  context: string
}) {
  return (
    <Link href={adminLink(section)} className={styles.metric}>
      <span className={styles.metricHeader}>
        <span className={styles.metricIcon}>
          <Icon aria-hidden="true" />
        </span>
        <ArrowUpRightMini className={styles.metricArrow} aria-hidden="true" />
      </span>
      <span className={styles.metricLabel}>{label}</span>
      <strong>{countFormat.format(value)}</strong>
      <span className={styles.metricContext}>{context}</span>
    </Link>
  )
}

function OrderActivity({ activity }: Pick<Orders, "activity">) {
  const step = Math.max(
    1,
    Math.ceil(Math.max(...activity.map(({ count }) => count)) / 3)
  )
  const top = step * 3

  return (
    <section className={styles.card} aria-labelledby="order-activity">
      <div className={styles.cardHeader}>
        <div>
          <h2 id="order-activity">Order activity</h2>
          <p>Customer orders placed per day</p>
        </div>
        <span className={styles.period}>Last 14 days · UTC</span>
      </div>
      <figure className={styles.figure} aria-labelledby="order-activity">
        <div className={styles.scale} aria-hidden="true">
          {[top, step * 2, step, 0].map((value) => (
            <span key={value}>{countFormat.format(value)}</span>
          ))}
        </div>
        <div className={styles.chart}>
          <ol className={styles.bars} role="list">
            {activity.map(({ day, count }) => (
              <li
                key={day}
                title={`${formatDate(day)} · ${countFormat.format(
                  count
                )} orders`}
              >
                <span className={styles.srOnly}>
                  {formatDate(day)} · {countFormat.format(count)}{" "}
                  {count === 1 ? "order" : "orders"}
                </span>
                <span
                  aria-hidden="true"
                  className={styles.bar}
                  style={{ height: `${(count / top) * 100}%` }}
                />
              </li>
            ))}
          </ol>
          <div className={styles.chartDates} aria-hidden="true">
            {[0, 4, 9, activity.length - 1].map((index) => (
              <span key={index} style={{ gridColumn: index + 1 }}>
                {formatDate(activity[index].day)}
              </span>
            ))}
          </div>
        </div>
      </figure>
      {activity.every(({ count }) => count === 0) && (
        <p className={styles.chartEmpty}>No customer orders in this period.</p>
      )}
    </section>
  )
}

const stageLabels = {
  prepared: "Ready to submit",
  submitted: "Awaiting acknowledgement",
  acknowledged: "In fulfillment",
}

function PurchaseQueue({ queue }: Pick<Orders, "queue">) {
  return (
    <section className={styles.card} aria-labelledby="purchase-queue">
      <div className={styles.cardHeader}>
        <div>
          <h2 id="purchase-queue">Purchase order queue</h2>
          <p>Open supplier orders by stage</p>
        </div>
      </div>
      <dl className={styles.queue}>
        {queue.map(({ status, count }) => (
          <div key={status}>
            <dt>
              <span aria-hidden="true" className={styles[status]} />
              {stageLabels[status]}
            </dt>
            <dd>{countFormat.format(count)}</dd>
          </div>
        ))}
      </dl>
      <Link className={styles.textLink} href={adminLink("purchase-orders")}>
        View purchase orders <ArrowRightMini aria-hidden="true" />
      </Link>
    </section>
  )
}

function CatalogPublication({ published, drafts }: Catalog) {
  const total = published + drafts
  const publishedShare = total ? (published / total) * 100 : 0
  return (
    <section className={styles.card} aria-labelledby="catalog-publication">
      <div className={styles.cardHeader}>
        <div>
          <h2 id="catalog-publication">Catalog publication</h2>
          <p>
            {countFormat.format(total)} {total === 1 ? "product" : "products"}{" "}
            in the catalog
          </p>
        </div>
      </div>
      <div className={styles.publicationBar} aria-hidden="true">
        <span style={{ width: `${publishedShare}%` }} />
      </div>
      <dl className={styles.publicationKey}>
        <div>
          <dt>Published</dt>
          <dd>{countFormat.format(published)}</dd>
        </div>
        <div>
          <dt>Draft</dt>
          <dd>{countFormat.format(drafts)}</dd>
        </div>
      </dl>
    </section>
  )
}

function RecentOrders({ recentOrders }: Pick<Orders, "recentOrders">) {
  return (
    <section className={styles.card} aria-labelledby="recent-orders">
      <div className={styles.cardHeader}>
        <h2 id="recent-orders">Recent customer orders</h2>
        <Link className={styles.textLink} href={adminLink("orders")}>
          View orders <ArrowRightMini aria-hidden="true" />
        </Link>
      </div>
      {recentOrders.length ? (
        <div className={admin.tableWrapper}>
          <table className={admin.table} aria-labelledby="recent-orders">
            <thead>
              <tr>
                <th scope="col">Order</th>
                <th scope="col">Customer</th>
                <th scope="col">Date (UTC)</th>
                <th scope="col">Payment</th>
                <th scope="col" className={admin.numeric}>
                  Total
                </th>
              </tr>
            </thead>
            <tbody>
              {recentOrders.map((order) => (
                <tr key={order.id}>
                  <td>
                    <Link href={adminLink("orders", order.id)}>
                      #{order.display_id}
                    </Link>
                  </td>
                  <td>{order.email}</td>
                  <td className={admin.nowrap}>
                    {formatDate(order.created_at)}
                  </td>
                  <td>
                    <StatusBadge status={order.status} />
                  </td>
                  <td className={admin.numeric}>{money(order.total_cents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className={styles.empty}>
          Customer orders will appear here as they are placed.
        </p>
      )}
    </section>
  )
}

function RecentProducts({ recentProducts }: Pick<Catalog, "recentProducts">) {
  return (
    <section className={styles.card} aria-labelledby="recent-products">
      <div className={styles.cardHeader}>
        <h2 id="recent-products">Recently updated products</h2>
        <Link className={styles.textLink} href={adminLink("products")}>
          View products <ArrowRightMini aria-hidden="true" />
        </Link>
      </div>
      {recentProducts.length ? (
        <div className={admin.tableWrapper}>
          <table className={admin.table} aria-labelledby="recent-products">
            <thead>
              <tr>
                <th scope="col">Product</th>
                <th scope="col">Manufacturer</th>
                <th scope="col">Publication</th>
                <th scope="col">Updated (UTC)</th>
              </tr>
            </thead>
            <tbody>
              {recentProducts.map((product) => (
                <tr key={product.id}>
                  <td>
                    <Link href={adminLink("products", product.id)}>
                      {product.title}
                    </Link>
                  </td>
                  <td>{product.manufacturer || "—"}</td>
                  <td>
                    <StatusBadge
                      status={product.published ? "published" : "draft"}
                    />
                  </td>
                  <td className={admin.nowrap}>
                    {formatDate(product.updated_at)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className={styles.empty}>
          Create a product to start building your catalog.
        </p>
      )}
    </section>
  )
}

export async function Dashboard({ role }: { role: StaffRole }) {
  const { orders, catalog, suppliers } = await adminOverview(role)
  return (
    <div className={styles.dashboard}>
      <PageHeading title="Overview" description={descriptions[role]}>
        {role === "operations" ? (
          <Link className={admin.button} href={adminLink("purchase-orders")}>
            Purchase orders <ArrowRightMini aria-hidden="true" />
          </Link>
        ) : (
          <Link className={admin.button} href={adminLink("products", "new")}>
            <PlusMini aria-hidden="true" /> New product
          </Link>
        )}
      </PageHeading>
      <div className={styles.metrics}>
        {orders && (
          <>
            <Metric
              section="orders"
              icon={ShoppingBag}
              label="Orders placed"
              value={orders.activity.reduce((sum, { count }) => sum + count, 0)}
              context="Last 14 days · UTC"
            />
            <Metric
              section="purchase-orders"
              icon={Receipt}
              label="Open purchase orders"
              value={orders.queue.reduce((sum, { count }) => sum + count, 0)}
              context="Prepared, submitted, or acknowledged"
            />
          </>
        )}
        {catalog && (
          <Metric
            section="products"
            icon={ArchiveBox}
            label="Published products"
            value={catalog.published}
            context={`Of ${countFormat.format(
              catalog.published + catalog.drafts
            )} catalog products`}
          />
        )}
        {role === "catalog" && catalog && (
          <Metric
            section="products"
            icon={ArchiveBox}
            label="Draft products"
            value={catalog.drafts}
            context="Unpublished catalog products"
          />
        )}
        <Metric
          section="suppliers"
          icon={Buildings}
          label="Suppliers"
          value={suppliers}
          context="In the supplier directory"
        />
      </div>
      {orders && (
        <>
          <div className={styles.split}>
            <OrderActivity activity={orders.activity} />
            <PurchaseQueue queue={orders.queue} />
          </div>
          <RecentOrders recentOrders={orders.recentOrders} />
        </>
      )}
      {catalog && (
        <>
          {!orders && <CatalogPublication {...catalog} />}
          <RecentProducts recentProducts={catalog.recentProducts} />
        </>
      )}
    </div>
  )
}
