import { EmailRequest, SupportPage } from "@modules/support"
import LocalizedClientLink from "@modules/common/components/localized-client-link"

export const metadata = { title: "Customer service | Stalux Automation" }

export default function CustomerService() {
  return (
    <SupportPage title="Customer service">
      <div className="space-y-6 leading-7">
        <section>
          <h2 className="text-xl font-bold">Where is my order?</h2>
          <p>
            Open{" "}
            <LocalizedClientLink className="underline" href="/account/orders">
              your orders
            </LocalizedClientLink>{" "}
            and select the order to see tracking numbers as shipments leave each
            supplier. If you checked out as a guest, use the email link below to
            ask about your order.
          </p>
        </section>
        <section>
          <h2 className="text-xl font-bold">Did my payment go through?</h2>
          <p>
            If PayPal shows a charge or pending payment but you have no order
            confirmation, contact us before trying again. Include your checkout
            reference and the date of payment.
          </p>
        </section>
        <section>
          <h2 className="text-xl font-bold">
            Can I change or cancel my order?
          </h2>
          <p>
            Contact us promptly with the change you need. We’ll check the
            shipment status with the supplier before confirming what’s possible.
          </p>
        </section>
      </div>
      <EmailRequest topic="order" />
    </SupportPage>
  )
}
