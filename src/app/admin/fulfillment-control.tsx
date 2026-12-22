"use client"

import { useId, useState } from "react"
import { canSetFulfillment, fulfillmentLabels } from "@lib/commerce/fulfillment"
import styles from "./admin.module.css"

export function FulfillmentControl({
  current,
  payment,
  automatic,
  imported,
}: {
  current: string
  payment: string
  automatic: string
  imported: boolean
}) {
  const [selected, setSelected] = useState(current)
  const helpId = useId()
  return (
    <>
      <label>
        Fulfillment status
        <select
          name="fulfillment"
          value={selected}
          onChange={(event) => setSelected(event.target.value)}
          aria-describedby={helpId}
        >
          <option value="automatic">Automatic · {automatic}</option>
          {Object.entries(fulfillmentLabels).map(([value, label]) => (
            <option
              key={value}
              value={value}
              disabled={!canSetFulfillment(payment, value)}
            >
              {label}
            </option>
          ))}
        </select>
      </label>
      <p id={helpId} className={styles.fulfillmentHelp}>
        {selected !== "automatic"
          ? "Manual status stays in place until you select Automatic."
          : imported
          ? "Automatic uses the original imported status."
          : "Automatic follows shipments recorded on purchase orders."}{" "}
        Customers see this status. Saving it won’t send an email.
        {!canSetFulfillment(payment, "shipped") &&
          " The current payment status limits fulfillment options."}
      </p>
      <input type="hidden" name="previous" value={current} />
      <button type="submit" disabled={selected === current}>
        Update fulfillment
      </button>
    </>
  )
}
