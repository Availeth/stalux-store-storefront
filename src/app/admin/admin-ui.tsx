import {
  ArchiveBox,
  ArrowRightOnRectangle,
  Buildings,
  ChevronRightMini,
  CogSixTooth,
  GridLayout,
  Layers3,
  ListTree,
  Receipt,
  ShoppingBag,
} from "@medusajs/icons"
import type { StaffRole } from "@lib/commerce/auth"
import Image from "next/image"
import Link from "next/link"
import type { ReactNode } from "react"
import { adminLogout } from "./actions"
import styles from "./admin.module.css"

const destinations = {
  overview: { label: "Overview", icon: GridLayout },
  orders: { label: "Customer orders", icon: ShoppingBag },
  "purchase-orders": { label: "Purchase orders", icon: Receipt },
  products: { label: "Products", icon: ArchiveBox },
  categories: { label: "Categories", icon: ListTree },
  templates: { label: "Specification templates", icon: Layers3 },
  suppliers: { label: "Suppliers", icon: Buildings },
  settings: { label: "Settings", icon: CogSixTooth },
}

export type AdminSection = keyof typeof destinations

export const adminLink = (section: AdminSection, id?: string) =>
  section === "overview"
    ? "/admin"
    : `/admin?section=${section}${id ? "&id=" + encodeURIComponent(id) : ""}`

export const money = (cents: number | string) =>
  (Number(cents) / 100).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
  })

export const pretty = (status: string) => status.replaceAll("_", " ")

export function adminNavigation(role: StaffRole) {
  const groups: { label: string; sections: AdminSection[] }[] = [
    { label: "Workspace", sections: ["overview"] },
  ]
  if (role !== "catalog")
    groups.push({
      label: "Orders",
      sections: ["orders", "purchase-orders"],
    })
  if (role !== "operations")
    groups.push({
      label: "Catalog",
      sections: ["products", "categories", "templates"],
    })
  groups.push({
    label: "Business",
    sections: role === "admin" ? ["suppliers", "settings"] : ["suppliers"],
  })
  return groups
}

const roleLabels = {
  admin: "Administrator",
  catalog: "Catalog",
  operations: "Operations",
}

function Brand() {
  return (
    <Link className={styles.brand} href="/admin">
      <span className={styles.brandMark}>
        <span>
          <Image src="/stalux-logo.svg" alt="" width={29} height={19} />
        </span>
      </span>
      <span>
        <strong>Stalux</strong>
        <small>Store admin</small>
      </span>
    </Link>
  )
}

function SignOut() {
  return (
    <form action={adminLogout}>
      <button className={styles.signOut}>
        <ArrowRightOnRectangle aria-hidden="true" />
        Sign out
      </button>
    </form>
  )
}

export function AdminShell({
  children,
  role,
  current,
  detail,
}: {
  children: ReactNode
  role: StaffRole
  current?: AdminSection
  detail?: string
}) {
  const sectionLabel = current
    ? destinations[current].label
    : "Page unavailable"
  return (
    <div className={`${styles.shell} ${styles.workspace}`}>
      <a className={styles.skipLink} href="#admin-content">
        Skip to content
      </a>
      <aside className={styles.sidebar}>
        <Brand />
        <nav className={styles.nav} aria-label="Admin sections">
          {adminNavigation(role).map(({ label, sections }) => (
            <div className={styles.navGroup} key={label}>
              <p>{label}</p>
              {sections.map((section) => {
                const { label, icon: Icon } = destinations[section]
                return (
                  <Link
                    key={section}
                    className={styles.navLink}
                    aria-current={
                      current === section
                        ? detail
                          ? "location"
                          : "page"
                        : undefined
                    }
                    href={adminLink(section)}
                  >
                    <Icon aria-hidden="true" />
                    {label}
                  </Link>
                )
              })}
            </div>
          ))}
        </nav>
      </aside>
      <div className={styles.content}>
        <header className={styles.topbar}>
          <nav aria-label="Breadcrumb" className={styles.breadcrumb}>
            {current && detail ? (
              <>
                <Link href={adminLink(current)}>{sectionLabel}</Link>
                <ChevronRightMini aria-hidden="true" />
                <span aria-current="page">{detail}</span>
              </>
            ) : (
              <>
                <span>Workspace</span>
                <ChevronRightMini aria-hidden="true" />
                <span aria-current="page">{sectionLabel}</span>
              </>
            )}
          </nav>
          <div className={styles.staffTools}>
            <span className={styles.role}>{roleLabels[role]}</span>
            <SignOut />
          </div>
        </header>
        <section id="admin-content" tabIndex={-1} className={styles.main}>
          {children}
        </section>
      </div>
    </div>
  )
}

export function AdminGate({
  title,
  description,
  children,
}: {
  title: string
  description: string
  children: ReactNode
}) {
  return (
    <div className={`${styles.shell} ${styles.gate}`}>
      <header className={styles.gateHeader}>
        <Brand />
      </header>
      <section className={styles.gateContent}>
        <PageHeading title={title} description={description} />
        {children}
      </section>
    </div>
  )
}

export function PageHeading({
  title,
  description,
  children,
}: {
  title: string
  description?: string
  children?: ReactNode
}) {
  return (
    <div className={styles.pageHeading}>
      <div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {children}
    </div>
  )
}

const statusTones: Record<string, string> = {
  acknowledged: styles.positive,
  paid: styles.complete,
  delivered: styles.complete,
  fulfilled: styles.positive,
  not_fulfilled: styles.warning,
  on_hold: styles.warning,
  partially_shipped: styles.info,
  processing: styles.info,
  canceled: styles.negative,
  published: styles.positive,
  shipped: styles.positive,
  visible: styles.positive,
  partially_refunded: styles.warning,
  prepared: styles.warning,
  unpaid: styles.warning,
  submitted: styles.info,
  cancelled: styles.negative,
  declined: styles.negative,
  reversed: styles.negative,
}

export function StatusBadge({
  status,
  label = pretty(status),
}: {
  status: string
  label?: string
}) {
  return (
    <span className={`${styles.status} ${statusTones[status] ?? ""}`}>
      {label.charAt(0).toUpperCase() + label.slice(1)}
    </span>
  )
}
