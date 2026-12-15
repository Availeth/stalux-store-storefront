export function convertParcelWeight(weight: number, to: "kg" | "g"): number {
  // Shift the decimal so saving an unchanged weight preserves its gram value.
  const [digits, exponent] = weight.toExponential().split("e")
  return Number(`${digits}e${Number(exponent) + (to === "kg" ? -3 : 3)}`)
}
