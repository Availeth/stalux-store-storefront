import {
  commonId,
  type Assignment,
  type Category,
  type Field,
  type ProductType,
  type Template,
} from "./model"

const field = (
  section: string,
  id: string,
  label: string,
  help: string,
  options: Partial<Field> = {}
): Field => ({ id, label, help, section, input: "text", ...options })

const common = "Common specifications"
const commonFields: Field[] = [
  field(
    common,
    "manufacturer",
    "Manufacturer / Brand",
    "Manufacturer of the product."
  ),
  field(
    common,
    "manufacturer_model",
    "Manufacturer Model",
    "Model shown by the manufacturer."
  ),
  field(
    common,
    "manufacturer_part_number",
    "Manufacturer Part Number",
    "Manufacturer’s catalog part number."
  ),
  field(
    common,
    "stalux_part_number",
    "Stalux Part Number",
    "Stalux catalog part number."
  ),
  field(
    common,
    "operating_temperature",
    "Operating Temperature Range",
    "Enter the lower and upper operating temperatures.",
    { input: "range", unit: "°C" }
  ),
  field(
    common,
    "storage_temperature",
    "Storage Temperature Range",
    "Enter the lower and upper storage temperatures.",
    { input: "range", unit: "°C" }
  ),
  field(
    common,
    "operating_humidity",
    "Operating Humidity",
    "Include qualifiers such as non-condensing."
  ),
  field(
    common,
    "ip_rating",
    "Ingress Protection (IP) Rating",
    "General product rating, for example IP65.",
    { filter: "ip" }
  ),
  field(
    common,
    "certifications",
    "Certifications & Compliance",
    "Enter the certifications or standards stated by the manufacturer."
  ),
  field(
    common,
    "mounting_type",
    "Mounting Type",
    "Include the mounting standard and arrangement, such as DIN rail, panel, floor, inverted or track."
  ),
]

const fields = (
  section: string,
  definitions: [string, string, string, Partial<Field>?][],
  typeIds?: string[]
) =>
  definitions.map(([id, label, help, options]) =>
    field(section, id, label, help, { typeIds, ...options })
  )

const controllers = fields("Controller processing and I/O", [
  [
    "processor",
    "Processor Type & Speed",
    "Include the processor family, core count and clock speed.",
  ],
  [
    "memory",
    "Memory (RAM / Storage)",
    "Include RAM, flash and storage capacities.",
  ],
  [
    "io_capacity",
    "Input / Output (I/O) Capacity",
    "Include built-in digital and analog I/O, and maximum expandable I/O points.",
    { input: "long-text" },
  ],
  [
    "communications",
    "Communication Protocols / Interfaces",
    "Include supported networks, protocols and physical interfaces.",
    { input: "long-text" },
  ],
  [
    "programming_languages",
    "Programming Languages Supported",
    "Enter the supported PLC or other programming languages.",
  ],
  [
    "power_supply_voltage",
    "Power Supply Voltage",
    "Include all voltage ranges and AC/DC qualifiers.",
    { filter: "voltage" },
  ],
  [
    "scan_time",
    "Scan Time / Processing Speed",
    "Include units and the operation being measured.",
  ],
  [
    "rtc_backup",
    "Real-Time Clock (RTC) & Backup",
    "Include backup mechanism and duration.",
  ],
])
const hmi = fields(
  "HMI and touch panel",
  [
    [
      "display",
      "Display Size & Type",
      "Include diagonal and display technology.",
    ],
    [
      "resolution",
      "Resolution & Color Depth",
      "Include pixel dimensions and color depth.",
    ],
    [
      "touchscreen",
      "Touchscreen Technology",
      "For example resistive or projected capacitive.",
    ],
    [
      "brightness",
      "Brightness / Luminance",
      "Enter the minimum and maximum, or the same rating in both fields.",
      { input: "range", unit: "nits" },
    ],
    [
      "panel_cutout",
      "Panel Cutout Dimensions (H × W × D)",
      "Include the unit of measurement.",
    ],
    [
      "memory",
      "Onboard Storage & Memory",
      "Include RAM and onboard storage capacities.",
    ],
    [
      "ports",
      "Ports & Interfaces",
      "Include Ethernet, serial, USB and removable media where available.",
    ],
  ],
  ["hmi", "touch-panel"]
)
const controls = fields(
  "Operator controls",
  [
    [
      "actuator_type",
      "Operator Actuator Type",
      "For example flush, mushroom head or key-operated.",
    ],
    [
      "contact_configuration",
      "Contact Configuration",
      "Enter normally open and normally closed contacts.",
    ],
    [
      "lifespan",
      "Mechanical / Electrical Lifespan",
      "Include operations or cycles and any conditions.",
    ],
  ],
  ["pushbutton", "illuminated-pushbutton"]
)
controls.push(
  field(
    "Operator controls",
    "mounting_hole",
    "Mounting Hole Diameter",
    "Enter the cutout diameter.",
    {
      input: "number",
      unit: "mm",
      typeIds: ["pushbutton", "illuminated-pushbutton", "pilot-light"],
    }
  ),
  field(
    "Operator controls",
    "lamp_voltage",
    "Voltage & Lamp Type",
    "Include supply voltage, AC/DC, lamp type and color.",
    { filter: "voltage", typeIds: ["illuminated-pushbutton", "pilot-light"] }
  ),
  field(
    "Keyboard",
    "keyboard_enclosure",
    "Keyboard Enclosure & Material",
    "Include housing material, enclosure rating and integrated devices.",
    { typeIds: ["keyboard"] }
  )
)
const drives = fields("Drive ratings and control", [
  [
    "input_voltage",
    "Input Voltage & Phases",
    "Include voltage ranges and phase arrangements.",
    { filter: "voltage" },
  ],
  [
    "output_rating",
    "Output Power / Current Rating",
    "Include power and continuous output current.",
  ],
  [
    "control_modes",
    "Control Modes",
    "Include modes such as vector, position or torque control.",
  ],
  [
    "carrier_frequency",
    "Switching / Carrier Frequency",
    "Enter the applicable frequency range.",
    { input: "range", unit: "kHz" },
  ],
  [
    "overload",
    "Overload Capability",
    "Include the duration associated with each overload rating.",
  ],
  [
    "braking",
    "Braking Unit / Resistor Provision",
    "Describe the built-in chopper or external resistor terminals.",
  ],
  [
    "communications",
    "Fieldbus & Network Options",
    "List available interfaces and protocols.",
    { input: "long-text" },
  ],
  [
    "safety_features",
    "Safety Features",
    "Include safety functions and rated performance levels.",
  ],
  [
    "cooling_method",
    "Cooling Method",
    "For example natural convection or fan-cooled.",
  ],
])
const motors = fields("Motor ratings and construction", [
  [
    "motor_design",
    "Motor Type & Design",
    "For example induction, permanent magnet synchronous or brushless DC.",
  ],
  ["rated_power", "Rated Power", "Include power rating and units."],
  [
    "rated_speed",
    "Rated Speed",
    "Enter the rated speed.",
    { input: "number", unit: "RPM" },
  ],
  [
    "rated_torque",
    "Rated Torque / Peak Torque",
    "Include both ratings and units.",
  ],
  [
    "rated_voltage",
    "Rated Voltage & Current",
    "Include voltage, AC/DC and current.",
    { filter: "voltage" },
  ],
  [
    "motor_frame",
    "Frame Size / Mounting Standard",
    "Include the frame standard and flange arrangement where relevant.",
  ],
  [
    "motor_feedback",
    "Feedback Device / Encoder",
    "Describe the installed device or supported options.",
  ],
  [
    "motor_cooling",
    "Cooling / Enclosure Rating",
    "Include cooling construction and enclosure ratings.",
  ],
  [
    "thermal_protection",
    "Thermal Protection",
    "Describe thermistors or other protection devices.",
  ],
])
const robot = [
  ...fields("Robot architecture", [
    [
      "robot_type",
      "Robot Type",
      "Architecture such as articulated, SCARA, Delta, Cartesian, collaborative or AMR.",
    ],
    [
      "robot_axes",
      "Number of Axes",
      "Enter the number of controlled axes.",
      { input: "number" },
    ],
    [
      "robot_drive",
      "Drive System",
      "For example electric servo, pneumatic or hydraulic.",
    ],
  ]),
  ...fields("Performance and capacity", [
    [
      "payload",
      "Maximum Payload Capacity",
      "Include units and state whether tooling weight is included.",
    ],
    [
      "reach",
      "Maximum Reach / Working Radius",
      "Enter the maximum working radius.",
      { input: "number", unit: "mm" },
    ],
    [
      "repeatability",
      "Pose Repeatability",
      "Include tolerance and unit, for example ±0.02 mm.",
    ],
    ["path_accuracy", "Path Accuracy", "Include tolerance and unit."],
    [
      "joint_speed",
      "Maximum Joint Speed",
      "Enter per-joint speeds and any composite speed with units.",
      { input: "long-text" },
    ],
    [
      "throughput",
      "Duty Cycle / Rated Throughput",
      "Include conditions and units.",
    ],
  ]),
  ...fields("Control and utility interfaces", [
    [
      "controller_model",
      "Controller Model / Architecture",
      "Describe the model and architecture.",
    ],
    [
      "power_supply_voltage",
      "Supply Voltage",
      "Include ranges, AC/DC and phase qualifiers.",
      { filter: "voltage" },
    ],
    [
      "power_consumption",
      "Power Consumption",
      "Include average and maximum ratings if supplied.",
    ],
    [
      "communications",
      "Communication Protocols",
      "List supported protocols.",
      { input: "long-text" },
    ],
    [
      "digital_io",
      "Digital I/O Channels",
      "Include input, output and expansion counts.",
    ],
    ["analog_io", "Analog I/O Channels", "Include input and output counts."],
    [
      "pneumatic_pass_through",
      "Pneumatic Supply Pass-Through",
      "Include line dimensions and maximum pressure.",
    ],
  ]),
  ...fields("Safety and compliance", [
    [
      "collaborative_safety",
      "Collaborative Safety Features",
      "Include force limiting, separation monitoring or other supplied features.",
      { input: "long-text", typeIds: ["cobot"] },
    ],
    [
      "safety_integrity",
      "Safety Integrity Level",
      "Include the supplied PL or SIL rating and category.",
    ],
    [
      "safety_inputs",
      "Safety Inputs",
      "Describe supported emergency stop, curtain and scanner interfaces.",
    ],
  ]),
  ...fields("Physical and environmental attributes", [
    [
      "ip_arm",
      "Ingress Protection (IP) Rating (Arm)",
      "Enter the rating for the robot arm.",
      { filter: "ip" },
    ],
    [
      "ip_wrist",
      "Ingress Protection (IP) Rating (Wrist / EOAT)",
      "Enter the rating for the wrist or tooling.",
      { filter: "ip" },
    ],
    [
      "environment_class",
      "Cleanroom / Explosion-Proof Class",
      "Include the class, zone or applicable marking.",
    ],
    [
      "robot_arm_weight",
      "Robot Arm Weight",
      "Enter the weight of the arm.",
      { input: "number", unit: "kg" },
    ],
    [
      "controller_weight",
      "Controller Weight",
      "Enter the controller weight.",
      { input: "number", unit: "kg" },
    ],
  ]),
]
const tooling = fields("End-of-arm tooling", [
  [
    "tool_interface",
    "EOAT Interface / Mechanical Interface",
    "Enter the interface standard and mounting pattern.",
  ],
  [
    "tool_type",
    "EOAT Type Included / Supported",
    "Describe the supplied tooling and supported types.",
  ],
  [
    "gripping_force",
    "Gripping Force / Payload",
    "Include force and payload ratings with their units.",
    { typeIds: ["gripper"] },
  ],
  [
    "gripper_stroke",
    "Stroke Per Jaw",
    "Enter the travel per jaw.",
    { input: "number", unit: "mm", typeIds: ["gripper"] },
  ],
  [
    "vacuum_rating",
    "Vacuum Flow Rate / Pressure",
    "Include the suction pressure and flow rate with their units.",
    { typeIds: ["vacuum"] },
  ],
  [
    "tool_sensors",
    "Integrated Sensors",
    "Include force, tactile and part-present sensing where supplied.",
  ],
  [
    "tool_changer",
    "Tool Changer Compatibility",
    "Include actuation, payload and utility channels.",
    { typeIds: ["tool-changer"] },
  ],
])

export const initialTemplates: Template[] = [
  {
    id: commonId,
    name: "Common specifications",
    fields: commonFields,
    summaryFieldIds: [],
  },
  {
    id: "controllers",
    name: "Controllers & Processors",
    fields: controllers,
    summaryFieldIds: [],
  },
  {
    id: "operator-interfaces",
    name: "Operator Interfaces",
    fields: [...hmi, ...controls],
    summaryFieldIds: [],
  },
  {
    id: "drives",
    name: "Drives & Inverters",
    fields: drives,
    summaryFieldIds: [],
  },
  { id: "motors", name: "Motors", fields: motors, summaryFieldIds: [] },
  {
    id: "robots",
    name: "Robot Types",
    fields: [...robot, ...tooling.filter((field) => !field.typeIds)],
    summaryFieldIds: [],
  },
  {
    id: "tooling",
    name: "End-of-Arm Tooling (EOAT)",
    fields: tooling,
    summaryFieldIds: [],
  },
]

const types = (...entries: [string, string][]): ProductType[] =>
  entries.map(([id, label]) => ({ id, label }))
const taxonomy: Record<string, Assignment> = {
  "bearings-bushings": {
    types: types(
      ["ball-bearing", "Ball bearing"],
      ["roller-bearing", "Roller bearing"],
      ["linear-bearing", "Linear bearing"],
      ["mounted-unit", "Mounted unit"],
      ["journal-bushing", "Journal bushing"]
    ),
  },
  "gearing-gearboxes": {
    types: types(
      ["gearbox", "Gearbox"],
      ["speed-reducer", "Speed reducer"],
      ["rack-pinion", "Rack and pinion"]
    ),
  },
  "belts-pulleys-chains": {
    types: types(
      ["belt", "Belt"],
      ["sprocket", "Sprocket"],
      ["chain", "Roller chain"],
      ["coupling", "Coupling"],
      ["clutch", "Clutch"],
      ["brake", "Brake"]
    ),
  },
  "linear-motion": {
    types: types(
      ["ball-screw", "Ball screw"],
      ["lead-screw", "Lead screw"],
      ["linear-guide", "Linear guide"],
      ["linear-actuator", "Linear actuator"],
      ["table", "Linear table"]
    ),
  },
  "controllers-processors": {
    templateId: "controllers",
    types: types(
      ["plc", "PLC"],
      ["pac", "PAC"],
      ["ipc", "Industrial PC"],
      ["single-board", "Single-board computer"]
    ),
  },
  "operator-interfaces": {
    templateId: "operator-interfaces",
    types: types(
      ["hmi", "HMI"],
      ["touch-panel", "Industrial touch panel"],
      ["pushbutton", "Pushbutton"],
      ["illuminated-pushbutton", "Illuminated pushbutton"],
      ["pilot-light", "Pilot light"],
      ["keyboard", "Rugged keyboard"]
    ),
  },
  "drives-inverters": {
    templateId: "drives",
    types: types(
      ["vfd", "Variable frequency drive"],
      ["servo-drive", "Servo drive"],
      ["stepper-drive", "Stepper drive"],
      ["soft-starter", "Soft starter"]
    ),
  },
  motors: {
    templateId: "motors",
    types: types(
      ["ac-dc-motor", "AC/DC motor"],
      ["servo-motor", "Servo motor"],
      ["stepper-motor", "Stepper motor"],
      ["linear-motor", "Linear motor"]
    ),
  },
  "position-proximity": {
    types: types(
      ["position-sensor", "Position sensor"],
      ["proximity-sensor", "Proximity sensor"],
      ["encoder", "Encoder"],
      ["resolver", "Resolver"]
    ),
  },
  "process-environmental": {
    types: types(
      ["temperature", "Temperature sensor"],
      ["pressure", "Pressure transducer"],
      ["flow", "Flow meter"],
      ["level", "Level sensor"],
      ["humidity", "Humidity sensor"]
    ),
  },
  "vision-identification": {
    types: types(
      ["barcode", "Industrial barcode scanner"],
      ["rfid", "RFID reader"],
      ["machine-vision", "Machine vision camera"],
      ["smart-sensor", "Smart sensor"]
    ),
  },
  actuation: {
    types: types(
      ["pneumatic-cylinder", "Pneumatic cylinder"],
      ["hydraulic-cylinder", "Hydraulic cylinder"],
      ["rotary-actuator", "Rotary actuator"]
    ),
  },
  "valves-manifolds": {
    types: types(
      ["solenoid-valve", "Solenoid valve"],
      ["directional-valve", "Directional control valve"],
      ["proportional-valve", "Proportional valve"],
      ["valve-island", "Valve island"]
    ),
  },
  "air-fluid-preparation": {
    types: types(
      ["frl", "FRL unit"],
      ["pump", "Hydraulic pump"],
      ["hose", "Hose"],
      ["fitting", "Fitting"],
      ["tubing", "Tubing"]
    ),
  },
  "power-supply-distribution": {
    types: types(
      ["power-supply", "DIN-rail power supply"],
      ["transformer", "Transformer"],
      ["ups", "UPS"],
      ["breaker", "Circuit breaker"],
      ["contactor", "Contactor"],
      ["relay", "Relay"]
    ),
  },
  "wiring-connectivity": {
    types: types(
      ["connector", "Industrial connector"],
      ["terminal-block", "Terminal block"],
      ["cable-gland", "Cable gland"],
      ["drag-chain", "Drag chain"],
      ["fieldbus-cable", "Fieldbus cable"]
    ),
  },
  "enclosures-thermal-management": {
    types: types(
      ["junction-box", "Junction box"],
      ["control-cabinet", "Control cabinet"],
      ["panel-ac", "Panel air conditioner"],
      ["heat-exchanger", "Heat exchanger"]
    ),
  },
  "robot-types": {
    templateId: "robots",
    types: types(
      ["articulated", "Articulated robot"],
      ["scara", "SCARA robot"],
      ["delta", "Delta robot"],
      ["gantry", "Cartesian / gantry robot"],
      ["cobot", "Collaborative robot"],
      ["amr", "Autonomous mobile robot"]
    ),
  },
  "end-of-arm-tooling-eoat": {
    templateId: "tooling",
    types: types(
      ["gripper", "Gripper"],
      ["vacuum", "Vacuum suction cup"],
      ["tool-changer", "Tool changer"],
      ["force-sensor", "Force-torque sensor"]
    ),
  },
  "machine-safeguarding": {
    types: types(
      ["light-curtain", "Light curtain"],
      ["laser-scanner", "Safety laser scanner"],
      ["e-stop", "Emergency stop button"],
      ["safety-relay", "Safety relay module"],
      ["safety-plc", "Safety PLC"]
    ),
  },
  "access-control": {
    types: types(
      ["safety-switch", "Interlocked safety switch"],
      ["gate-lock", "Gate lock"],
      ["safety-mat", "Safety mat"]
    ),
  },
}

export function initialAssignment({
  handle,
  name,
  parent_category_id,
}: Category): Assignment {
  if (!parent_category_id) return {}
  const normalize = (value: string) =>
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/-and-/g, "-")
      .replace(/^-|-$/g, "")
  const key = normalize(name)
  return (
    taxonomy[key] ??
    taxonomy[normalize(handle)] ??
    (key === "end-of-arm-tooling" ? taxonomy["end-of-arm-tooling-eoat"] : {})
  )
}
