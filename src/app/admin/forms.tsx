"use client"

import Image from "next/image"
import { useActionState, useEffect, useId, useState, type ReactNode } from "react"
import { adminLogin, staffMfa, writeAdmin } from "./actions"
import styles from "./admin.module.css"
import {
  categoryPath,
  resolve,
  inputTypes,
  type Entries,
  type Field,
  type Template,
} from "@lib/commerce/specifications/model"
import { initialAssignment } from "@lib/commerce/specifications/defaults"
import type { catalogEditor } from "@lib/commerce/catalog-admin"
import {
  PRODUCT_HANDLE_MAX_LENGTH,
  productHandleFromTitle,
} from "@lib/util/product-handle"

export function Form({
  children,
  action,
  id,
  onReset,
}: {
  children: ReactNode
  action: string
  id?: string
  onReset?: () => void
}) {
  const [state, submit, pending] = useActionState(writeAdmin, {})
  return (
    <form action={submit} onReset={onReset} className={styles.stack}>
      <input type="hidden" name="action" value={action} />
      <input type="hidden" name="id" value={id ?? ""} />
      <fieldset disabled={pending} className={styles.stack}>
        {children}
      </fieldset>
      {state.error && (
        <div role="alert" className={styles.message}>
          {state.error}
        </div>
      )}
      {state.message && (
        <div role="status" className={styles.success}>
          {state.message}
        </div>
      )}
    </form>
  )
}

export function LoginForm() {
  const [state, submit, pending] = useActionState(adminLogin, {})
  return (
    <form action={submit} className={styles.stack}>
      <label>
        Staff email
        <input name="email" type="email" autoComplete="username" required />
      </label>
      <label>
        Password
        <input
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
      </label>
      {state.error && (
        <div role="alert" className={styles.message}>
          {state.error}
        </div>
      )}
      <button disabled={pending}>Sign in</button>
      <a href="/auth/recover">Email me a sign-in link</a>
    </form>
  )
}

export function MfaForm({ factor }: { factor?: string }) {
  const [state, submit, pending] = useActionState(staffMfa, {})
  return (
    <form action={submit} className={styles.stack}>
      <input type="hidden" name="factor" value={state.factor ?? factor ?? ""} />
      <input type="hidden" name="secret" value={state.secret ?? ""} />
      {state.secret && (
        <p>
          Add this key to your authenticator app.{" "}
          <code className={styles.detail}>{state.secret}</code>
        </p>
      )}
      {(state.factor || factor) && (
        <label>
          Authenticator code
          <input
            name="code"
            autoComplete="one-time-code"
            inputMode="numeric"
            pattern="[0-9]{6}"
            required
          />
        </label>
      )}
      {state.error && (
        <div role="alert" className={styles.message}>
          {state.error}
        </div>
      )}
      <button disabled={pending}>
        {state.factor || factor ? "Verify code" : "Set up authenticator"}
      </button>
    </form>
  )
}

export function Input({
  label,
  name,
  type = "text",
  initial,
  required = false,
}: {
  label: string
  name: string
  type?: string
  initial?: string | number | null
  required?: boolean
}) {
  return (
    <label>
      {label}
      <input
        name={name}
        type={type}
        step={type === "number" ? "any" : undefined}
        defaultValue={initial ?? ""}
        required={required}
      />
    </label>
  )
}

function SpecificationInput({
  field,
  value,
  set,
}: {
  field: Field
  value: Entries[string]
  set: (value: Entries[string]) => void
}) {
  const pair =
    value && typeof value === "object" && !Array.isArray(value)
      ? value
      : { min: "", max: "" }
  const label = [
    field.label,
    field.unit ? `(${field.unit})` : "",
    field.required ? "•" : "",
  ]
    .filter(Boolean)
    .join(" ")
  return (
    <label>
      {label}
      {field.input === "boolean" ? (
        <select
          value={value === true ? "yes" : value === false ? "no" : ""}
          onChange={(event) =>
            set(event.target.value ? event.target.value === "yes" : undefined)
          }
        >
          <option value="">Unspecified</option>
          <option value="yes">Yes</option>
          <option value="no">No</option>
        </select>
      ) : field.input === "select" || field.input === "multi-select" ? (
        <select
          multiple={field.input === "multi-select"}
          value={
            Array.isArray(value) || typeof value === "string"
              ? value
              : field.input === "multi-select"
              ? []
              : ""
          }
          onChange={(event) =>
            set(
              field.input === "multi-select"
                ? Array.from(event.target.selectedOptions).map(
                    (option) => option.value
                  )
                : event.target.value
            )
          }
        >
          {field.input === "select" && <option value="">Unspecified</option>}
          {field.choices?.map((choice) => (
            <option key={choice}>{choice}</option>
          ))}
        </select>
      ) : field.input === "range" ? (
        <span className={styles.grid}>
          <input
            aria-label={`${field.label} minimum`}
            type="number"
            step="any"
            value={pair.min}
            onChange={(event) =>
              set({ min: event.target.value, max: String(pair.max) })
            }
          />
          <input
            aria-label={`${field.label} maximum`}
            type="number"
            step="any"
            value={pair.max}
            onChange={(event) =>
              set({ min: String(pair.min), max: event.target.value })
            }
          />
        </span>
      ) : field.input === "long-text" ? (
        <textarea
          value={typeof value === "string" ? value : ""}
          onChange={(event) => set(event.target.value)}
        />
      ) : (
        <input
          type={field.input === "number" ? "number" : "text"}
          step="any"
          value={
            typeof value === "string" || typeof value === "number" ? value : ""
          }
          onChange={(event) => set(event.target.value)}
        />
      )}
      {field.help && <small>{field.help}</small>}
    </label>
  )
}

function ProductPhoto({ url, alt }: { url: string; alt: string }) {
  const [unavailable, setUnavailable] = useState(false)

  return (
    <div className={styles.productPhoto}>
      {unavailable ? (
        <span>Image unavailable</span>
      ) : (
        <Image
          src={url}
          alt={alt}
          width={144}
          height={144}
          unoptimized
          loading="lazy"
          onError={() => setUnavailable(true)}
        />
      )}
    </div>
  )
}

type Editor = Awaited<ReturnType<typeof catalogEditor>>
export function ProductEditor({ data }: { data: Editor }) {
  const { product, categories, templates, pinned, suppliers } = data
  const [title, setTitle] = useState(product?.title ?? "")
  const [customHandle, setCustomHandle] = useState<string>()
  const suggestedHandle =
    product?.handle ?? (title.trim() ? productHandleFromTitle(title) : "")
  const [category, setCategory] = useState(product?.category_id ?? "")
  const categoryFieldId = useId()
  const [type, setType] = useState(product?.type_id ?? "")
  const [upgrade, setUpgrade] = useState(false)
  const [values, setValues] = useState(product?.spec_values ?? {})
  const [count, setCount] = useState(Math.max(1, data.items.length))
  const [photoPreview, setPhotoPreview] = useState<string>()

  useEffect(() => {
    if (photoPreview) return () => URL.revokeObjectURL(photoPreview)
  }, [photoPreview])

  const trail = categoryPath(
    category,
    new Map(categories.map((record) => [record.id, record]))
  )
  const categoryLevels = [
    categories.filter((record) => !record.parent_category_id),
    ...trail.map(({ id }) =>
      categories.filter((record) => record.parent_category_id === id)
    ),
  ]
  if (categoryLevels.length === 1) categoryLevels.push([])
  const breadcrumb = [...trail.map(({ name }) => name), title.trim()]
    .filter(Boolean)
    .join(" / ")
  const bound =
    !upgrade &&
    product?.published &&
    product?.category_id === category &&
    (product.type_id ?? "") === type &&
    pinned
  const effective = resolve(
    categories.map((record) => ({
      ...record,
      metadata: {
        stalux_specification_assignment:
          bound && product.template_versions.assignment
            ? record.id === category
              ? product.template_versions.assignment
              : {}
            : record.assignment,
      },
    })),
    bound ? pinned.templates : templates,
    bound && product.template_versions.assignment
      ? () => ({})
      : initialAssignment,
    {
      mainId: trail[0]?.id ?? "",
      subcategoryId: category,
      typeId: type || undefined,
    }
  )
  const fields = effective.fields.filter((field) => !field.retired)
  const formerValues = Object.entries(product?.spec_values ?? {}).filter(
    ([id]) =>
      !["manufacturer_part_number", "stalux_part_number"].includes(id) &&
      !fields.some((field) => field.id === id)
  )
  const photos = Array.from(
    new Set([
      ...(product?.display.images?.map((image) => image.url) ?? []),
      ...(product?.display.thumbnail ? [product.display.thumbnail] : []),
    ])
  )
  const items = Array.from({ length: count }, (_, index) => data.items[index])
  return (
    <Form
      action="product"
      id={product?.id}
      onReset={() => setPhotoPreview(undefined)}
    >
      <input type="hidden" name="spec_values" value={JSON.stringify(values)} />
      <input type="hidden" name="itemCount" value={count} />
      <input type="hidden" name="revision" value={product?.revision ?? 0} />
      <input type="hidden" name="category" value={category} />
      <div className={styles.panel}>
        <h2>Product details</h2>
        <div className={styles.grid}>
          <label>
            Product title
            <input
              name="title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              required
            />
          </label>
          <div>
            <label>
              URL handle
              <input
                name={customHandle ? "handle" : undefined}
                value={customHandle ?? suggestedHandle}
                onChange={(event) => setCustomHandle(event.target.value)}
                onBlur={() => {
                  if (customHandle === "") setCustomHandle(undefined)
                }}
                maxLength={PRODUCT_HANDLE_MAX_LENGTH}
                pattern={customHandle ? "[a-z0-9][a-z0-9\\-]*" : undefined}
                aria-describedby={!product ? "product-handle-help" : undefined}
              />
            </label>
            {!product && (
              <small id="product-handle-help">
                Generated from the product title. You can edit it.
              </small>
            )}
          </div>
          <Input
            label="Manufacturer"
            name="manufacturer"
            initial={product?.manufacturer}
          />
          <Input
            label="Subtitle"
            name="subtitle"
            initial={product?.display.subtitle}
          />
          <label>
            Description
            <textarea
              name="description"
              rows={3}
              defaultValue={product?.display.description}
            />
          </label>
          <label>
            Photo URLs, one per line
            <textarea rows={3} name="images" defaultValue={photos.join("\n")} />
          </label>
          <label>
            Upload a photo
            <input
              type="file"
              name="photo"
              accept="image/jpeg,image/png,image/webp,image/avif"
              onChange={(event) => {
                const photo = event.currentTarget.files?.[0]
                setPhotoPreview(photo ? URL.createObjectURL(photo) : undefined)
              }}
            />
          </label>
        </div>
        {(photos.length > 0 || photoPreview) && (
          <ul className={styles.productPhotos} aria-label="Product photos">
            {photoPreview && (
              <li key={photoPreview}>
                <ProductPhoto url={photoPreview} alt="Selected product photo" />
                <span>Selected for upload</span>
              </li>
            )}
            {photos.map((url, index) => (
              <li key={url}>
                <ProductPhoto url={url} alt={`Product photo ${index + 1}`} />
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className={styles.panel}>
        <h2>Product classification</h2>
        <div className={styles.grid}>
          {categoryLevels.map((options, level) => {
            if (level > 1 && options.length === 0) return null
            const parent = trail[level - 1]
            const label =
              level === 0
                ? "Category"
                : level === 1
                ? "Subcategory"
                : `Subcategory level ${level + 1}`
            const prompt =
              level === 0
                ? "Choose a category"
                : !parent
                ? "Choose a category first"
                : options.length
                ? "Choose a subcategory"
                : "No subcategories"
            const id = `${categoryFieldId}-${level}`
            return (
              <div className={styles.field} key={level}>
                <label htmlFor={id}>{label}</label>
                <select
                  id={id}
                  value={trail[level]?.id ?? ""}
                  disabled={options.length === 0}
                  onChange={(event) => {
                    setCategory(event.target.value || parent?.id || "")
                    setType("")
                  }}
                >
                  <option value="">{prompt}</option>
                  {options.map(({ id, name, visible }) => (
                    <option value={id} key={id}>
                      {name}
                      {visible ? "" : " (hidden)"}
                    </option>
                  ))}
                </select>
              </div>
            )
          })}
          <label>
            Product type
            <select
              name="type"
              value={type}
              onChange={(event) => setType(event.target.value)}
            >
              <option value="">Unspecified</option>
              {effective.types.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        {trail.length > 0 && (
          <p
            className={styles.detail}
            aria-label="Storefront breadcrumb preview"
            role="status"
          >
            {breadcrumb}
          </p>
        )}
      </div>
      <div className={styles.panel}>
        <h2>Technical specifications</h2>
        {product?.published && (
          <label>
            <input
              type="checkbox"
              name="upgrade"
              checked={upgrade}
              onChange={(event) => setUpgrade(event.target.checked)}
            />
            Use the latest template version
          </label>
        )}
        {Array.from(new Set(fields.map((field) => field.section))).map(
          (section) => (
            <fieldset key={section} className={styles.panel}>
              <legend>{section}</legend>
              <div className={styles.grid}>
                {fields
                  .filter((field) => field.section === section)
                  .map((field) => (
                    <SpecificationInput
                      key={field.id}
                      field={field}
                      value={values[field.id]}
                      set={(value) =>
                        setValues((previous) => ({
                          ...previous,
                          [field.id]: value ?? "",
                        }))
                      }
                    />
                  ))}
              </div>
            </fieldset>
          )
        )}
      </div>
      {formerValues.length > 0 && (
        <details className={styles.panel}>
          <summary>Previous specification values</summary>
          <dl>
            {formerValues.map(([id, value]) => (
              <div key={id}>
                <dt>{id}</dt>
                <dd>{JSON.stringify(value)}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
      <div className={styles.panel}>
        <h2>Sellable items and sourcing</h2>
        {items.map((item, index) => {
          const prefix = `item-${index}-`
          return (
            <fieldset className={styles.panel} key={item?.id ?? index}>
              <legend>{item?.title || `Sellable item ${index + 1}`}</legend>
              <input
                type="hidden"
                name={prefix + "id"}
                value={item?.id ?? ""}
              />
              <div className={styles.grid}>
                <Input
                  label="Item title"
                  name={prefix + "title"}
                  initial={item?.title}
                />
                <Input
                  label="Manufacturer part number"
                  name={prefix + "part_number"}
                  initial={item?.part_number}
                />
                <Input
                  label="Price (USD)"
                  name={prefix + "price"}
                  initial={
                    item?.price_cents ? (item.price_cents / 100).toFixed(2) : ""
                  }
                />
                <label>
                  Supplier
                  <select
                    name={prefix + "supplier_id"}
                    defaultValue={item?.supplier_id ?? ""}
                  >
                    <option value="">Choose a supplier</option>
                    {suppliers.map((supplier) => (
                      <option key={supplier.id} value={supplier.id}>
                        {supplier.name}
                      </option>
                    ))}
                  </select>
                </label>
                <details>
                  <summary>Ship-from location override</summary>
                  <div className={styles.stack}>
                    {[
                      ["Contact first name", "override_first", "first_name"],
                      ["Contact last name", "override_last", "last_name"],
                      [
                        "Street (blank uses supplier address)",
                        "override_street",
                        "address_1",
                      ],
                      ["Suite", "override_suite", "address_2"],
                      ["City", "override_city", "city"],
                      ["State", "override_state", "province"],
                      ["ZIP code", "override_zip", "postal_code"],
                    ].map(([label, name, addressKey]) => (
                      <Input
                        key={name}
                        label={label}
                        name={prefix + name}
                        initial={item?.origin_override?.[addressKey]}
                      />
                    ))}
                  </div>
                </details>
                <Input
                  label="Packed weight (g)"
                  type="number"
                  name={prefix + "weight"}
                  initial={item?.parcel?.weight}
                />
                <Input
                  label="Packed length (cm)"
                  type="number"
                  name={prefix + "length"}
                  initial={item?.parcel?.length}
                />
                <Input
                  label="Packed width (cm)"
                  type="number"
                  name={prefix + "width"}
                  initial={item?.parcel?.width}
                />
                <Input
                  label="Packed height (cm)"
                  type="number"
                  name={prefix + "height"}
                  initial={item?.parcel?.height}
                />
                <Input
                  label="Confirmed quantity"
                  type="number"
                  name={prefix + "confirmed_quantity"}
                  initial={item?.confirmed_quantity ?? 0}
                />
                <Input
                  label="Confirmation expires (UTC)"
                  type="datetime-local"
                  name={prefix + "confirmed_until"}
                  initial={
                    item?.confirmed_until
                      ? new Date(item.confirmed_until)
                          .toISOString()
                          .slice(0, 16)
                      : ""
                  }
                />
                <Input
                  label="Lead time (days)"
                  type="number"
                  name={prefix + "lead_days"}
                  initial={item?.lead_days}
                />
                <label>
                  <input
                    type="checkbox"
                    name={prefix + "reconfirm"}
                    defaultChecked={!item}
                  />
                  Confirm supplier availability
                </label>
                <label>
                  <input
                    type="checkbox"
                    name={prefix + "active"}
                    defaultChecked={item?.active ?? true}
                  />
                  Active sellable item
                </label>
              </div>
            </fieldset>
          )
        })}
        <button type="button" onClick={() => setCount(count + 1)}>
          Add sellable item
        </button>
      </div>
      <div className={styles.row}>
        <button name="publish" value="true">
          {product?.published ? "Save published product" : "Publish product"}
        </button>
        <button name="publish" value="false">
          {product?.published ? "Move to draft" : "Save draft"}
        </button>
      </div>
    </Form>
  )
}

export function TemplateEditor({ initial }: { initial?: Template }) {
  const [template, setTemplate] = useState<Template>(
    initial ?? { id: "", name: "", fields: [], summaryFieldIds: [] }
  )
  const edit = (index: number, patch: Partial<Field>) =>
    setTemplate((template) => ({
      ...template,
      fields: template.fields.map((field, i) =>
        i === index ? { ...field, ...patch } : field
      ),
    }))
  return (
    <Form action="template">
      <input type="hidden" name="definition" value={JSON.stringify(template)} />
      <div className={styles.grid}>
        <label>
          Template key
          <input
            value={template.id}
            readOnly={!!initial}
            required
            onChange={(event) =>
              setTemplate({ ...template, id: event.target.value })
            }
          />
        </label>
        <label>
          Template name
          <input
            value={template.name}
            required
            onChange={(event) =>
              setTemplate({ ...template, name: event.target.value })
            }
          />
        </label>
      </div>
      {template.fields.map((field, index) => (
        <fieldset className={styles.panel} key={index}>
          <legend>{field.label || "New field"}</legend>
          <div className={styles.grid}>
            <label>
              Field key
              <input
                value={field.id}
                required
                readOnly={!!initial?.fields[index]?.id}
                onChange={(event) => edit(index, { id: event.target.value })}
              />
            </label>
            <label>
              Label
              <input
                value={field.label}
                required
                onChange={(event) => edit(index, { label: event.target.value })}
              />
            </label>
            <label>
              Section
              <input
                value={field.section}
                required
                onChange={(event) =>
                  edit(index, { section: event.target.value })
                }
              />
            </label>
            <label>
              Input type
              <select
                value={field.input}
                onChange={(event) =>
                  edit(index, { input: event.target.value as Field["input"] })
                }
              >
                {inputTypes.map((input) => (
                  <option key={input}>{input}</option>
                ))}
              </select>
            </label>
            <label>
              Unit
              <input
                value={field.unit ?? ""}
                onChange={(event) => edit(index, { unit: event.target.value })}
              />
            </label>
            <label>
              Help text
              <input
                value={field.help ?? ""}
                onChange={(event) => edit(index, { help: event.target.value })}
              />
            </label>
            <label>
              Choices, one per line
              <textarea
                defaultValue={field.choices?.join("\n")}
                onChange={(event) =>
                  edit(index, {
                    choices: event.target.value.split("\n").filter(Boolean),
                  })
                }
              />
            </label>
            <label>
              Applicable type keys, one per line
              <textarea
                defaultValue={field.typeIds?.join("\n")}
                onChange={(event) =>
                  edit(index, {
                    typeIds: event.target.value.split("\n").filter(Boolean),
                  })
                }
              />
            </label>
            <label>
              Catalog filter
              <select
                value={field.filter ?? ""}
                onChange={(event) =>
                  edit(index, {
                    filter: (event.target.value ||
                      undefined) as Field["filter"],
                  })
                }
              >
                <option value="">None</option>
                <option value="voltage">Voltage</option>
                <option value="ip">IP rating</option>
              </select>
            </label>
            <label>
              <input
                type="checkbox"
                checked={!!field.required}
                onChange={(event) =>
                  edit(index, { required: event.target.checked })
                }
              />
              Required to publish
            </label>
            <label>
              <input
                type="checkbox"
                checked={!!field.retired}
                onChange={(event) =>
                  edit(index, { retired: event.target.checked })
                }
              />
              Retire this field
            </label>
            <label>
              <input
                type="checkbox"
                disabled={
                  !field.id ||
                  (template.summaryFieldIds.length >= 2 &&
                    !template.summaryFieldIds.includes(field.id))
                }
                checked={template.summaryFieldIds.includes(field.id)}
                onChange={(event) =>
                  setTemplate({
                    ...template,
                    summaryFieldIds: event.target.checked
                      ? [...template.summaryFieldIds, field.id]
                      : template.summaryFieldIds.filter(
                          (id) => id !== field.id
                        ),
                  })
                }
              />
              Show on product card
            </label>
          </div>
        </fieldset>
      ))}
      <div className={styles.row}>
        <button
          type="button"
          onClick={() =>
            setTemplate({
              ...template,
              fields: [
                ...template.fields,
                { id: "", label: "", section: "General", input: "text" },
              ],
            })
          }
        >
          Add field
        </button>
        <button>Save template version</button>
      </div>
    </Form>
  )
}
