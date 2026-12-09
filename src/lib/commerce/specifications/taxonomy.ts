type TaxonomyCategory = { handle: string; name: string }

export const catalogTaxonomy: (TaxonomyCategory & {
  children: TaxonomyCategory[]
})[] = [
  {
    handle: "mechanical-motion-power-transmission",
    name: "Mechanical & Motion Power Transmission",
    children: [
      { handle: "bearings-bushings", name: "Bearings & Bushings" },
      { handle: "gearing-gearboxes", name: "Gearing & Gearboxes" },
      { handle: "belts-pulleys-chains", name: "Belts, Pulleys & Chains" },
      { handle: "linear-motion", name: "Linear Motion" },
    ],
  },
  {
    handle: "industrial-automation-control-systems",
    name: "Industrial Automation & Control Systems",
    children: [
      { handle: "controllers-processors", name: "Controllers & Processors" },
      { handle: "operator-interfaces", name: "Operator Interfaces" },
      { handle: "drives-inverters", name: "Drives & Inverters" },
      { handle: "motors", name: "Motors" },
    ],
  },
  {
    handle: "sensors-feedback-instrumentation",
    name: "Sensors, Feedback & Instrumentation",
    children: [
      { handle: "position-proximity", name: "Position & Proximity" },
      { handle: "process-environmental", name: "Process & Environmental" },
      { handle: "vision-identification", name: "Vision & Identification" },
    ],
  },
  {
    handle: "pneumatics-hydraulics-fluid-power",
    name: "Pneumatics, Hydraulics & Fluid Power",
    children: [
      { handle: "actuation", name: "Actuation" },
      { handle: "valves-manifolds", name: "Valves & Manifolds" },
      { handle: "air-fluid-preparation", name: "Air/Fluid Preparation" },
    ],
  },
  {
    handle: "electrical-power-enclosures",
    name: "Electrical, Power & Enclosures",
    children: [
      {
        handle: "power-supply-distribution",
        name: "Power Supply & Distribution",
      },
      { handle: "wiring-connectivity", name: "Wiring & Connectivity" },
      {
        handle: "enclosures-thermal-management",
        name: "Enclosures & Thermal Management",
      },
    ],
  },
  {
    handle: "robotics-handling-systems",
    name: "Robotics & Handling Systems",
    children: [
      { handle: "robot-types", name: "Robot Types" },
      { handle: "end-of-arm-tooling", name: "End-of-Arm Tooling (EOAT)" },
    ],
  },
  {
    handle: "safety-interlocks-security",
    name: "Safety, Interlocks & Security",
    children: [
      { handle: "machine-safeguarding", name: "Machine Safeguarding" },
      { handle: "access-control", name: "Access Control" },
    ],
  },
]
